import * as THREE from 'three';
import { ABILITY_INFO, Country } from '../data/countries';
import { World, MATERIALS, Box, HALF } from './world';
import { FX } from './fx';
import { Sound } from './audio';
import { Soldier, J, HITBOXES, segSeg, startRagdoll, localPose, carriedPose, toWorld, weaponGeo, Role, Zone, Limb, SoldierVisual, GunPose } from './soldier';
import { think, teamThink, updateRescue } from './ai';
import type { MapBuild } from './maps';

export type Mode = 'command' | 'direct' | 'auto';
export type Order = 'auto' | 'advance' | 'hold' | 'cover' | 'flank' | 'retreat' | 'suppress';

export interface Settings {
  mode: Mode;
  squad: number;
  enemySquad: number;
  difficulty: 0 | 1 | 2;
  bleed: number;
  lethality: number;
  friendlyFire: boolean;
  gore: 0 | 1 | 2;
  fogOfWar: boolean;
  time: 'auto' | 'day' | 'dusk' | 'night' | 'dawn';
  weather: 'auto' | 'clear' | 'rain' | 'dust' | 'fog';
  quality: 0 | 1 | 2;
  ricochet: boolean;
  volume: number;
  autoRescue: boolean;
}

interface Projectile { p: THREE.Vector3; v: THREE.Vector3; v0: number; pen: number; dmg: number; owner: Soldier | null; team: number; tracer: boolean; frag: boolean; life: number; skip: Box | null; cls: string; near: Set<number> }
interface Grenade { p: THREE.Vector3; v: THREE.Vector3; fuse: number; kind: 'frag' | 'smoke'; mesh: THREE.Mesh; owner: Soldier | null; team: number }
interface Strike { t: number; x: number; z: number; power: number; team: number; whistled: boolean }
interface Drone { mesh: THREE.Group; kind: 'recon' | 'bomb'; t: number; team: number; tx: number; tz: number; drops: number }
interface Dropped { mesh: THREE.Mesh; vy: number; vx: number; vz: number; rest: boolean }
interface SmokeSrc { x: number; y: number; z: number; t: number }

export interface LogMsg { id: number; text: string; kind: 'info' | 'bad' | 'good' | 'radio'; t: number }

export interface Stats { shots: number; saved: number; finished: number; prisoners: number; tourniquets: number }

