import * as THREE from 'three';
import type { Sim, Order } from './sim';
import { Soldier, J, startRagdoll } from './soldier';
import type { CoverPoint } from './world';
import { HALF } from './world';

type Ext = Soldier & { supp?: THREE.Vector3; lastShot?: number; flankSide?: number; stuckT?: number };
interface Threat { x: number; y: number; z: number; d: number }

const dist2d = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

export function canSee(sim: Sim, s: Soldier, e: Soldier) {
  const d = dist2d(s.pos, e.pos);
  const nvg = s.country.extras.includes('nvg');
  let range = (sim.night ? (nvg ? 36 : 23) : 52) * sim.visionMul;
  if (s.role === 'marksman') range *= 1.35;
  const shot = sim.time - ((e as Ext).lastShot ?? -99) < 1.3;
  if (!shot) {
    if (e.stance === 'prone') range *= 0.62;
    else if (e.stance !== 'stand') range *= 0.85;
    if (e.speed < 0.3) range *= 0.9;
    range *= 1.3 - e.country.traits.stealth * 0.45;
    if (sim.buff[e.team].ambush > sim.time) range *= 0.4;
  } else range *= 1.4;
  if (d > range) return false;
  const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
  const dot = ((e.pos.x - s.pos.x) * fx + (e.pos.z - s.pos.z) * fz) / (d || 1);
  if (dot < -0.15 && d > 7 && s.suppression < 0.15) return false;
  const h = s.joints[J.HEAD];
  const t = e.joints[J.HEAD], p = e.joints[J.PELVIS];
  return sim.world.los(h.x, h.y, h.z, t.x, t.y, t.z) > 0.1 || sim.world.los(h.x, h.y, h.z, p.x, p.y + 0.15, p.z) > 0.1;
}

function goTo(sim: Sim, s: Soldier, x: number, z: number, run: boolean) {
  x = Math.max(-HALF + 1.5, Math.min(HALF - 1.5, x));
  z = Math.max(-HALF + 1.5, Math.min(HALF - 1.5, z));
  s.run = run;
  if (s.pathGoal && s.path.length && Math.hypot(s.pathGoal.x - x, s.pathGoal.z - z) < 1.2) return;
  if (Math.hypot(s.pos.x - x, s.pos.z - z) < 0.45) { s.path = []; return; }
  s.pathGoal = { x, z };
  s.path = sim.world.findPath(s.pos.x, s.pos.z, x, z);
}

function releaseCover(s: Soldier) {
  if (s.cover && s.cover.taken === s.id) s.cover.taken = -1;
  s.cover = null;
}

export function findCover(sim: Sim, s: Soldier, threats: Threat[], cx: number, cz: number, radius: number, needFire: boolean): CoverPoint | null {
  const w = sim.world;
  const cand: { c: CoverPoint; score: number }[] = [];
  for (const c of w.covers) {
    const dc = Math.hypot(c.x - cx, c.z - cz);
    if (dc > radius) continue;
    if (c.taken !== -1 && c.taken !== s.id) {
      const o = sim.soldiers.find((q) => q.id === c.taken);
      if (o && o.alive && o.cover === c) continue;
    }
    const d = Math.hypot(c.x - s.pos.x, c.z - s.pos.z);
    let score = -d * 0.45 - dc * 0.2 - Math.abs(c.y - s.pos.y);
    for (let i = 0; i < Math.min(4, threats.length); i++) {
      const t = threats[i];
      const dx = t.x - c.x, dz = t.z - c.z, l = Math.hypot(dx, dz) || 1;
      const dot = (dx / l) * c.nx + (dz / l) * c.nz;
      if (dot > 0.4) score += 5 * dot;
      else if (l < 34) score -= 4;
      if (l < 6) score -= 6;
    }
    cand.push({ c, score });
  }
  if (!cand.length) return null;
  cand.sort((a, b) => b.score - a.score);
  if (needFire && threats.length) {
    const t = threats[0];
    for (const k of cand.slice(0, 9)) {
      if (w.los(k.c.x, k.c.y + 1.55, k.c.z, t.x, t.y, t.z) > 0.1) k.score += 5;
      if (w.los(k.c.x, k.c.y + 0.75, k.c.z, t.x, t.y, t.z) < 0.1) k.score += 3;
    }
    cand.sort((a, b) => b.score - a.score);
  }
  return cand[0].c;
}

function takeCover(sim: Sim, s: Soldier, c: CoverPoint, run: boolean) {
  releaseCover(s);
  s.cover = c;
  c.taken = s.id;
  goTo(sim, s, c.x, c.z, run);
}

function friendlyInLine(sim: Sim, s: Soldier, tx: number, tz: number) {
  const dx = tx - s.pos.x, dz = tz - s.pos.z, len = Math.hypot(dx, dz) || 1;
  for (const m of sim.soldiers) {
    if (m === s || m.team !== s.team || !m.alive || m.evacuated || m.ragdoll || m.stance === 'prone' || m.carriedBy) continue;
    const t = ((m.pos.x - s.pos.x) * dx + (m.pos.z - s.pos.z) * dz) / len;
    if (t < 0.3 || t > len - 0.5) continue;
    if (Math.abs((m.pos.x - s.pos.x) * dz - (m.pos.z - s.pos.z) * dx) / len < 0.55 && Math.abs(m.pos.y - s.pos.y) < 1) return true;
  }
  return false;
}

function engageCheck(sim: Sim, s: Soldier, t: Soldier) {
  const blocked = friendlyInLine(sim, s, t.pos.x, t.pos.z);
  if (blocked && !sim.settings.friendlyFire) return true; // bullets pass friends when FF is off
  return !blocked;
}

function perceive(sim: Sim, s: Soldier) {
  let best: Soldier | null = null, bs = -1e9;
  const threats: Threat[] = [];
  for (const e of sim.soldiers) {
    if (e.team === s.team || !e.alive || e.evacuated || e.surrendered) continue;
    if (!canSee(sim, s, e)) continue;
    sim.intel[s.team].set(e.id, { x: e.pos.x, z: e.pos.z, t: sim.time });
    const harmless = !e.conscious || (e.downed && e.noWeapon);
    if (harmless) continue;
    const d = dist2d(s.pos, e.pos);
    threats.push({ x: e.pos.x, y: e.joints[J.NECK].y, z: e.pos.z, d });
    let score = 40 - d + (e === s.target ? 9 : 0) + (e.target === s ? 7 : 0) - (e.downed ? 18 : 0) - (e.carriedBy ? 10 : 0);
    if (s.role === 'marksman' && (e.role === 'mg' || e.role === 'leader')) score += 9;
    if (score > bs) { bs = score; best = e; }
  }
  // remembered contacts
  for (const [, m] of sim.intel[s.team]) {
    const age = sim.time - m.t;
    if (age < 10) threats.push({ x: m.x, y: sim.world.height(m.x, m.z) + 1.3, z: m.z, d: dist2d(s.pos, m) + age });
  }
  threats.sort((a, b) => a.d - b.d);
  if (best !== s.target) {
    s.target = best;
    if (best) {
      s.reactT = (0.5 + Math.random() * 0.8) * (1.5 - s.country.traits.accuracy) * (s.team === 1 ? [2, 1.2, 0.8][sim.settings.difficulty] : 1);
      if (Math.random() < 0.18) s.talk(s.role === 'leader' ? 'Контакт!' : 'Вижу противника!');
    }
  }
  return threats;
}

function retreatPoint(sim: Sim, s: Soldier) {
  const sp = s.team === 0 ? sim.map.spawnA : sim.map.spawnB;
  return { x: sp.x + ((s.id % 5) - 2) * 1.4, z: sp.z + (s.team === 0 ? 2.5 : -2.5) };
}

function evacCheck(sim: Sim, s: Soldier) {
  const sp = s.team === 0 ? sim.map.spawnA : sim.map.spawnB;
  if (Math.hypot(s.pos.x - sp.x, s.pos.z - (sp.z + (s.team === 0 ? 2 : -2))) < 5) {
    s.evacuated = true;
    releaseCover(s);
    sim.addLog(`${s.name} вышел из боя живым`, s.team === 0 ? 'good' : 'info');
    return true;
  }
  return false;
}