const _o = new THREE.Vector3(), _e = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Vector3();
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export class Sim {
  soldiers: Soldier[] = [];
  projectiles: Projectile[] = [];
  grenades: Grenade[] = [];
  strikes: Strike[] = [];
  drones: Drone[] = [];
  dropped: Dropped[] = [];
  smokeSrc: SmokeSrc[] = [];
  group = new THREE.Group();
  time = 0;
  log: LogMsg[] = [];
  private logId = 0;
  order: [Order, Order] = ['auto', 'auto'];
  orderPoint: [{ x: number; z: number } | null, { x: number; z: number } | null] = [null, null];
  intel: [Map<number, { x: number; z: number; t: number }>, Map<number, { x: number; z: number; t: number }>] = [new Map(), new Map()];
  revealUntil: [number, number] = [0, 0];
  abilityCd: [number, number] = [8, 25];
  buff: [{ ambush: number; aim: number }, { ambush: number; aim: number }] = [{ ambush: 0, aim: 0 }, { ambush: 0, aim: 0 }];
  stats: [Stats, Stats] = [{ shots: 0, saved: 0, finished: 0, prisoners: 0, tourniquets: 0 }, { shots: 0, saved: 0, finished: 0, prisoners: 0, tourniquets: 0 }];
  winner: -1 | 0 | 1 | 2 = -1;
  private endT = 0;
  private teamT = 0;
  night = false;
  visionMul = 1;

  constructor(public world: World, public fx: FX, public sound: Sound, public settings: Settings, public map: MapBuild, public countries: [Country, Country]) {
    this.group.add(fx.group);
    for (const team of [0, 1] as const) this.spawnSquad(team, countries[team], team === 0 ? settings.squad : settings.enemySquad);
  }

  private spawnSquad(team: 0 | 1, c: Country, n: number) {
    const sp = team === 0 ? this.map.spawnA : this.map.spawnB;
    const names = [...c.names].sort(() => Math.random() - 0.5);
    for (let i = 0; i < n; i++) {
      const role: Role = i === 0 ? 'leader' : i === 1 ? 'medic' : i === 2 || i === 7 ? 'mg' : i === 3 || i === 9 ? 'marksman' : 'rifleman';
      const s = new Soldier(team * 100 + i, team, c, names[i % names.length], role);
      const col = i % 5, row = Math.floor(i / 5);
      const k = this.world.nearestFree(sp.x + (col - 2) * 2.1, sp.z + (team === 0 ? 1 : -1) * row * 2);
      s.pos.set(this.world.cx(k), this.world.nh[k], this.world.cz(k));
      s.yaw = team === 0 ? Math.PI : 0;
      s.stance = 'crouch';
      s.visual = new SoldierVisual(s);
      this.group.add(s.visual.root);
      this.soldiers.push(s);
      this.pose(s, 1);
    }
  }

  addLog(text: string, kind: LogMsg['kind'] = 'info') {
    this.log.push({ id: this.logId++, text, kind, t: this.time });
    if (this.log.length > 30) this.log.shift();
  }

  team(t: number) { return this.soldiers.filter((s) => s.team === t); }
  fighting(t: number) { return this.soldiers.filter((s) => s.team === t && s.combatant && !s.downed && (!s.noWeapon || !!s.rescue)); }

  // ------------------------------------------------------------ main step
  update(dt: number) {
    this.time += dt;
    this.teamT -= dt;
    if (this.teamT <= 0) { this.teamT = 0.6; teamThink(this, 0); teamThink(this, 1); }
    this.abilityCd[0] = Math.max(0, this.abilityCd[0] - dt);
    this.abilityCd[1] = Math.max(0, this.abilityCd[1] - dt);
    for (const s of this.soldiers) this.updateSoldier(s, dt);
    this.separate(dt);
    for (const s of this.soldiers) this.pose(s, dt);
    this.updateProjectiles(dt);
    this.updateGrenades(dt);
    this.updateStrikes(dt);
    this.updateDrones(dt);
    this.updateSmoke(dt);
    for (const d of this.dropped) {
      if (d.rest) continue;
      d.vy -= 9.8 * dt;
      d.mesh.position.x += d.vx * dt; d.mesh.position.z += d.vz * dt; d.mesh.position.y += d.vy * dt;
      const g = this.world.height(d.mesh.position.x, d.mesh.position.z) + 0.05;
      if (d.mesh.position.y <= g) { d.mesh.position.y = g; d.rest = true; d.mesh.rotation.set(0, Math.random() * 6, Math.PI / 2); }
    }
    this.checkEnd(dt);
  }

  private checkEnd(dt: number) {
    if (this.winner !== -1) return;
    const a = this.fighting(0).length, b = this.fighting(1).length;
    if (a === 0 || b === 0) {
      this.endT += dt;
      if (this.endT > 4) this.winner = a === 0 && b === 0 ? 2 : a === 0 ? 1 : 0;
    } else this.endT = 0;
  }

  private updateSoldier(s: Soldier, dt: number) {
    s.age += dt;
    s.sayT -= dt;
    s.flinch = Math.max(0, s.flinch - dt * 3);
    s.shotKick = Math.max(0, s.shotKick - dt * 9);
    if (!s.alive || s.evacuated) return;

    // blood loss
    const rate = s.bleedRate;
    if (rate > 0.02) {
      s.blood -= rate * dt * this.settings.bleed * 0.75;
      if (Math.random() < dt * Math.min(3, rate * 0.6)) this.fx.decal('blood', s.pos.x + gauss() * 0.3, s.pos.z + gauss() * 0.3, 0.12 + Math.random() * 0.25);
      if (rate > 2 && !s.ragdoll && Math.random() < dt * 4) this.fx.puff('smoke', s.pos.x, s.pos.y + 0.6, s.pos.z, 0x5a0704, { size: 0.07, life: 0.5, a: 0.9, grav: 7 });
    }
    if (s.blood <= 0) { this.kill(s, 'кровопотеря'); return; }
    if (s.conscious && s.blood < 42) {
      s.conscious = false;
      s.rescue = null;
      this.addLog(`${s.name} теряет сознание`, s.team === 0 ? 'bad' : 'info');
      this.knockdown(s, _d.set(0, 0, 0), 0.5);
    }

    s.suppression = Math.max(0, s.suppression - dt * (0.12 + s.country.traits.discipline * 0.22));
    const baseMorale = 55 + s.country.traits.bravery * 45;
    if (s.suppression < 0.2 && s.morale < baseMorale) s.morale += dt * 2.5;

    if (s.ragdoll) {
      s.ragdoll.step(dt, this.world);
      s.ragT -= dt;
      const p = s.ragdoll.p;
      s.pos.set(p[J.PELVIS].x, this.world.height(p[J.PELVIS].x, p[J.PELVIS].z), p[J.PELVIS].z);
      if (s.ragdoll.maxImpact > 7.5 && !s.fractured) this.fallDamage(s, s.ragdoll.maxImpact);
      if (s.alive && s.conscious && s.ragT <= 0 && s.ragdoll && !s.carriedBy) {
        const n = p[J.NECK], pv = p[J.PELVIS];
        const inside = Math.abs(s.pos.y - p[J.PELVIS].y) < 0.8;
        if (inside) {
          s.yaw = Math.atan2(n.x - pv.x, n.z - pv.z);
          s.ragdoll = null;
          s.stance = s.downed || s.legs > 0 ? 'prone' : 'crouch';
          const k = this.world.nearestFree(s.pos.x, s.pos.z);
          if (this.world.blocked[this.world.idx(s.pos.x, s.pos.z)]) s.pos.set(this.world.cx(k), this.world.nh[k], this.world.cz(k));
          s.path = [];
        }
      }
      return;
    }
    if (!s.conscious) { if (!s.carriedBy) startRagdoll(s, _d.set(0, 0, 0)); return; }
    if (s.carriedBy || s.surrendered) return;

    s.thinkT -= dt;
    if (s.thinkT <= 0) { s.thinkT = 0.22 + Math.random() * 0.2; think(this, s); }
    if (s.rescue) updateRescue(this, s, dt);
    this.move(s, dt);
    this.updateWeapon(s, dt);

    if (s.selfAidT > 0) {
      s.selfAidT -= dt * (0.6 + s.country.traits.medic);
      if (s.selfAidT <= 0) this.applyAid(s, s, true);
    }
    if (s.throwT > 0) s.throwT -= dt;
  }

  applyAid(medic: Soldier, p: Soldier, self: boolean) {
    let used = false;
    for (const limb of ['legL', 'legR', 'armL', 'armR'] as Limb[]) {
      if (p.bleed[limb] > 0.1) { p.bleed[limb] = 0; p.tq[limb] = true; used = true; this.stats[medic.team].tourniquets++; }
    }
    if (p.bleed.torso > 0) { p.bleed.torso *= self ? 0.4 : 0.04; used = true; }
    if (used) medic.kits = Math.max(0, medic.kits - 1);
    if (!self) {
      p.stabilized = true;
      p.blood = Math.min(100, p.blood + 8 + (medic.role === 'medic' ? 14 : 0));
      if (p.blood > 46 && !p.conscious) { p.conscious = true; if (p.ragdoll) p.ragT = 1.2; }
    }
    if (p.blood > 30) p.talk(self ? 'Жгут наложен!' : 'Жить буду...');
  }

  private move(s: Soldier, dt: number) {
    const t = s.country.traits;
    let speed = 0;
    if (s.path.length && s.selfAidT <= 0 && s.throwT <= 0 && !(s.rescue?.phase === 'treat')) {
      speed = s.stance === 'stand' ? (s.run ? 4.1 : 2.2) : s.stance === 'crouch' ? (s.run ? 2.7 : 1.6) : 0.65;
      speed *= t.speed;
      if (s.legs > 0 && s.stance !== 'prone') speed = Math.min(speed, 1.4) * 0.75;
      if (s.stance === 'prone' && s.wounded) speed *= 0.7;
      if (s.fractured) speed *= 0.65;
      if (s.blood < 65) speed *= 0.75;
      if (s.suppression > 0.7) speed *= 0.75;
      if (s.rescue?.phase === 'move') speed = (s.rescue.drag ? 1.15 : 1.9) * t.speed;
      if (s.role === 'mg') speed *= 0.9;
      const w = s.path[0];
      const dx = w.x - s.pos.x, dz = w.z - s.pos.z, d = Math.hypot(dx, dz);
      const step = speed * dt;
      if (d <= step + 0.12) s.path.shift();
      if (d > 0.01) {
        const k = Math.min(step, d) / d;
        s.pos.x += dx * k; s.pos.z += dz * k;
        let face = Math.atan2(dx, dz);
        if (s.rescue?.phase === 'move' && s.rescue.drag) face += Math.PI;
        if (!s.aiming) this.turn(s, face, dt * 9);
      }
    }
    const gy = this.world.height(s.pos.x, s.pos.z);
    s.pos.y += (gy - s.pos.y) * Math.min(1, dt * 14);
    s.speed = speed;
    s.moving += ((speed > 0.1 ? 1 : 0) - s.moving) * Math.min(1, dt * 8);
    s.walkPhase += speed * dt * (s.stance === 'prone' ? 6.5 : speed > 2.6 ? 2.5 : 3.6);
    if (s.run && speed > 3 && Math.random() < dt * 5) this.fx.puff('smoke', s.pos.x, s.pos.y + 0.05, s.pos.z, 0x8a7a60, { size: 0.25, grow: 0.6, life: 0.6, a: 0.25 });
  }

  turn(s: Soldier, yaw: number, rate: number) {
    let d = yaw - s.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    s.yaw += Math.max(-rate, Math.min(rate, d));
    return Math.abs(d);
  }

  private separate(dt: number) {
    const L = this.soldiers;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (!a.alive || a.ragdoll || a.carriedBy || a.evacuated) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (!b.alive || b.ragdoll || b.carriedBy || b.evacuated) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
        if (d2 > 0.5 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = ((0.7 - d) / d) * Math.min(0.5, dt * 3);
        if (!this.world.blocked[this.world.idx(a.pos.x - dx * push, a.pos.z - dz * push)]) { a.pos.x -= dx * push; a.pos.z -= dz * push; }
        if (!this.world.blocked[this.world.idx(b.pos.x + dx * push, b.pos.z + dz * push)]) { b.pos.x += dx * push; b.pos.z += dz * push; }
      }
    }
  }

  private gunPose: GunPose = { pos: new THREE.Vector3(), dir: new THREE.Vector3() };

  private pose(s: Soldier, dt: number) {
    if (s.evacuated) { s.visual.root.visible = false; return; }
    const g = this.gunPose;
    let headYaw = 0;
    if (s.ragdoll) {
      for (let i = 0; i < 15; i++) s.joints[i].copy(s.ragdoll.p[i]);
      g.pos.copy(s.joints[J.RH]); g.dir.subVectors(s.joints[J.LH], s.joints[J.RH]).normalize();
      if (!s.alive || !s.conscious) g.pos.y = -20;
    } else {
      let local: THREE.Vector3[];
      let base: Soldier = s;
      if (s.carriedBy) {
        base = s.carriedBy;
        local = carriedPose(!!base.rescue?.drag, this.time, base.walkPhase);
        s.pos.copy(base.pos);
        g.pos.set(0, -20, 0); g.dir.set(0, 0, 1);
      } else {
        local = localPose(s, this.time, g);
        toWorld(g.pos, s.pos, s.yaw, g.pos);
        const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), dx = g.dir.x, dz = g.dir.z;
        g.dir.x = dx * c + dz * sn; g.dir.z = -dx * sn + dz * c;
      }
      const k = Math.min(1, dt * 16);
      for (let i = 0; i < 15; i++) {
        toWorld(local[i], base.pos, base.yaw, _q);
        if (s.joints[i].distanceToSquared(_q) > 9) s.joints[i].copy(_q);
        else s.joints[i].lerp(_q, k);
      }
      if (!s.aiming && s.moving < 0.3 && s.alive) headYaw = Math.sin(s.age * 0.7 + s.id) * 0.8 * (1 - Math.min(1, s.suppression));
    }
    s.visual.update(g.pos, g.dir, headYaw, false);
    if (!s.alive) s.visual.gun.visible = false;
  }

  // ------------------------------------------------------------ weapons
  private updateWeapon(s: Soldier, dt: number) {
    s.fireCd -= dt;
    if (s.noWeapon || s.rescue?.phase === 'move' || s.rescue?.phase === 'treat' || s.selfAidT > 0 || s.throwT > 0) { s.aiming = false; return; }
    const w = s.usingPistol ? s.country.pistol : s.weapon;
    if (s.reloadT > 0) {
      s.reloadT -= dt * (s.arms ? 0.55 : 1) * (s.suppression > 0.5 ? 0.75 : 1);
      if (s.reloadT <= 0) {
        const n = s.usingPistol ? w.mag : Math.min(w.mag, s.reserve);
        if (!s.usingPistol) s.reserve -= n;
        s.ammo = n;
      }
      return;
    }
    if (s.ammo <= 0) {
      if (!s.usingPistol && s.reserve <= 0) { s.usingPistol = true; s.ammo = s.country.pistol.mag; return; }
      s.reloadT = w.reload;
      s.burstLeft = 0;
      this.sound.click(s.pos.x, s.pos.z);
      if (Math.random() < 0.4) s.talk('Перезарядка!');
      return;
    }
    const suppressPoint = (s as Soldier & { supp?: THREE.Vector3 }).supp;
    const t = s.forced && s.forced.alive ? s.forced : s.target;
    let aim: THREE.Vector3 | null = null;
    if (t && t.alive) aim = this.aimPoint(s, t, _e);
    else if (suppressPoint) aim = _e.copy(suppressPoint);
    if (!aim || !s.aiming) { s.burstLeft = 0; return; }
    const dx = aim.x - s.pos.x, dz = aim.z - s.pos.z;
    const off = this.turn(s, Math.atan2(dx, dz), dt * (s.wounded ? 3.5 : 7));
    const eyeY = s.joints[J.NECK].y - 0.1;
    s.aimPitch = Math.atan2(aim.y - eyeY, Math.hypot(dx, dz));
    if (s.reactT > 0) { s.reactT -= dt; return; }
    if (off > 0.2 || s.fireCd > 0) return;
    if (s.burstLeft <= 0) {
      s.burstLeft = w.burst[0] + Math.floor(Math.random() * (w.burst[1] - w.burst[0] + 1));
    }
    this.fire(s, aim);
    s.burstLeft--;
    s.fireCd = 60 / w.rpm;
    if (s.burstLeft <= 0) {
      s.fireCd = (w.cls === 'sniper' ? 2.2 + Math.random() * 1.8 : 0.6 + Math.random() * 1.3 * (s.country.traits.discipline + 0.3)) * (suppressPoint && !t ? 1.3 : 1);
    }
  }

  aimPoint(s: Soldier, t: Soldier, out: THREE.Vector3): THREE.Vector3 {
    const from = s.joints[J.HEAD];
    for (const j of [-1, J.HEAD, J.LH, J.PELVIS, J.LF]) {
      if (j === -1) t.chest(out); else out.copy(t.joints[j]);
      if (this.world.los(from.x, from.y - 0.12, from.z, out.x, out.y, out.z) > 0.1) return out;
    }
    return t.chest(out);
  }

  private fire(s: Soldier, aim: THREE.Vector3) {
    const w = s.usingPistol ? s.country.pistol : s.weapon;
    const c = s.country.traits;
    s.ammo--;
    s.shotKick = 1;
    (s as Soldier & { lastShot?: number }).lastShot = this.time;
    this.stats[s.team].shots++;
    const n = s.joints[J.NECK];
    _o.set(n.x + Math.sin(s.yaw) * 0.25 - Math.cos(s.yaw) * 0.08, n.y - 0.08, n.z + Math.cos(s.yaw) * 0.25 + Math.sin(s.yaw) * 0.08);
    const dist = _o.distanceTo(aim);
    _d.copy(aim).sub(_o);
    const flight = dist / w.vel;
    _d.y += 4.9 * flight * flight;
    _d.normalize();
    let spread = w.spread * (1.75 - c.accuracy) * 2.5;
    if (w.cls === 'sniper') spread *= 1.3;
    // a head peeking over cover is a tiny, hurried target
    const tgt = s.forced ?? s.target;
    if (tgt && aim.distanceToSquared(tgt.joints[J.HEAD]) < 0.01) spread *= 1.5;
    if (s.speed > 0.3) spread *= 2.6;
    if (s.stance === 'crouch') spread *= 0.8;
    if (s.stance === 'prone') spread *= 0.65;
    spread *= 1 + s.suppression * 2.6;
    if (s.wounded) spread *= 1.7;
    if (s.blood < 70) spread *= 1.3;
    if (this.buff[s.team].aim > this.time) spread *= 0.45;
    if (this.buff[s.team].ambush > this.time) spread *= 0.7;
    if (s.team === 1) spread *= [1.7, 1.1, 0.75][this.settings.difficulty];
    if (this.night && !s.country.extras.includes('nvg')) spread *= 1.35;
    if (w.cls !== 'sniper') spread *= 1 + Math.min(0.5, (w.burst[1] > 1 ? 1 : 0) * 0.2);
    _d.x += gauss() * spread; _d.y += gauss() * spread * 0.7; _d.z += gauss() * spread;
    _d.normalize();
    const muzzle = _q.copy(_o).addScaledVector(_d, w.len * 0.55);
    this.projectiles.push({ p: _o.clone(), v: _d.clone().multiplyScalar(w.vel), v0: w.vel, pen: w.pen, dmg: w.dmg, owner: s, team: s.team, tracer: s.ammo % w.tracer === 0, frag: false, life: 1.2, skip: null, cls: w.cls, near: new Set() });
    this.fx.puff('glow', muzzle.x, muzzle.y, muzzle.z, 0xffb04a, { size: 0.45, life: 0.055, a: 1, spd: 0, grow: 0 });
    this.fx.puff('glow', muzzle.x + _d.x * 0.2, muzzle.y + _d.y * 0.2, muzzle.z + _d.z * 0.2, 0xffe2a0, { size: 0.25, life: 0.045, a: 1, spd: 0 });
    if (Math.random() < 0.35) this.fx.puff('smoke', muzzle.x, muzzle.y, muzzle.z, 0x9a958c, { size: 0.2, grow: 0.7, life: 0.9, a: 0.2, up: 0.3 });
    this.fx.flash(muzzle, 0xffa040, this.night ? 18 : 6, 0.06, 9);
    const side = _e.set(-Math.cos(s.yaw), 0, Math.sin(s.yaw));
    this.fx.shells.add(_o, _d.set(side.x * 1.6 + gauss(), 1.5 + Math.random(), side.z * 1.6 + gauss()), _e.set(0.022, 0.065, 0.022), 0xc59a48);
    this.sound.shot(s.pos.x, s.pos.z, w.cls);
  }

  private updateProjectiles(dt: number) {
    const out: Projectile[] = [];
    const tail = new THREE.Vector3(), end = new THREE.Vector3(), start = new THREE.Vector3(), dir = new THREE.Vector3();
    for (const b of this.projectiles) {
      b.life -= dt;
      if (b.life <= 0) continue;
      let remain = dt, alive = true, guard = 0;
      start.copy(b.p);
      while (remain > 1e-5 && alive && guard++ < 6) {
        const speed = b.v.length();
        if (speed < 25) { alive = false; break; }
        dir.copy(b.v).divideScalar(speed);
        const len = speed * remain;
        let tHit = len;
        const wh = this.world.raycast(b.p.x, b.p.y, b.p.z, dir.x, dir.y, dir.z, len, b.skip);
        if (wh) tHit = wh.t;
        // terrain
        let ground = false;
        const steps = Math.ceil(tHit / 0.45);
        for (let i = 1; i <= steps; i++) {
          const t = (i / steps) * tHit;
          if (b.p.y + dir.y * t < this.world.height(b.p.x + dir.x * t, b.p.z + dir.z * t)) { tHit = ((i - 0.5) / steps) * tHit; ground = true; break; }
        }
        end.copy(b.p).addScaledVector(dir, tHit);
        // soldiers
        let victim: Soldier | null = null, zone: Zone = 'torso', joint = 0, ts = 1.01;
        for (const s of this.soldiers) {
          if (s === b.owner || s.evacuated) continue;
          if (!b.frag && s.team === b.team && !this.settings.friendlyFire) continue;
          const c = s.joints[J.PELVIS];
          _d.subVectors(c, b.p);
          const along = Math.max(0, Math.min(tHit, _d.dot(dir)));
          const near = _o.copy(b.p).addScaledVector(dir, along).distanceTo(c);
          if (near > 2.2) continue;
          if (s.team !== b.team && s.alive && !b.near.has(s.id)) {
            b.near.add(s.id);
            s.suppression = Math.min(1.4, s.suppression + (b.cls === 'mg' ? 0.17 : b.cls === 'sniper' ? 0.35 : 0.09) * (1.4 - s.country.traits.bravery * 0.6));
            if (!b.frag && near < 1.2 && Math.random() < 0.25) this.sound.crack(c.x, c.z);
          }
          for (const [a, bb, r, z] of HITBOXES) {
            const [param, d] = segSeg(b.p, end, s.joints[a], s.joints[bb]);
            if (d < r && param < ts) { ts = param; victim = s; zone = z; joint = bb; }
          }
        }
        if (victim) {
          _o.copy(b.p).addScaledVector(dir, tHit * ts);
          this.damage(victim, zone, dir, { dmg: b.dmg, frag: b.frag, shooter: b.owner, cls: b.cls, at: _o, joint });
          end.copy(_o);
          b.p.copy(end);
          alive = false;
          break;
        }
        if (ground) {
          const dust = 0x8a7a60;
          this.fx.puff('smoke', end.x, end.y + 0.08, end.z, dust, { n: 3, size: 0.16, grow: 0.8, life: 0.7, a: 0.55, up: 1.1, grav: 1.5 });
          if (Math.random() < 0.1 && !b.frag) this.sound.impact(end.x, end.z, false);
          if (this.settings.ricochet && dir.y > -0.12 && Math.random() < 0.22 && b.pen > 0.3) {
            b.p.copy(end); b.p.y += 0.08;
            b.v.y = Math.abs(b.v.y) + 8 + Math.random() * 12; b.v.multiplyScalar(0.45); b.pen *= 0.4; b.tracer = true;
            this.sound.ricochet(end.x, end.z);
          } else { b.p.copy(end); alive = false; }
          break;
        }
        if (wh) {
          const m = MATERIALS[wh.box.mat];
          remain -= wh.t / speed;
          if (wh.box.mat === 'wire') { b.p.copy(end); b.skip = wh.box; continue; }
          if (wh.box.mat === 'foliage') { b.p.copy(end); b.skip = wh.box; b.v.x += gauss() * 2; b.v.z += gauss() * 2; continue; }
          this.fx.puff('smoke', end.x + wh.nx * 0.05, end.y, end.z + wh.nz * 0.05, m.dust, { n: b.frag ? 1 : 3, size: 0.14, grow: 0.7, life: 0.65, a: 0.65, vx: wh.nx, vy: wh.ny, vz: wh.nz });
          if (m.spark && Math.random() < 0.6) this.fx.puff('glow', end.x, end.y, end.z, 0xffc070, { n: 3, size: 0.05, life: 0.18, a: 1, spd: 2.5, grav: 9, grow: 0 });
          if (!b.frag && Math.random() < 0.3) this.sound.impact(end.x, end.z, m.spark);
          if (wh.box.mesh) {
            wh.box.hp -= b.frag ? 6 : b.dmg * 0.5;
            if (wh.box.hp <= 0) this.destroy(wh.box, b.owner);
          }
          const graze = Math.abs(dir.x * wh.nx + dir.y * wh.ny + dir.z * wh.nz);
          if (this.settings.ricochet && graze < 0.45 && Math.random() < m.rico) {
            const dot = 2 * (b.v.x * wh.nx + b.v.y * wh.ny + b.v.z * wh.nz);
            b.v.x -= dot * wh.nx; b.v.y -= dot * wh.ny; b.v.z -= dot * wh.nz;
            b.v.x += gauss() * speed * 0.08; b.v.y += gauss() * speed * 0.08; b.v.z += gauss() * speed * 0.08;
            b.v.multiplyScalar(0.5);
            b.pen *= 0.5; b.dmg *= 0.6; b.tracer = true;
            b.p.copy(end).addScaledVector(_d.set(wh.nx, wh.ny, wh.nz), 0.03);
            b.skip = wh.box;
            b.owner = null;
            this.sound.ricochet(end.x, end.z);
            continue;
          }
          const thick = Math.min(wh.texit - wh.t, wh.box.mesh ? 0.3 : 2.5);
          const cost = m.resist * thick;
          if (!b.frag && wh.box.mat !== 'metal') this.fx.hole(end, wh.nx, wh.ny, wh.nz);
          if (cost < b.pen) {
            // punch through
            const k = 1 - (cost / b.pen) * 0.6;
            b.pen -= cost; b.dmg *= k;
            b.p.copy(b.p).addScaledVector(dir, wh.texit + 0.03);
            b.v.multiplyScalar(k);
            b.v.x += gauss() * 5; b.v.y += gauss() * 3; b.v.z += gauss() * 5;
            b.skip = wh.box;
            this.fx.puff('smoke', b.p.x, b.p.y, b.p.z, m.dust, { n: 5, size: 0.1, grow: 0.5, life: 0.5, a: 0.8, vx: dir.x * 2.5, vy: dir.y, vz: dir.z * 2.5 });
            continue;
          }
          b.p.copy(end); alive = false;
          break;
        }
        b.p.copy(end);
        remain = 0;
      }
      b.v.y -= 9.8 * dt;
      b.v.multiplyScalar(1 - 0.12 * dt);
      if (b.tracer) {
        _d.subVectors(b.p, start);
        const l = _d.length();
        tail.copy(b.p).addScaledVector(_d.normalize(), -Math.min(l, 3.2));
        if (b.team === 0) this.fx.tracer(tail, b.p, 1.6, 0.75, 0.2); else this.fx.tracer(tail, b.p, 0.5, 1.4, 0.35);
      } else if (b.frag) this.fx.tracer(tail.copy(b.p).addScaledVector(b.v, -0.008), b.p, 0.5, 0.35, 0.2);
      if (alive && Math.abs(b.p.x) < HALF + 20 && Math.abs(b.p.z) < HALF + 20) out.push(b);
    }
    this.projectiles = out;
  }

  destroy(box: Box, by: Soldier | null) {
    if (!box.alive) return;
    box.alive = false;
    if (box.mesh) box.mesh.visible = false;
    const cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2;
    this.world.refreshArea(cx, cz, 2);
    this.world.covers = this.world.covers.filter((c) => Math.hypot(c.x - cx, c.z - cz) > 1.3);
    if (box.explosive) {
      this.explode(new THREE.Vector3(cx, box.y0 + 0.6, cz), 0.9, by, -1);
      this.map.fires.push(new THREE.Vector3(cx, box.y0 + 0.2, cz));
    } else for (let i = 0; i < 16; i++) {
      this.fx.debris.add(_o.set(cx + gauss() * 0.4, box.y0 + 0.5 + gauss() * 0.3, cz + gauss() * 0.4), _d.set(gauss() * 4, 2 + Math.random() * 3, gauss() * 4), _e.set(0.35, 0.05, 0.1), 0x8c6c42);
    }
  }

  // ------------------------------------------------------------ wounds
  damage(s: Soldier, zone: Zone, dir: THREE.Vector3, o: { dmg: number; frag: boolean; shooter: Soldier | null; cls: string; at: THREE.Vector3; joint: number }) {
    const L = this.settings.lethality;
    this.fx.blood(o.at, dir, o.frag ? 0.5 : 1);
    this.sound.thud(o.at.x, o.at.z);
    const push = _q.copy(dir).multiplyScalar(o.cls === 'mg' || o.cls === 'sniper' ? 3.2 : o.frag ? 1.4 : 2);
    if (!s.alive) {
      s.ragdoll?.impulse(o.joint, push, 0.08);
      return;
    }
    s.flinch = 1;
    s.suppression = Math.min(1.5, s.suppression + 0.6);
    s.morale -= 14;
    s.selfAidT = 0;
    if (s.rescue) this.abortRescue(s);
    const credit = o.shooter && o.shooter.team !== s.team ? o.shooter : null;

    if (zone === 'head') {
      if (o.frag && Math.random() < 0.55) { s.talk('Каска спасла!'); this.knockdown(s, push, 1.5); return; }
      if (credit) credit.kills++;
      this.kill(s, 'ранение в голову', push, o.joint);
      return;
    }
    if (zone === 'torso') {
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      const plate = Math.abs(dir.x * fx + dir.z * fz) > 0.45;
      const stop = s.country.armor * (o.frag ? 1.35 : o.cls === 'pistol' ? 2.2 : o.cls === 'sniper' ? 0.3 : o.cls === 'mg' ? 0.6 : 0.85) * (plate ? 1 : 0.25);
      if (Math.random() < stop) {
        s.blood -= 2;
        s.talk('Броня держит!');
        if (!o.frag && Math.random() < 0.6) this.knockdown(s, push, 1);
        return;
      }
      s.wounds.torso++;
      s.bleed.torso += (o.frag ? 0.9 : 2.2 + Math.random() * 2) * L;
      s.blood -= (o.frag ? 7 : 15) * L;
      s.stabilized = false;
      if (s.wounds.torso >= 3 || Math.random() < (o.cls === 'sniper' ? 0.4 : o.frag ? 0.05 : 0.14) * L) {
        if (credit) credit.kills++;
        this.kill(s, 'ранение в грудь', push, o.joint);
        return;
      }
      s.talk('В грудь... не дышу...', 3);
    } else {
      s.wounds[zone]++;
      s.tq[zone] = false;
      const leg = zone === 'legL' || zone === 'legR';
      const artery = Math.random() < 0.14 * L;
      s.bleed[zone] += (artery ? 4.5 : leg ? 1.2 + Math.random() * 1.6 : 0.6 + Math.random() * 1.2) * L * (o.frag ? 0.55 : 1);
      s.blood -= (leg ? 7 : 5) * L;
      if (artery) this.addLog(`${s.name}: артериальное кровотечение!`, s.team === 0 ? 'bad' : 'info');
      if (leg) {
        if (Math.random() < 0.3) s.fractured = true;
        s.talk(Math.random() < 0.5 ? 'Нога!!! Жгут!' : 'Ранен в ногу!', 2.5);
      } else {
        s.talk('Рука!', 2);
        this.dropWeapon(s, dir);
        if (s.arms >= 2 || (s.wounds.armL > 0 && s.wounds.armR > 0)) s.noWeapon = true;
      }
    }
    if (s.team === 0 && !o.frag) this.sound.radio();
    this.addLog(`${s.team === 0 ? '' : 'Противник '}${s.name} ранен: ${zone === 'torso' ? 'корпус' : zone.startsWith('leg') ? 'нога' : 'рука'}`, s.team === 0 ? 'bad' : 'good');
    this.sound.scream(s.pos.x, s.pos.z, s.id, zone !== 'armL' && zone !== 'armR');
    s.path = [];
    if (zone.startsWith('leg') || zone === 'torso') this.knockdown(s, push, zone === 'torso' ? 2.5 : 1.3, o.joint);
    for (const m of this.soldiers) if (m.team === s.team && m !== s && m.alive && m.pos.distanceTo(s.pos) < 9) m.morale -= 4 * (1.4 - m.country.traits.bravery);
  }

  private fallDamage(s: Soldier, v: number) {
    s.fractured = true;
    if (!s.alive) return;
    if (v > 12.5) { this.kill(s, 'падение с высоты'); return; }
    s.wounds[Math.random() < 0.5 ? 'legL' : 'legR']++;
    s.blood -= 10;
    s.talk('Нога сломана!', 3);
    this.addLog(`${s.name}: перелом от падения`, s.team === 0 ? 'bad' : 'info');
    this.sound.scream(s.pos.x, s.pos.z, s.id, true);
  }

  knockdown(s: Soldier, vel: THREE.Vector3, duration: number, joint = J.NECK) {
    if (s.carriedBy) return;
    if (s.rescue) this.abortRescue(s);
    const fresh = !s.ragdoll;
    const rd = startRagdoll(s, _o.copy(vel).multiplyScalar(0.25));
    rd.impulse(joint, _o.copy(vel).setY(vel.y + 0.4), 0.15);
    if (fresh) s.ragT = 0.7 + duration * 0.5 + Math.random() * 0.6;
    else s.ragT = Math.max(s.ragT, duration * 0.5);
    s.path = [];
    s.cover = null;
    s.aiming = false;
  }

  kill(s: Soldier, cause: string, push?: THREE.Vector3, joint = J.NECK) {
    if (!s.alive) return;
    if (s.rescue) this.abortRescue(s);
    if (s.carriedBy) { const c = s.carriedBy; this.abortRescue(c); }
    s.alive = false;
    s.conscious = false;
    s.fate = cause;
    s.say = '';
    const rd = startRagdoll(s, _o.set(0, 0, 0));
    if (push) rd.impulse(joint, push, 0.25);
    this.dropWeapon(s, push ?? _o.set(0, 0, 0), true);
    this.fx.pool(s.pos.x, s.pos.z, 0.9 + Math.random() * 0.9);
    this.addLog(`${s.team === 0 ? '✝ ' : 'Противник '}${s.name} погиб — ${cause}`, s.team === 0 ? 'bad' : 'good');
    for (const m of this.soldiers) if (m.alive && m.team === s.team) m.morale -= (m.pos.distanceTo(s.pos) < 12 ? 16 : 6) * (1.35 - m.country.traits.bravery);
    this.intel[1 - s.team].delete(s.id);
  }

  private dropWeapon(s: Soldier, dir: THREE.Vector3, dead = false) {
    if (s.noWeapon || (s.usingPistol && !dead)) return;
    const w = s.usingPistol ? s.country.pistol : s.weapon;
    const mesh = new THREE.Mesh(weaponGeo(w), (s.visual.gun as THREE.Mesh).material);
    mesh.position.copy(s.joints[J.RH]);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.dropped.push({ mesh, vy: 1.5, vx: dir.x * 0.4 + gauss(), vz: dir.z * 0.4 + gauss(), rest: false });
    if (dead) { s.noWeapon = true; return; }
    s.usingPistol = true;
    s.ammo = s.country.pistol.mag;
    s.reloadT = 1.2;
    s.burstLeft = 0;
  }

  abortRescue(s: Soldier) {
    const r = s.rescue;
    if (!r) return;
    const p = r.patient;
    if (p.carriedBy === s) {
      p.carriedBy = null;
      startRagdoll(p, _o.set(0, 0, 0));
      p.ragT = 2;
    }
    s.rescue = null;
    s.path = [];
  }

  surrender(s: Soldier) {
    if (s.surrendered || !s.alive) return;
    s.surrendered = true;
    s.noWeapon = true;
    s.stance = 'kneel';
    s.path = [];
    s.aiming = false;
    s.target = null;
    if (s.rescue) this.abortRescue(s);
    this.stats[1 - s.team].prisoners++;
    s.talk('Не стреляй! Сдаюсь!', 4);
    this.addLog(`${s.name} бросил оружие и сдался`, s.team === 0 ? 'bad' : 'good');
  }

  // ------------------------------------------------------------ explosives
  throwGrenade(s: Soldier, x: number, z: number, kind: 'frag' | 'smoke') {
    if (s.ragdoll || !s.combatant || s.arms > 0) return false;
    if (kind === 'frag') { if (s.grenades <= 0) return false; s.grenades--; } else { if (s.smokes <= 0) return false; s.smokes--; }
    s.throwT = 0.8;
    const p = new THREE.Vector3(s.pos.x, s.pos.y + 1.5, s.pos.z);
    this.turn(s, Math.atan2(x - s.pos.x, z - s.pos.z), 10);
    let dx = x - p.x, dz = z - p.z;
    const d = Math.hypot(dx, dz), max = 24;
    if (d > max) { dx *= max / d; dz *= max / d; }
    const T = 0.7 + Math.min(d, max) / 18;
    const ty = this.world.height(p.x + dx, p.z + dz);
    const v = new THREE.Vector3(dx / T + gauss() * 0.6, (ty - p.y) / T + 4.9 * T, dz / T + gauss() * 0.6);
    this.spawnGrenade(p, v, kind === 'frag' ? 3.6 : 1.6, kind, s, s.team);
    s.talk(kind === 'frag' ? 'Граната!' : 'Дым!');
    return true;
  }

  spawnGrenade(p: THREE.Vector3, v: THREE.Vector3, fuse: number, kind: 'frag' | 'smoke', owner: Soldier | null, team: number) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: kind === 'frag' ? 0x2f3522 : 0x8a8a80, roughness: 0.6 }));
    mesh.position.copy(p);
    this.group.add(mesh);
    this.grenades.push({ p, v, fuse, kind, mesh, owner, team });
  }

  private updateGrenades(dt: number) {
    for (const g of this.grenades) {
      g.fuse -= dt;
      g.v.y -= 9.8 * dt;
      const speed = g.v.length();
      if (speed > 0.05) {
        const dir = _d.copy(g.v).divideScalar(speed);
        const h = this.world.raycast(g.p.x, g.p.y, g.p.z, dir.x, dir.y, dir.z, speed * dt + 0.08);
        if (h && h.box.mat !== 'foliage') {
          if (h.nx) g.v.x *= -0.35; if (h.ny) g.v.y *= -0.35; if (h.nz) g.v.z *= -0.35;
        } else g.p.addScaledVector(g.v, dt);
      }
      const gy = this.world.height(g.p.x, g.p.z) + 0.09;
      if (g.p.y < gy) {
        g.p.y = gy;
        if (g.v.y < -1.5) this.sound.click(g.p.x, g.p.z);
        g.v.y = -g.v.y * 0.3; g.v.x *= 0.65; g.v.z *= 0.65;
      }
      g.mesh.position.copy(g.p);
      if (g.kind === 'smoke' && g.fuse <= 0) {
        this.smokeSrc.push({ x: g.p.x, y: g.p.y, z: g.p.z, t: 20 });
        this.world.smokes.push({ x: g.p.x, y: g.p.y + 1, z: g.p.z, r: 0.5, t: 0, life: 22 });
      } else if (g.fuse <= 0) this.explode(g.p.clone(), 1, g.owner, g.team);
      else if (g.kind === 'frag' && Math.random() < dt * 10) this.fx.puff('smoke', g.p.x, g.p.y, g.p.z, 0x999999, { size: 0.08, life: 0.3, a: 0.4 });
    }
    this.grenades = this.grenades.filter((g) => {
      if (g.fuse > 0) return true;
      this.group.remove(g.mesh);
      g.mesh.geometry.dispose();
      return false;
    });
  }

  explode(p: THREE.Vector3, power: number, owner: Soldier | null, team: number) {
    this.sound.explosion(p.x, p.z);
    const fx = this.fx;
    fx.shake = Math.min(1, fx.shake + 0.5 * power);
    fx.flash(p, 0xff8830, 120 * power, 0.35, 28);
    fx.puff('glow', p.x, p.y + 0.3, p.z, 0xffa030, { n: 16, size: 1.3 * power, grow: 3, life: 0.28, a: 0.9, spd: 3, up: 1.5 });
    fx.puff('glow', p.x, p.y + 0.2, p.z, 0xffd080, { n: 30, size: 0.09, grow: 0, life: 0.7, a: 1, spd: 9, grav: 9, up: 4 });
    fx.puff('smoke', p.x, p.y + 0.4, p.z, 0x2c2824, { n: 24, size: 1.1 * power, grow: 1.5, life: 3.5, a: 0.75, spd: 2.2, up: 1.6, drag: 1.4, jitter: 0.8 });
    fx.puff('smoke', p.x, p.y + 0.1, p.z, 0x8a7a62, { n: 30, size: 0.7, grow: 1.4, life: 2.2, a: 0.55, spd: 6, up: 0.4, drag: 2.5 });
    const gy = this.world.height(p.x, p.z);
    if (p.y - gy < 1) fx.decal('scorch', p.x, p.z, 3.2 * power);
    for (let i = 0; i < 24 * power; i++) {
      fx.debris.add(_o.set(p.x, p.y + 0.15, p.z), _d.set(gauss() * 8, 3 + Math.random() * 7, gauss() * 8), _e.set(0.05 + Math.random() * 0.14, 0.05 + Math.random() * 0.08, 0.05 + Math.random() * 0.12), Math.random() < 0.5 ? 0x4a4032 : 0x77705f);
    }
    for (const b of this.world.boxes) {
      if (!b.alive || !b.mesh) continue;
      const d = Math.hypot((b.x0 + b.x1) / 2 - p.x, (b.z0 + b.z1) / 2 - p.z);
      if (d < 3.5 * power) { b.hp -= (3.5 * power - d) * 30; if (b.hp <= 0) setTimeout(() => this.destroy(b, owner), 60 + Math.random() * 120); }
    }
    const R = 6 * power;
    for (const s of this.soldiers) {
      if (s.evacuated) continue;
      const c = s.chest(_e);
      const d = c.distanceTo(p);
      if (d > R) { if (d < R * 2.5) s.suppression = Math.min(1.5, s.suppression + 0.35); continue; }
      if (this.world.los(p.x, p.y + 0.3, p.z, c.x, c.y + 0.2, c.z) < 0.1) { s.suppression = Math.min(1.5, s.suppression + 0.5); continue; }
      const k = 1 - d / R;
      const low = s.stance === 'prone' && d > 1.8;
      const vel = new THREE.Vector3().subVectors(c, p).normalize().multiplyScalar(k * 8 * power * (low ? 0.3 : 1));
      vel.y = Math.abs(vel.y) * 0.5 + k * 4.5 * (low ? 0.3 : 1);
      s.suppression = 1.5;
      if (s.alive && d < 1.7 * power * this.settings.lethality && (team !== s.team || this.settings.friendlyFire || d < 1.5)) {
        if (owner && owner.team !== s.team) owner.kills++;
        this.kill(s, 'взрыв', vel, J.PELVIS);
      } else if (!s.alive) { s.ragdoll?.impulse(J.PELVIS, vel, 0.6); }
      else if (s.carriedBy) continue;
      else if (d < R * 0.65 && !low) { this.knockdown(s, vel, 2 + k * 3, J.PELVIS); s.talk('Контузия...', 2); s.morale -= 12; }
    }
    const n = Math.round((this.settings.quality > 0 ? 80 : 50) * power);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, y = Math.random() * 0.75 - 0.12, h = Math.sqrt(1 - y * y);
      const sp = 60 + Math.random() * 60;
      this.projectiles.push({ p: new THREE.Vector3(p.x, p.y + 0.25, p.z), v: new THREE.Vector3(Math.cos(a) * h * sp, y * sp, Math.sin(a) * h * sp), v0: sp, pen: 0.35, dmg: 25, owner: null, team: -1, tracer: false, frag: true, life: 0.14 + Math.random() * 0.12, skip: null, cls: 'frag', near: new Set() });
    }
  }

  private updateStrikes(dt: number) {
    for (const s of this.strikes) {
      s.t -= dt;
      if (!s.whistled && s.t < 1) { s.whistled = true; this.sound.whistle(s.x, s.z, s.t); }
      if (s.t <= 0) this.explode(new THREE.Vector3(s.x, this.world.height(s.x, s.z) + 0.15, s.z), s.power, null, -1);
    }
    this.strikes = this.strikes.filter((s) => s.t > 0);
  }

  private makeDrone() {
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0x222220, roughness: 0.6 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.35), m));
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1, 0.03, 0.05), m);
      arm.rotation.y = a; g.add(arm);
    }
    for (const x of [-0.35, 0.35]) for (const z of [-0.35, 0.35]) {
      const r = new THREE.Mesh(new THREE.CircleGeometry(0.2, 10), new THREE.MeshBasicMaterial({ color: 0x777777, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
      r.rotation.x = -Math.PI / 2; r.position.set(x, 0.07, z); g.add(r);
    }
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.05), new THREE.MeshBasicMaterial({ color: 0xff2200 }));
    led.position.set(0, -0.06, 0.18); g.add(led);
    return g;
  }

  private updateDrones(dt: number) {
    for (const d of this.drones) {
      d.t += dt;
      this.sound.buzz(d.mesh.position.x, d.mesh.position.z);
      if (d.kind === 'recon') {
        d.mesh.position.set(Math.cos(d.t * 0.45) * 17, 11 + Math.sin(d.t * 3) * 0.2, Math.sin(d.t * 0.45) * 17);
      } else {
        const m = d.mesh.position;
        const home = d.team === 0 ? this.map.spawnA : this.map.spawnB;
        const goal = d.drops > 0 ? { x: d.tx, z: d.tz } : home;
        const dx = goal.x - m.x, dz = goal.z - m.z, dist = Math.hypot(dx, dz);
        if (dist > 0.4) { const k = Math.min(dist, 11 * dt) / dist; m.x += dx * k; m.z += dz * k; }
        m.y = this.world.height(m.x, m.z) + 8 + Math.sin(d.t * 5) * 0.15;
        if (d.drops > 0 && dist <= 0.4) {
          d.drops--;
          this.spawnGrenade(m.clone().setY(m.y - 0.3), new THREE.Vector3(gauss() * 0.5, -1, gauss() * 0.5), 1.45, 'frag', null, -1);
          d.tx += gauss() * 3; d.tz += gauss() * 3;
        }
        if (d.drops <= 0 && dist < 1) d.t = 100;
      }
    }
    this.drones = this.drones.filter((d) => {
      const alive = d.kind === 'recon' ? d.t < 14 : d.t < 20;
      if (!alive) this.group.remove(d.mesh);
      return alive;
    });
  }

  private updateSmoke(dt: number) {
    for (const s of this.world.smokes) {
      s.t += dt;
      s.r = s.t > s.life - 4 ? Math.max(0, (s.life - s.t) * 0.8) : Math.min(3.2, 0.5 + s.t * 0.9);
    }
    this.world.smokes = this.world.smokes.filter((s) => s.t < s.life);
    for (const s of this.smokeSrc) {
      s.t -= dt;
      if (Math.random() < dt * 22) this.fx.puff('smoke', s.x, s.y + 0.3, s.z, [0x8f8d86, 0xa9a69e, 0x77756f][(Math.random() * 3) | 0], { size: 0.9, grow: 0.5, life: 4.5, a: 0.38, spd: 0.8, up: 0.5, drag: 0.6, jitter: 2.4 });
    }
    this.smokeSrc = this.smokeSrc.filter((s) => s.t > 0);
  }

  // ------------------------------------------------------------ abilities
  useAbility(team: 0 | 1, x: number, z: number) {
    if (this.abilityCd[team] > 0) return false;
    const a = this.countries[team].ability;
    const info = ABILITY_INFO[a];
    this.abilityCd[team] = info.cd;
    const mine = this.team(team).filter((s) => s.alive && !s.evacuated);
    if (team === 0) { this.addLog(`Поддержка: ${info.name}`, 'radio'); this.sound.radio(); }
    else this.addLog(`Внимание: противник применяет «${info.name}»`, 'bad');
    switch (a) {
      case 'mortar': for (let i = 0; i < 3; i++) this.strikes.push({ t: 3 + i * 0.7, x: x + gauss() * 2.5, z: z + gauss() * 2.5, power: 1.25, team, whistled: false }); break;
      case 'barrage': for (let i = 0; i < 5; i++) this.strikes.push({ t: 4 + i * 0.45 + Math.random() * 0.3, x: x + gauss() * 5, z: z + gauss() * 5, power: 1.35, team, whistled: false }); break;
      case 'drone_recon': case 'drone_bomb': {
        const mesh = this.makeDrone();
        const home = team === 0 ? this.map.spawnA : this.map.spawnB;
        mesh.position.set(home.x, 9, home.z);
        this.group.add(mesh);
        this.drones.push({ mesh, kind: a === 'drone_recon' ? 'recon' : 'bomb', t: 0, team, tx: x, tz: z, drops: a === 'drone_bomb' ? 2 : 0 });
        if (a === 'drone_recon') this.revealUntil[team] = this.time + 14;
        break;
      }
      case 'smoke': for (let i = -1; i <= 1; i++) this.spawnGrenade(new THREE.Vector3(x + i * 3.2, this.world.height(x + i * 3.2, z) + 4, z + gauss()), new THREE.Vector3(), 1.2 + Math.random() * 0.4, 'smoke', null, team); break;
      case 'medevac':
        for (const s of mine) if (s.wounded) { this.applyAid(s, s, false); s.stabilized = true; s.blood = Math.min(100, s.blood + 20); }
        for (const s of mine) { s.kits += 1; s.smokes = Math.max(s.smokes, 1); s.morale += 20; }
        break;
      case 'ambush': this.buff[team].ambush = this.time + 15; for (const s of mine) s.talk('Тихо...'); break;
      case 'rally': for (const s of mine) { s.suppression = 0; s.morale = 100; s.talk('Держимся!'); } break;
      case 'marksman': case 'nvg': this.buff[team].aim = this.time + 12; break;
    }
    return true;
  }
}