export function think(sim: Sim, s: Soldier) {
  const e = s as Ext;
  const tr = s.country.traits;
  const threats = perceive(sim, s);
  const t = s.target;
  const order: Order = (s.order as Order | null) ?? sim.order[s.team];
  e.supp = undefined;
  const f0 = s.forced;
  // never keep firing at a man who has stopped fighting unless that was explicitly ordered
  if (f0 && (!f0.alive || f0.evacuated || f0.surrendered || (!f0.marked && (f0.downed || !f0.conscious)))) s.forced = null;

  // 1. grenades nearby
  for (const g of sim.grenades) {
    if (g.kind !== 'frag' || Math.hypot(g.p.x - s.pos.x, g.p.z - s.pos.z) > 4.5) continue;
    if (g.owner === s && g.fuse > 2.5) continue;
    if (s.legs >= 2 || Math.random() > 0.35 + tr.discipline * 0.4) continue;
    if (s.rescue) sim.abortRescue(s);
    releaseCover(s);
    const dx = s.pos.x - g.p.x, dz = s.pos.z - g.p.z, l = Math.hypot(dx, dz) || 1;
    s.stance = g.fuse < 0.9 ? 'prone' : 'stand';
    goTo(sim, s, s.pos.x + (dx / l) * 6, s.pos.z + (dz / l) * 6, true);
    s.aiming = false;
    s.talk('ГРАНАТА!');
    s.thinkT = 0.7;
    return;
  }

  // 2. badly wounded: stop own bleeding, crawl, shoot back
  if (s.downed) {
    s.stance = 'prone';
    s.run = false;
    releaseCover(s);
    s.aiming = !!t && t.pos.distanceTo(s.pos) < 28 && !s.noWeapon && engageCheck(sim, s, t);
    const limbBleed = s.bleed.legL + s.bleed.legR + s.bleed.armL + s.bleed.armR;
    if ((limbBleed > 0.1 || s.bleed.torso > 1) && s.arms < 2 && s.selfAidT <= 0 && s.kits > 0 && !s.aiming && Math.random() < 0.5 + tr.medic * 0.4) {
      s.selfAidT = 4.2;
      s.path = [];
      s.talk('Жгут... затягиваю...', 3);
    } else if (s.selfAidT <= 0 && !s.aiming && threats.length && s.wounds.torso < 2) {
      const c = findCover(sim, s, threats, s.pos.x, s.pos.z, 7, false);
      if (c) goTo(sim, s, c.x, c.z, false);
    }
    if (s.needsAid && Math.random() < 0.06) { s.talk(Math.random() < 0.5 ? 'Помогите!' : 'Медик!!', 2.5); sim.sound.scream(s.pos.x, s.pos.z, s.id, true); }
    return;
  }

  // 3. morale
  if (s.morale < 6 && t && s.wounded && sim.fighting(s.team).length <= 2 && t.pos.distanceTo(s.pos) < 16 && !s.manual) { sim.surrender(s); return; }
  if (s.morale < 16 && s.role !== 'leader' && !s.rescue) {
    const r = retreatPoint(sim, s);
    releaseCover(s);
    s.stance = 'crouch';
    s.aiming = !!t && Math.random() < 0.3;
    goTo(sim, s, s.pos.x + (r.x - s.pos.x) * 0.4, s.pos.z + (r.z - s.pos.z) * 0.4, true);
    if (Math.random() < 0.1) s.talk('Они везде! Отхожу!');
    s.morale += 3;
    return;
  }

  if (s.rescue) return; // handled each frame

  // 4. self aid
  const limbBleed = s.bleed.legL + s.bleed.legR + s.bleed.armL + s.bleed.armR + s.bleed.torso;
  if (limbBleed > 0.35 && s.kits > 0 && s.arms < 2 && (!t || s.cover || s.timeToBleed < 25)) {
    if (s.selfAidT <= 0) {
      const c = !s.cover && threats.length ? findCover(sim, s, threats, s.pos.x, s.pos.z, 8, false) : null;
      if (c && Math.hypot(c.x - s.pos.x, c.z - s.pos.z) > 0.6 && s.timeToBleed > 20) { takeCover(sim, s, c, true); s.aiming = false; return; }
      s.selfAidT = 3.2;
      s.path = [];
      s.talk('Перевязываюсь, прикройте!');
    }
    s.stance = 'crouch';
    s.aiming = false;
    return;
  }
  if (s.selfAidT > 0) { s.aiming = false; return; }

  if (!t && s.ammo < s.weapon.mag * 0.35 && s.reloadT <= 0 && !s.usingPistol && s.reserve > 0) { s.ammo = 0; }

  // 5. forced target
  if (s.forced) {
    const f = s.forced;
    if (canSee(sim, s, f)) { s.aiming = true; s.path = []; s.stance = 'crouch'; if (sim.world.los(s.pos.x, s.pos.y + 1, s.pos.z, f.pos.x, f.pos.y + 0.3, f.pos.z) < 0.1) s.stance = 'stand'; return; }
    if (!f.conscious || f.downed) { s.aiming = false; s.stance = 'crouch'; goTo(sim, s, f.pos.x, f.pos.z, false); return; }
  }

  // 6. retreat
  if (order === 'retreat' && !s.manual) {
    releaseCover(s);
    if (evacCheck(sim, s)) return;
    const r = retreatPoint(sim, s);
    s.aiming = !!t && Math.random() < 0.45 && engageCheck(sim, s, t);
    s.stance = s.suppression > 0.6 ? 'crouch' : 'stand';
    goTo(sim, s, r.x, r.z, !s.aiming);
    return;
  }

  // 7. direct movement order
  if (s.manual) {
    const d = Math.hypot(s.manual.x - s.pos.x, s.manual.z - s.pos.z);
    if (d > 1.1 && !(s.cover && Math.hypot(s.cover.x - s.manual.x, s.cover.z - s.manual.z) < 2.6)) {
      releaseCover(s);
      s.aiming = !!t && t.pos.distanceTo(s.pos) < 14 && engageCheck(sim, s, t);
      s.stance = s.suppression > 0.55 || order === 'cover' ? 'crouch' : 'stand';
      goTo(sim, s, s.manual.x, s.manual.z, !s.aiming);
      return;
    }
    if (!s.cover) {
      const c = findCover(sim, s, threats, s.manual.x, s.manual.z, 2.4, true);
      if (c) takeCover(sim, s, c, false);
    }
  }

  // 8. engage
  if (t) {
    const d = dist2d(s.pos, t.pos);
    const inCover = s.cover && Math.hypot(s.cover.x - s.pos.x, s.cover.z - s.pos.z) < 0.8;
    const clear = engageCheck(sim, s, t);
    // grenade against entrenched enemy
    if (s.grenades > 0 && d > 8 && d < 22 && s.arms === 0 && s.throwT <= 0 && (t.cover || Math.random() < 0.2) && Math.random() < tr.aggression * 0.035) {
      if (!sim.soldiers.some((m) => m.team === s.team && m.alive && dist2d(m.pos, t.pos) < 6)) {
        s.stance = 'stand'; s.aiming = false;
        sim.throwGrenade(s, t.pos.x, t.pos.z, 'frag');
        return;
      }
    }
    if (inCover) {
      const c = s.cover!;
      const dx = t.pos.x - c.x, dz = t.pos.z - c.z, l = Math.hypot(dx, dz) || 1;
      const protects = (dx / l) * c.nx + (dz / l) * c.nz > 0.15;
      if (!protects && !s.manual && d < 30) releaseCover(s);
      else {
        s.path = [];
        s.peekT -= 0.3;
        if (s.peekT <= 0) {
          s.peeking = !s.peeking;
          s.peekT = s.peeking ? 1.4 + Math.random() * 2 * tr.bravery + (s.role === 'mg' ? 2.5 : 0) : 0.4 + Math.random() * 1.2 + s.suppression * 2;
        }
        if (s.suppression > 0.5 + tr.bravery * 0.5) s.peeking = false;
        const crouchSees = sim.world.los(s.pos.x, s.pos.y + 1.05, s.pos.z, t.pos.x, t.joints[J.NECK].y, t.pos.z) > 0.1;
        s.stance = s.peeking ? (crouchSees ? 'crouch' : 'stand') : 'crouch';
        s.aiming = s.peeking && clear && s.reloadT <= 0;
        if (!s.peeking && Math.random() < 0.04) s.talk(s.suppression > 0.6 ? 'Головы не поднять!' : 'Сижу!');
        if (!clear && Math.random() < 0.3) releaseCover(s);
        return;
      }
    }
    if (!s.manual && d > 4) {
      const push = (order === 'advance' && t.suppression > 0.5) || (tr.aggression > 0.85 && d > 12);
      const center = push ? { x: s.pos.x + (t.pos.x - s.pos.x) * 0.3, z: s.pos.z + (t.pos.z - s.pos.z) * 0.3 } : s.pos;
      if (!s.cover || Math.random() < 0.12) {
        const c = findCover(sim, s, threats, center.x, center.z, order === 'hold' ? 4 : 10, true);
        if (c) takeCover(sim, s, c, true);
      }
      if (s.cover) {
        goTo(sim, s, s.cover.x, s.cover.z, true);
        s.stance = s.suppression > 0.7 ? 'crouch' : 'stand';
        s.aiming = clear && (d < 11 || Math.random() < 0.3);
        if (s.aiming) s.stance = 'crouch';
        return;
      }
    }
    // no cover: get low
    s.path = [];
    s.stance = d > 14 && (s.suppression > 0.3 || s.role !== 'rifleman') ? 'prone' : 'crouch';
    if (sim.world.los(s.pos.x, s.pos.y + (s.stance === 'prone' ? 0.45 : 1.05), s.pos.z, t.pos.x, t.joints[J.NECK].y, t.pos.z) < 0.1) s.stance = 'stand';
    s.aiming = clear;
    return;
  }

  // 9. suppressive fire on remembered positions
  s.aiming = false;
  if ((s.role === 'mg' || order === 'suppress') && !s.noWeapon && s.reloadT <= 0) {
    for (const [, m] of sim.intel[s.team]) {
      const age = sim.time - m.t;
      if (age > (order === 'suppress' ? 20 : 5) || dist2d(s.pos, m) > 45 || friendlyInLine(sim, s, m.x, m.z)) continue;
      const y = sim.world.height(m.x, m.z) + 0.9;
      const h = s.joints[J.HEAD];
      const hit = new THREE.Vector3(m.x - h.x, y - h.y, m.z - h.z);
      const len = hit.length();
      hit.normalize();
      const wall = sim.world.raycast(h.x, h.y, h.z, hit.x, hit.y, hit.z, len);
      if (wall && wall.t < len - 4) continue;
      e.supp = new THREE.Vector3(m.x + (Math.random() - 0.5) * 2, y, m.z + (Math.random() - 0.5) * 2);
      s.aiming = true;
      s.stance = 'crouch';
      s.path = [];
      if (Math.random() < 0.05) s.talk('Давлю!');
      return;
    }
  }

  // 10. manoeuvre
  if (s.manual) { s.stance = 'crouch'; return; }
  let goal: { x: number; z: number } | null = null;
  let nearest = 1e9;
  for (const [, m] of sim.intel[s.team]) {
    const d = dist2d(s.pos, m);
    if (sim.time - m.t < 25 && d < nearest) { nearest = d; goal = m; }
  }
  const enemySpawn = s.team === 0 ? sim.map.spawnB : sim.map.spawnA;
  if (!goal) goal = enemySpawn;
  const point = sim.orderPoint[s.team];
  if (point) goal = point;

  if (order === 'hold' || order === 'suppress' || order === 'cover') {
    if (!s.cover || (order === 'cover' && Math.random() < 0.05)) {
      const center = point ?? s.pos;
      const c = findCover(sim, s, threats.length ? threats : [{ x: enemySpawn.x, y: 1.3, z: enemySpawn.z, d: 30 }], center.x + (point ? ((s.id % 4) - 1.5) * 1.6 : 0), center.z, point ? 7 : 10, order !== 'cover');
      if (c) takeCover(sim, s, c, true);
    }
    if (s.cover && dist2d(s.pos, s.cover) > 0.6) { goTo(sim, s, s.cover.x, s.cover.z, true); s.stance = 'stand'; }
    else {
      s.stance = 'crouch';
      if (nearest < 1e8 && !s.path.length) sim.turn(s, Math.atan2(goal.x - s.pos.x, goal.z - s.pos.z), 1.5);
    }
    return;
  }

  if (order === 'flank') {
    if (e.flankSide === undefined) e.flankSide = s.id % 2 ? 1 : -1;
    const dx = goal.x - s.pos.x, dz = goal.z - s.pos.z, l = Math.hypot(dx, dz) || 1;
    if (l > 16) goal = { x: goal.x - (dz / l) * 17 * e.flankSide, z: goal.z + (dx / l) * 17 * e.flankSide };
  }

  const d = dist2d(s.pos, goal);
  if (d < 3) { s.path = []; s.stance = 'crouch'; if (goal === point) sim.orderPoint[s.team] = point; return; }
  // bounding overwatch: half the squad moves while the other half covers
  const contact = nearest < 38;
  const myTurn = !contact || Math.floor(sim.time / (3 + tr.discipline * 2)) % 2 === s.id % 2 || tr.aggression > 0.9;
  if (s.path.length && s.cover && s.pathGoal && dist2d(s.pathGoal, s.cover) < 0.5) {
    s.stance = s.suppression > 0.5 ? 'crouch' : contact ? 'crouch' : 'stand';
    s.run = contact;
    return;
  }
  if (!myTurn || s.suppression > 0.85) { s.stance = 'crouch'; if (!s.path.length) return; s.path = []; return; }
  if (s.cover && dist2d(s.pos, s.cover) < 0.8 && contact && Math.random() > 0.25 + tr.aggression * 0.2) { s.stance = 'crouch'; return; }
  const step = contact ? 7 + tr.aggression * 4 : 11;
  const bx = s.pos.x + ((goal.x - s.pos.x) / d) * Math.min(step, d) + ((s.id % 5) - 2) * 0.9;
  const bz = s.pos.z + ((goal.z - s.pos.z) / d) * Math.min(step, d);
  const c = findCover(sim, s, threats.length ? threats : [{ x: goal.x, y: 1.3, z: goal.z, d }], bx, bz, 5.5, false);
  if (c && dist2d(c, goal) < d - 2) takeCover(sim, s, c, contact);
  else { releaseCover(s); goTo(sim, s, bx, bz, contact); }
  s.stance = contact && tr.stealth > 0.85 && nearest < 24 ? 'crouch' : 'stand';
}

// ------------------------------------------------------------ rescue
export function updateRescue(sim: Sim, s: Soldier, dt: number) {
  const r = s.rescue!;
  const p = r.patient;
  if (!p.alive || p.evacuated || p.surrendered || s.downed || s.arms >= 2) {
    if (!p.alive && s.combatant) s.talk('Он... всё. Прости, брат.', 3);
    sim.abortRescue(s);
    return;
  }
  const retreating = (s.order ?? sim.order[s.team]) === 'retreat';
  s.aiming = false;
  const threats: Threat[] = [];
  for (const [, m] of sim.intel[s.team]) if (sim.time - m.t < 8) threats.push({ x: m.x, y: sim.world.height(m.x, m.z) + 1.4, z: m.z, d: dist2d(p.pos, m) });
  threats.sort((a, b) => a.d - b.d);
  const exposed = threats.some((t) => t.d < 45 && sim.world.los(t.x, t.y, t.z, p.pos.x, p.pos.y + 0.5, p.pos.z) > 0.1);

  if (r.phase === 'approach') {
    const d = dist2d(s.pos, p.pos);
    s.stance = s.suppression > 0.6 ? 'crouch' : 'stand';
    if (s.suppression > 0.75 + s.country.traits.bravery * 0.55) { s.stance = 'prone'; s.path = []; return; }
    r.t += dt;
    if (r.t > 30) { sim.abortRescue(s); return; }
    if (!r.smoked && exposed && d < 14 && s.smokes > 0 && s.throwT <= 0 && threats[0]) {
      r.smoked = true;
      const t = threats[0];
      const l = t.d || 1;
      sim.throwGrenade(s, p.pos.x + ((t.x - p.pos.x) / l) * 4, p.pos.z + ((t.z - p.pos.z) / l) * 4, 'smoke');
      s.talk('Дымлю! Иду за ним!');
      return;
    }
    if (d > 1.25) { goTo(sim, s, p.pos.x, p.pos.z, true); return; }
    s.path = [];
    if ((exposed && p.wounded) || retreating) {
      let dest: { x: number; z: number } | null = null;
      if (retreating) dest = retreatPoint(sim, s);
      else {
        const c = findCover(sim, s, threats, p.pos.x, p.pos.z, 13, false);
        if (c && dist2d(c, p.pos) > 1.3) { dest = { x: c.x, z: c.z }; releaseCover(s); s.cover = c; c.taken = s.id; }
      }
      if (dest) {
        r.phase = 'move';
        r.dest = dest;
        r.drag = s.suppression > 0.25 || threats.some((t) => t.d < 20);
        r.t = 0;
        p.carriedBy = s;
        p.ragdoll = null;
        p.path = [];
        p.aiming = false;
        p.selfAidT = 0;
        s.pathGoal = null;
        s.talk(r.drag ? 'Тащу! Прикройте!' : 'Взял на плечи, выносим!', 3);
        sim.addLog(`${s.name} выносит раненого: ${p.name}`, s.team === 0 ? 'radio' : 'info');
        return;
      }
    }
    r.phase = 'treat';
    r.t = 0;
    s.talk('Держись, смотри на меня!', 3);
  } else if (r.phase === 'move') {
    s.stance = r.drag ? 'crouch' : 'stand';
    s.run = false;
    r.t += dt;
    goTo(sim, s, r.dest!.x, r.dest!.z, false);
    if (retreating && evacCheck(sim, s)) {
      p.evacuated = true;
      p.carriedBy = null;
      s.rescue = null;
      s.saved++;
      sim.stats[s.team].saved++;
      sim.addLog(`${s.name} вынес из боя товарища: ${p.name}`, s.team === 0 ? 'good' : 'info');
      return;
    }
    if (dist2d(s.pos, r.dest!) < 0.8 || (!s.path.length && r.t > 1) || r.t > 18) {
      // lay the casualty down
      p.pos.set(s.pos.x + Math.sin(s.yaw) * (r.drag ? 0.9 : 0.7), s.pos.y, s.pos.z + Math.cos(s.yaw) * (r.drag ? 0.9 : 0.7));
      p.carriedBy = null;
      startRagdoll(p, new THREE.Vector3());
      p.ragT = 3;
      r.phase = 'treat';
      r.t = 0;
      s.path = [];
    }
  } else {
    s.stance = 'kneel';
    s.path = [];
    const d = dist2d(s.pos, p.pos);
    if (d > 2) { r.phase = 'approach'; r.t = 0; return; }
    sim.turn(s, Math.atan2(p.pos.x - s.pos.x, p.pos.z - s.pos.z), dt * 8);
    r.t += dt * (0.55 + s.country.traits.medic + (s.role === 'medic' ? 0.5 : 0));
    p.ragT = Math.max(p.ragT, 1.5);
    if (r.t > 3.6) {
      sim.applyAid(s, p, false);
      s.saved++;
      sim.stats[s.team].saved++;
      sim.addLog(`${p.name} спасён — помог ${s.name}`, s.team === 0 ? 'good' : 'info');
      s.talk('Жить будешь.', 2.5);
      p.morale = Math.max(p.morale, 40);
      s.rescue = null;
      releaseCover(s);
    }
  }
}

// ------------------------------------------------------------ squad level
export function teamThink(sim: Sim, team: 0 | 1) {
  const mine = sim.soldiers.filter((s) => s.team === team);
  const able = mine.filter((s) => s.combatant && !s.downed);
  const intel = sim.intel[team];
  for (const [id, m] of intel) {
    const e = sim.soldiers.find((q) => q.id === id);
    if (!e || !e.alive || e.evacuated || e.surrendered || sim.time - m.t > 30) intel.delete(id);
  }
  if (sim.revealUntil[team] > sim.time) {
    for (const e of sim.soldiers) if (e.team !== team && e.alive && !e.evacuated) intel.set(e.id, { x: e.pos.x, z: e.pos.z, t: sim.time });
  }

  const auto = team === 1 || sim.settings.mode === 'auto';
  // casualty assignment
  if (auto || sim.settings.autoRescue) {
    let active = able.filter((s) => s.rescue).length;
    const maxActive = Math.max(1, Math.floor(able.length / 3));
    const retreating = sim.order[team] === 'retreat';
    const casualties = mine.filter((p) => (p.needsAid || (retreating && p.alive && p.downed && !p.evacuated && !p.surrendered)) && !p.carriedBy && !able.some((s) => s.rescue?.patient === p))
            .sort((a, b) => a.timeToBleed - b.timeToBleed);
    for (const p of casualties) {
      if (active >= maxActive) break;
      // walking wounded with kits help themselves
      if (!p.downed && p.kits > 0 && p.arms < 2) continue;
      let best: Soldier | null = null, bs = 1e9;
      for (const s of able) {
        if (s === p || s.rescue || s.manual || s.forced || s.arms >= 2 || s.legs > 0 || s.morale < 25) continue;
        const d = dist2d(s.pos, p.pos);
        if (d > 30) continue;
        const score = d - (s.role === 'medic' ? 12 : 0) + s.suppression * 9 + (s.role === 'mg' ? 6 : 0) - s.country.traits.teamwork * 3;
        if (score < bs) { bs = score; best = s; }
      }
      if (best) { orderRescue(sim, best, p); active++; }
    }
  }

  if (!auto || !able.length) return;
  // AI commander
  const c = sim.countries[team];
  const enemiesKnown = [...intel.values()].filter((m) => sim.time - m.t < 8);
  const avgMorale = able.reduce((a, s) => a + s.morale, 0) / able.length;
  const foes = sim.fighting(1 - team).length;
  if (avgMorale < 30 && able.length <= 2 && foes >= able.length * 2 && sim.time > 40) {
    if (sim.order[team] !== 'retreat') { sim.order[team] = 'retreat'; sim.addLog(team === 1 ? 'Противник отступает' : 'Отделение отходит', 'radio'); }
  } else if (sim.order[team] !== 'retreat') {
    const phase = Math.floor((sim.time + team * 7) / 14) % 4;
    let o: Order = 'advance';
    if (enemiesKnown.length) {
      if (phase === 1 && c.traits.aggression < 0.66) o = 'hold';
      else if (phase === 2 && Math.random() < 0.8) o = 'flank';
      else if (phase === 3 && c.traits.aggression < 0.56) o = 'hold';
      else o = 'auto';
    } else if (team === 1 && c.traits.aggression < 0.6 && sim.time < 40) o = 'hold';
    sim.order[team] = o;
  }
  if (sim.abilityCd[team] <= 0 && sim.time > 14) {
    const ab = c.ability;
    const target = enemiesKnown.find((m) => !mine.some((s) => s.alive && dist2d(s.pos, m) < 9));
    if ((ab === 'mortar' || ab === 'barrage' || ab === 'drone_bomb') && target) sim.useAbility(team, target.x, target.z);
    else if (ab === 'drone_recon' && !enemiesKnown.length) sim.useAbility(team, 0, 0);
    else if (ab === 'medevac' && mine.filter((s) => s.alive && s.wounded && !s.evacuated).length >= 2) sim.useAbility(team, 0, 0);
    else if ((ab === 'rally' && avgMorale < 55) || ((ab === 'ambush' || ab === 'marksman') && enemiesKnown.length)) sim.useAbility(team, 0, 0);
    else if (ab === 'smoke' && enemiesKnown.length) {
      const m = enemiesKnown[0];
      const s = able[0];
      sim.useAbility(team, (s.pos.x + m.x) / 2, (s.pos.z + m.z) / 2);
    }
  }
}

export function orderRescue(sim: Sim, s: Soldier, p: Soldier) {
  if (s.rescue) sim.abortRescue(s);
  if (s.cover && s.cover.taken === s.id) s.cover.taken = -1;
  s.cover = null;
  s.manual = null;
  s.forced = null;
  s.path = [];
  s.pathGoal = null;
  s.selfAidT = 0;
  s.rescue = { patient: p, phase: 'approach', t: 0, smoked: false, drag: false, dest: null };
  s.talk(`${p.name}, держись, иду!`, 2.5);
}
