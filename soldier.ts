import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Country, Weapon } from '../data/countries';
import { camoTexture, flagTexture } from './textures';
import type { World, CoverPoint } from './world';

export const J = { HEAD: 0, NECK: 1, PELVIS: 2, LS: 3, RS: 4, LE: 5, RE: 6, LH: 7, RH: 8, LHP: 9, RHP: 10, LK: 11, RK: 12, LF: 13, RF: 14 };
export type Limb = 'legL' | 'legR' | 'armL' | 'armR' | 'torso';
export type Zone = Limb | 'head';
export type Role = 'leader' | 'rifleman' | 'mg' | 'marksman' | 'medic';
export type Stance = 'stand' | 'crouch' | 'prone' | 'kneel';
export const ROLE_NAMES: Record<Role, string> = { leader: 'Командир', rifleman: 'Стрелок', mg: 'Пулемётчик', marksman: 'Марксман', medic: 'Санитар' };

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export interface RescueTask { patient: Soldier; phase: 'approach' | 'move' | 'treat'; t: number; smoked: boolean; drag: boolean; dest: { x: number; z: number } | null }

export class Soldier {
  pos = V();
  yaw = 0;
  aimPitch = 0;
  stance: Stance = 'stand';
  joints: THREE.Vector3[] = Array.from({ length: 15 }, V);
  ragdoll: Ragdoll | null = null;
  ragT = 0;
  alive = true;
  conscious = true;
  blood = 100;
  wounds: Record<Limb, number> = { legL: 0, legR: 0, armL: 0, armR: 0, torso: 0 };
  bleed: Record<Limb, number> = { legL: 0, legR: 0, armL: 0, armR: 0, torso: 0 };
  tq: Partial<Record<Limb, boolean>> = {};
  fractured = false;
  stabilized = false;
  evacuated = false;
  surrendered = false;
  fate = '';

  weapon: Weapon;
  ammo: number;
  reserve: number;
  usingPistol = false;
  noWeapon = false;
  reloadT = 0;
  fireCd = 0;
  burstLeft = 0;
  shotKick = 0;

  suppression = 0;
  morale = 100;
  moving = 0;
  speed = 0;
  walkPhase = Math.random() * 6;
  path: { x: number; z: number }[] = [];
  pathGoal: { x: number; z: number } | null = null;
  repathT = 0;
  run = false;

  target: Soldier | null = null;
  reactT = 0;
  aiming = false;
  thinkT = Math.random() * 0.4;
  cover: CoverPoint | null = null;
  peekT = Math.random() * 2;
  peeking = false;
  rescue: RescueTask | null = null;
  carriedBy: Soldier | null = null;
  selfAidT = 0;
  grenades = 2;
  smokes = 1;
  kits = 2;
  throwT = 0;
  manual: { x: number; z: number } | null = null;
  order: string | null = null;
  /** the player explicitly ordered this wounded man to be finished off */
  marked = false;
  forced: Soldier | null = null;
  finish: Soldier | null = null;
  lastSeen = -99;
  say = '';
  sayT = 0;
  kills = 0;
  saved = 0;
  visual!: SoldierVisual;
  flinch = 0;
  age = Math.random() * 10;

  constructor(public id: number, public team: 0 | 1, public country: Country, public name: string, public role: Role) {
    this.weapon = role === 'mg' ? country.mg : role === 'marksman' ? country.marksman : country.rifle;
    this.ammo = this.weapon.mag;
    this.reserve = this.weapon.mag * (role === 'mg' ? 3 : 6);
    if (role === 'medic') { this.kits = 6; this.smokes = 2; }
    if (role === 'leader') this.smokes = 2;
  }

  get legs() { return (this.wounds.legL > 0 ? 1 : 0) + (this.wounds.legR > 0 ? 1 : 0); }
  get arms() { return (this.wounds.armL > 0 ? 1 : 0) + (this.wounds.armR > 0 ? 1 : 0); }
  get wounded() { return this.legs + this.arms + this.wounds.torso > 0; }
  get bleedRate() { return this.bleed.legL + this.bleed.legR + this.bleed.armL + this.bleed.armR + this.bleed.torso; }
  // cannot get around by himself
  get downed() { return this.alive && (!this.conscious || this.legs >= 2 || (this.wounds.torso > 0 && !this.stabilized) || this.wounds.torso >= 2 || (this.fractured && this.legs > 0)); }
  get combatant() { return this.alive && this.conscious && !this.evacuated && !this.surrendered; }
  get timeToBleed() { const r = this.bleedRate; return r > 0.05 ? this.blood / r : Infinity; }
  get needsAid() { return this.alive && !this.evacuated && !this.surrendered && (this.bleedRate > 0.3 || (this.downed && !this.stabilized)); }

  talk(s: string, t = 2.2) { this.say = s; this.sayT = t; }

  eye(out = V()) { return out.copy(this.joints[J.HEAD]); }
  chest(out = V()) { return out.addVectors(this.joints[J.NECK], this.joints[J.PELVIS]).multiplyScalar(0.5); }
}

// ---------------------------------------------------------------- Pose
const T = Array.from({ length: 15 }, V);
const _a = V(), _b = V(), _c = V(), _d = V();

function ik(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, mid: THREE.Vector3, end: THREE.Vector3) {
  _a.subVectors(target, root);
  let d = _a.length();
  _a.normalize();
  d = Math.min(Math.max(d, 0.08), l1 + l2 - 0.001);
  end.copy(root).addScaledVector(_a, d);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _b.copy(pole).addScaledVector(_a, -pole.dot(_a)).normalize();
  mid.copy(root).addScaledVector(_a, x).addScaledVector(_b, h);
}

export interface GunPose { pos: THREE.Vector3; dir: THREE.Vector3 }
const P = { pelvis: V(), neck: V(), head: V(), lf: V(), rf: V(), lh: V(), rh: V(), kneePoleL: V(), kneePoleR: V(), elbL: V(), elbR: V() };

/** Computes target joints in local space (+z forward, +x soldier's left) */
export function localPose(s: Soldier, time: number, gun: GunPose): THREE.Vector3[] {
  const m = s.moving;
  const ph = s.walkPhase;
  const run = s.run && s.speed > 2.5;
  const trem = (s.wounded ? 0.022 : 0) + s.suppression * 0.014;
  const jx = Math.sin(time * 31 + s.id) * trem, jy = Math.cos(time * 37 + s.id * 2) * trem;
  P.kneePoleL.set(0.15, 0, 1); P.kneePoleR.set(-0.15, 0, 1);
  P.elbL.set(0.7, -1, -0.1); P.elbR.set(-1, -0.7, -0.3);
  const breathe = Math.sin(time * (s.suppression > 0.3 ? 7 : 2.4) + s.id) * 0.008;
  const limpL = s.wounds.legL > 0, limpR = s.wounds.legR > 0;
  const stride = (run ? 0.46 : 0.27) * m;
  let sL = Math.sin(ph), sR = -sL;
  let liftL = Math.max(0, Math.cos(ph)) * (run ? 0.28 : 0.13) * m;
  let liftR = Math.max(0, -Math.cos(ph)) * (run ? 0.28 : 0.13) * m;
  if (limpL) { sL *= 0.45; liftL *= 0.2; }
  if (limpR) { sR *= 0.45; liftR *= 0.2; }
  const bob = Math.abs(Math.cos(ph)) * (run ? 0.06 : 0.025) * m;
  const limpDip = m * ((limpL ? Math.max(0, -Math.cos(ph)) : 0) + (limpR ? Math.max(0, Math.cos(ph)) : 0)) * 0.13;
  const stance = s.stance;
  if (stance === 'stand') {
    P.pelvis.set((limpL ? -0.04 : 0) + (limpR ? 0.04 : 0), 0.92 + bob - limpDip, 0);
    const lean = run ? 0.24 : 0.07;
    P.neck.set(P.pelvis.x * 1.8, P.pelvis.y + 0.53 + breathe - (run ? 0.04 : 0), lean);
    P.head.set(P.neck.x, P.neck.y + 0.21, lean + 0.03);
    P.lf.set(0.13, 0.06 + liftL, 0.09 * (1 - m) + sL * stride);
    P.rf.set(-0.13, 0.06 + liftR, -0.14 * (1 - m) + sR * stride);
  } else if (stance === 'crouch') {
    P.pelvis.set(0, 0.55 + bob - limpDip * 0.5, -0.1);
    P.neck.set(0, 1.0 + breathe + bob, 0.18);
    P.head.set(0, 1.18 + breathe + bob, 0.26);
    P.lf.set(0.17, 0.06 + liftL, 0.24 * (1 - m) + sL * stride);
    P.rf.set(-0.17, 0.06 + liftR, -0.3 * (1 - m) + sR * stride);
    P.kneePoleL.set(0.3, 0.3, 1); P.kneePoleR.set(-0.4, -0.2, 1);
  } else if (stance === 'kneel') {
    P.pelvis.set(0, 0.45, -0.08);
    P.neck.set(0, 0.92 + breathe, 0.2);
    P.head.set(0, 1.08, 0.33);
    P.lf.set(0.17, 0.06, 0.3); P.rf.set(-0.14, 0.08, -0.52);
    P.kneePoleL.set(0.2, 0.5, 1); P.kneePoleR.set(0, -1, 0.7);
  } else {
    const c = m;
    P.pelvis.set(Math.sin(ph) * 0.05 * c, 0.18, -0.32);
    P.neck.set(-Math.sin(ph) * 0.04 * c, 0.29 + breathe, 0.2);
    P.head.set(0, 0.43 + breathe, 0.38);
    P.lf.set(0.2 + Math.max(0, Math.sin(ph)) * 0.18 * c, 0.09, -1.14 + Math.max(0, Math.sin(ph)) * 0.45 * c * (limpL ? 0.15 : 1));
    P.rf.set(-0.2 - Math.max(0, -Math.sin(ph)) * 0.18 * c, 0.09, -1.14 + Math.max(0, -Math.sin(ph)) * 0.45 * c * (limpR ? 0.15 : 1));
    P.kneePoleL.set(1, -0.3, 0.2); P.kneePoleR.set(-1, -0.3, 0.2);
    P.elbL.set(1, -0.8, 0.1); P.elbR.set(-1, -0.8, 0.1);
  }

  // ------- hands & weapon
  const n = P.neck;
  const prone = stance === 'prone';
  const oneHand = s.usingPistol && s.arms > 0;
  const pitch = s.aimPitch;
  const kick = s.shotKick;
  if (s.rescue?.phase === 'move') {
    P.lh.set(0.16, s.rescue.drag ? 0.45 : 1.3, 0.42); P.rh.set(-0.16, s.rescue.drag ? 0.45 : 1.15, 0.42);
    gun.pos.set(0.05, n.y - 0.15, n.z - 0.3); gun.dir.set(0.55, -0.8, -0.1).normalize();
  } else if (stance === 'kneel') {
    const w = Math.sin(time * 7 + s.id);
    P.lh.set(0.1 + w * 0.05, 0.3 + Math.abs(w) * 0.07, 0.62); P.rh.set(-0.1 - w * 0.05, 0.34 - Math.abs(w) * 0.06, 0.58);
    gun.pos.set(-0.25, n.y - 0.3, n.z - 0.25); gun.dir.set(0.3, -0.9, 0).normalize();
  } else if (s.throwT > 0) {
    const k = 1 - s.throwT / 0.8;
    P.rh.set(-0.3, n.y + 0.25 - Math.max(0, k - 0.6) * 1.2, n.z - 0.4 + Math.max(0, k - 0.5) * 2);
    P.lh.set(0.2, n.y - 0.1, n.z + 0.45);
    gun.pos.set(0.15, n.y - 0.35, n.z + 0.2); gun.dir.set(0.5, -0.7, 0.4).normalize();
  } else if (s.noWeapon) {
    P.lh.set(0.12, n.y - 0.25 + jy, n.z + 0.18); P.rh.set(-0.05, n.y - 0.28 + jy, n.z + 0.2);
    gun.pos.set(0, -5, 0); gun.dir.set(0, 0, 1);
  } else if (s.selfAidT > 0) {
    const leg = s.bleed.legL + s.bleed.legR > 0.1;
    P.lh.set(0.14 + jx * 2, leg ? P.pelvis.y - 0.08 : n.y - 0.2, 0.22);
    P.rh.set(-0.02 + jy * 2, leg ? P.pelvis.y - 0.02 + Math.sin(time * 9) * 0.05 : n.y - 0.18 + Math.sin(time * 9) * 0.05, 0.24);
    gun.pos.set(-0.3, prone ? 0.08 : 0.15, 0.1); gun.dir.set(0.2, 0, 1).normalize();
  } else if (s.reloadT > 0) {
    gun.pos.set(-0.1 + jx, n.y - 0.24 + jy, n.z + 0.26); gun.dir.set(0.32, 0.35, 1).normalize();
    P.rh.copy(gun.pos);
    const k = Math.sin((s.reloadT / s.weapon.reload) * Math.PI * 3);
    P.lh.set(0.02 + jx * 3 + Math.max(0, k) * 0.14, n.y - 0.33 + jy * 3 - Math.max(0, k) * 0.15, n.z + 0.34 - Math.max(0, k) * 0.18);
  } else if (s.usingPistol) {
    const side = s.wounds.armR > 0 ? 0.1 : -0.1;
    gun.pos.set(side + jx, n.y - 0.06 + jy + (s.aiming ? 0 : -0.35), n.z + (s.aiming ? 0.5 - kick * 0.06 : 0.25));
    gun.dir.set(0, s.aiming ? Math.sin(pitch) : -0.7, 1).normalize();
    if (side < 0) { P.rh.copy(gun.pos); P.lh.set(0.05, gun.pos.y, gun.pos.z - 0.02); }
    else { P.lh.copy(gun.pos); P.rh.set(-0.05, gun.pos.y, gun.pos.z - 0.02); }
  } else if (s.aiming || prone) {
    gun.pos.set(-0.11 + jx, n.y - (prone ? 0.08 : 0.11) + jy + kick * 0.02, n.z + 0.24 - kick * 0.07);
    gun.dir.set(0, Math.sin(pitch) + kick * 0.05, Math.cos(pitch)).normalize();
    P.rh.copy(gun.pos).addScaledVector(gun.dir, -0.02); P.rh.y -= 0.04;
    P.lh.copy(gun.pos).addScaledVector(gun.dir, Math.min(0.34, s.weapon.len * 0.36)); P.lh.y -= 0.04;
  } else {
    const sw = Math.sin(ph) * 0.05 * m;
    gun.pos.set(-0.13 + sw * 0.5, n.y - 0.37 + bob * 0.4 + jy, n.z + 0.19 + sw);
    gun.dir.set(run ? 0.85 : 0.55, run ? 0.3 : -0.38, run ? 0.45 : 0.75).normalize();
    P.rh.copy(gun.pos);
    P.lh.copy(gun.pos).addScaledVector(gun.dir, Math.min(0.32, s.weapon.len * 0.34));
  }
  // wounded arm hangs limp, other hand may clutch it
  if (s.arms > 0 && !prone && s.stance !== 'kneel') {
    if (s.wounds.armL > 0 && !(s.usingPistol && s.wounds.armR > 0)) P.lh.set(0.26, P.pelvis.y + 0.02, P.pelvis.z + 0.08);
    if (s.wounds.armR > 0) P.rh.set(-0.26, P.pelvis.y + 0.02, P.pelvis.z + 0.08);
    if (s.arms === 2) { gun.pos.set(0, -5, 0); }
  } else if (s.legs > 0 && !s.aiming && !s.reloadT && m < 0.3 && stance === 'crouch' && oneHand === false && s.selfAidT <= 0) {
    P.lh.set(0.16, P.pelvis.y - 0.05, 0.18);
  }
  if (s.flinch > 0) { P.head.y -= s.flinch * 0.12; P.neck.z += s.flinch * 0.08; }
  if (s.surrendered) {
    P.lh.set(0.3, n.y + 0.36, n.z); P.rh.set(-0.3, n.y + 0.36, n.z);
    P.elbL.set(1, -0.4, 0); P.elbR.set(-1, -0.4, 0);
    gun.pos.set(0, -20, 0);
  }

  T[J.PELVIS].copy(P.pelvis); T[J.NECK].copy(P.neck); T[J.HEAD].copy(P.head);
  T[J.LS].set(P.neck.x + 0.21, P.neck.y - 0.07, P.neck.z - 0.02);
  T[J.RS].set(P.neck.x - 0.21, P.neck.y - 0.07, P.neck.z - 0.02);
  T[J.LHP].set(P.pelvis.x + 0.11, P.pelvis.y - 0.03, P.pelvis.z);
  T[J.RHP].set(P.pelvis.x - 0.11, P.pelvis.y - 0.03, P.pelvis.z);
  ik(T[J.LS], P.lh, 0.3, 0.29, P.elbL, T[J.LE], T[J.LH]);
  ik(T[J.RS], P.rh, 0.3, 0.29, P.elbR, T[J.RE], T[J.RH]);
  ik(T[J.LHP], P.lf, 0.45, 0.45, P.kneePoleL, T[J.LK], T[J.LF]);
  ik(T[J.RHP], P.rf, 0.45, 0.45, P.kneePoleR, T[J.RK], T[J.RF]);
  return T;
}

/** Pose of a casualty on the carrier's shoulders (fireman) or being dragged, in carrier space */
export function carriedPose(drag: boolean, time: number, phase: number): THREE.Vector3[] {
  const sw = Math.sin(phase) * 0.04;
  const set = (i: number, x: number, y: number, z: number) => T[i].set(x, y, z);
  if (drag) {
    set(J.HEAD, 0, 0.55, 0.46); set(J.NECK, 0, 0.42, 0.62); set(J.PELVIS, sw, 0.17, 1.12);
    set(J.LS, 0.21, 0.4, 0.68); set(J.RS, -0.21, 0.4, 0.68);
    set(J.LE, 0.34, 0.18, 0.86); set(J.RE, -0.34, 0.18, 0.86); set(J.LH, 0.36, 0.06, 1.14); set(J.RH, -0.36, 0.06, 1.14);
    set(J.LHP, 0.11 + sw, 0.14, 1.14); set(J.RHP, -0.11 + sw, 0.14, 1.14);
    set(J.LK, 0.16 + sw, 0.18, 1.58); set(J.RK, -0.14 - sw, 0.22, 1.55); set(J.LF, 0.2 - sw, 0.07, 2.0); set(J.RF, -0.16 + sw, 0.07, 1.98);
  } else {
    const b = Math.abs(Math.cos(phase)) * 0.04;
    set(J.PELVIS, -0.18, 1.62 + b, 0); set(J.NECK, 0.33, 1.57 + b, 0); set(J.HEAD, 0.53, 1.44 + b, 0.05);
    set(J.LS, 0.29, 1.55 + b, 0.17); set(J.RS, 0.29, 1.55 + b, -0.17);
    set(J.LE, 0.43, 1.25 + b, 0.2 + sw); set(J.RE, 0.45, 1.3 + b, -0.2 - sw); set(J.LH, 0.42, 0.97, 0.24 + sw * 2); set(J.RH, 0.44, 1.02, -0.2 - sw * 2);
    set(J.LHP, -0.2, 1.6 + b, 0.11); set(J.RHP, -0.2, 1.6 + b, -0.08);
    set(J.LK, -0.38, 1.36 + b, 0.36); set(J.RK, -0.46, 1.32 + b, 0.12); set(J.LF, -0.3, 0.95 + sw, 0.46); set(J.RF, -0.42, 0.9 - sw, 0.28);
  }
  void time;
  return T;
}

export function toWorld(local: THREE.Vector3, pos: THREE.Vector3, yaw: number, out: THREE.Vector3) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return out.set(pos.x + local.x * c + local.z * s, pos.y + local.y, pos.z - local.x * s + local.z * c);
}

// ---------------------------------------------------------------- Ragdoll
const BONES: [number, number][] = [
  [0, 1], [1, 2], [1, 3], [1, 4], [3, 4], [3, 2], [4, 2], [3, 5], [5, 7], [4, 6], [6, 8], [2, 9], [2, 10], [9, 10],
  [9, 11], [11, 13], [10, 12], [12, 14], [9, 1], [10, 1], [0, 3], [0, 4],
];
const MINS: [number, number, number][] = [[0, 2, 0.62], [13, 2, 0.36], [14, 2, 0.36], [11, 1, 0.42], [12, 1, 0.42], [13, 14, 0.16], [11, 12, 0.18], [7, 1, 0.14], [8, 1, 0.14]];
const BONE_LEN: number[] = [0.215, 0.53, 0.225, 0.225, 0.42, 0.51, 0.51, 0.3, 0.29, 0.3, 0.29, 0.115, 0.115, 0.22, 0.45, 0.45, 0.45, 0.45, 0.57, 0.57, 0.33, 0.33];
const RADII = [0.13, 0.15, 0.15, 0.09, 0.09, 0.06, 0.06, 0.05, 0.05, 0.1, 0.1, 0.08, 0.08, 0.06, 0.06];

export class Ragdoll {
  prev: THREE.Vector3[];
  still = 0;
  asleep = false;
  maxImpact = 0;
  time = 0;
  constructor(public p: THREE.Vector3[], vel: THREE.Vector3) {
    this.prev = p.map((q) => q.clone().addScaledVector(vel, -1 / 60));
  }

  wake() { this.asleep = false; this.still = 0; }

  impulse(joint: number, v: THREE.Vector3, spread = 0.3) {
    this.wake();
    for (let i = 0; i < 15; i++) {
      const d = this.p[i].distanceTo(this.p[joint]);
      const k = Math.max(0, 1 - d / 1.3) * (1 - spread) + spread;
      this.prev[i].addScaledVector(v, -k / 60);
    }
  }

  step(dt: number, world: World) {
    this.time += dt;
    if (this.asleep) return;
    const h = 1 / 60;
    let moved = 0;
    for (let i = 0; i < 15; i++) {
      const p = this.p[i], q = this.prev[i];
      const vx = (p.x - q.x) * 0.992, vy = (p.y - q.y) * 0.992, vz = (p.z - q.z) * 0.992;
      q.copy(p);
      p.x += vx; p.y += vy - 9.8 * h * h; p.z += vz;
      moved += Math.abs(vx) + Math.abs(vz) + Math.abs(vy);
    }
    for (let it = 0; it < 5; it++) {
      for (let k = 0; k < BONES.length; k++) {
        const a = this.p[BONES[k][0]], b = this.p[BONES[k][1]];
        _c.subVectors(b, a);
        const d = _c.length() || 0.001;
        _c.multiplyScalar(((d - BONE_LEN[k]) / d) * 0.5);
        a.add(_c); b.sub(_c);
      }
      for (const [i, j, min] of MINS) {
        const a = this.p[i], b = this.p[j];
        _c.subVectors(b, a);
        const d = _c.length() || 0.001;
        if (d < min) { _c.multiplyScalar(((d - min) / d) * 0.5); a.add(_c); b.sub(_c); }
      }
      if (it % 2 === 0) this.collide(world, h);
    }
    if (moved < 0.035) this.still += dt; else this.still = 0;
    if (this.still > 1.2 && this.time > 2) this.asleep = true;
  }

  private collide(world: World, h: number) {
    for (let i = 0; i < 15; i++) {
      const p = this.p[i], q = this.prev[i], r = RADII[i];
      const g = world.height(p.x, p.z) + r;
      if (p.y < g) {
        const vy = (q.y - p.y) / h;
        if (vy > this.maxImpact) this.maxImpact = vy;
        // don't teleport up a ledge
        if (g - p.y > 0.8) { p.x = q.x; p.z = q.z; }
        else {
          p.y = g;
          q.x += (p.x - q.x) * 0.45; q.z += (p.z - q.z) * 0.45; q.y = p.y;
        }
      }
      for (const b of world.boxes) {
        if (!b.alive || b.mat === 'foliage' || b.mat === 'wire') continue;
        if (p.x <= b.x0 - r || p.x >= b.x1 + r || p.z <= b.z0 - r || p.z >= b.z1 + r || p.y <= b.y0 - r || p.y >= b.y1 + r) continue;
        const dx0 = p.x - (b.x0 - r), dx1 = b.x1 + r - p.x, dz0 = p.z - (b.z0 - r), dz1 = b.z1 + r - p.z, dy1 = b.y1 + r - p.y;
        const m = Math.min(dx0, dx1, dz0, dz1, dy1);
        if (m === dy1) { p.y = b.y1 + r; q.x += (p.x - q.x) * 0.4; q.z += (p.z - q.z) * 0.4; q.y = p.y; }
        else if (m === dx0) { p.x = b.x0 - r; q.x = p.x; }
        else if (m === dx1) { p.x = b.x1 + r; q.x = p.x; }
        else if (m === dz0) { p.z = b.z0 - r; q.z = p.z; }
        else { p.z = b.z1 + r; q.z = p.z; }
      }
    }
  }
}

export function startRagdoll(s: Soldier, vel: THREE.Vector3) {
  if (s.ragdoll) { s.ragdoll.wake(); return s.ragdoll; }
  s.ragdoll = new Ragdoll(s.joints.map((j) => j.clone()), vel);
  return s.ragdoll;
}

// segment-capsule closest distance; returns param along segment A
export function segSeg(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3): [number, number] {
  _a.subVectors(q1, p1); _b.subVectors(q2, p2); _c.subVectors(p1, p2);
  const a = _a.dot(_a), e = _b.dot(_b), f = _b.dot(_c);
  let s = 0, t = 0;
  const c = _a.dot(_c);
  if (e <= 1e-6) s = Math.max(0, Math.min(1, -c / (a || 1)));
  else {
    const b = _a.dot(_b), den = a * e - b * b;
    s = den > 1e-9 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0;
    t = (b * s + f) / e;
    if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / (a || 1))); }
    else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / (a || 1))); }
  }
  _d.copy(p1).addScaledVector(_a, s);
  _c.copy(p2).addScaledVector(_b, t);
  return [s, _d.distanceTo(_c)];
}

export const HITBOXES: [number, number, number, Zone][] = [
  [0, 0, 0.118, 'head'], [2, 1, 0.2, 'torso'],
  [3, 5, 0.07, 'armL'], [5, 7, 0.06, 'armL'], [4, 6, 0.07, 'armR'], [6, 8, 0.06, 'armR'],
  [9, 11, 0.1, 'legL'], [11, 13, 0.08, 'legL'], [10, 12, 0.1, 'legR'], [12, 14, 0.08, 'legR'],
];

// ---------------------------------------------------------------- Visual
function colored(g: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const n = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const a = new Float32Array(n.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  n.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return n;
}
const bx = (w: number, h: number, d: number, c: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return colored(g, c);
};
const cy = (r: number, l: number, c: THREE.ColorRepresentation, x: number, y: number, z: number, along: 'y' | 'z' | 'x' = 'z') => {
  const g = new THREE.CylinderGeometry(r, r, l, 7);
  if (along === 'z') g.rotateX(Math.PI / 2);
  if (along === 'x') g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return colored(g, c);
};
const sph = (r: number, c: THREE.ColorRepresentation, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, phiLen = Math.PI) => {
  const g = new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, phiLen);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return colored(g, c);
};
const merge = (l: THREE.BufferGeometry[]) => mergeGeometries(l, false)!;

const gearMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 });
const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 });
const bloodMat = new THREE.MeshStandardMaterial({ color: 0x5c0705, roughness: 0.35 });
const tqMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.7, emissive: 0x551500 });
const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<string, THREE.Material>();
function cached(key: string, f: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) { g = f(); geoCache.set(key, g); }
  return g;
}

function limbGeo(len: number, r0: number, r1: number) {
  const c = new THREE.CylinderGeometry(r1, r0, len, 8, 1, true);
  c.translate(0, len / 2, 0);
  const a = new THREE.SphereGeometry(r0, 8, 6);
  const b = new THREE.SphereGeometry(r1, 8, 6);
  b.translate(0, len, 0);
  return mergeGeometries([c, a, b], false)!;
}

export function weaponGeo(w: Weapon) {
  return cached('wpn_' + w.name, () => {
    const metal = 0x1b1c1c, furn = /AKM|РПК|ПКМ|Тип|СВД|Dragunov|K54|G3|РПД|Нахджир|SGL/.test(w.name) ? 0x56331b : /SCAR|M110|M17|MG5|G28|AW|C14|M24/.test(w.name) ? 0x6b5c40 : 0x232523;
    const L = w.len;
    if (w.cls === 'pistol') return merge([bx(0.04, 0.05, 0.2, metal, 0, 0.03, 0.06), bx(0.035, 0.11, 0.05, furn, 0, -0.04, 0, 0.25)]);
    const list = [
      bx(0.055, 0.085, L * 0.38, metal, 0, 0.03, L * 0.08),
      cy(0.016, L * 0.45, metal, 0, 0.045, L * 0.48),
      bx(0.062, 0.062, L * 0.22, furn, 0, 0.032, L * 0.33),
      bx(0.045, 0.1, L * 0.24, furn, 0, 0.0, -L * 0.21),
      bx(0.035, 0.11, 0.045, furn, 0, -0.055, 0, 0.3),
      cy(0.022, 0.06, metal, 0, 0.045, L * 0.71),
    ];
    if (w.cls === 'mg') {
      list.push(bx(0.11, 0.14, 0.16, 0x3f4430, 0.03, -0.09, L * 0.13), cy(0.012, 0.22, metal, 0.06, -0.06, L * 0.55, 'y'), cy(0.012, 0.22, metal, -0.06, -0.06, L * 0.55, 'y'), bx(0.02, 0.03, 0.2, metal, 0, 0.11, L * 0.1));
    } else {
      list.push(bx(0.036, 0.17, 0.07, /AK|STV|RK|Тип 88|РПК/.test(w.name) ? (/AKM/.test(w.name) ? 0x4a2a18 : 0x202022) : 0x26261f, 0, -0.08, L * 0.15, /AK|STV|RK|88|K-12/.test(w.name) ? -0.35 : -0.12));
      if (w.cls === 'sniper') list.push(cy(0.032, 0.3, 0x101010, 0, 0.125, L * 0.07), cy(0.042, 0.07, 0x101010, 0, 0.125, L * 0.23));
      else list.push(bx(0.045, 0.055, 0.09, 0x111111, 0, 0.105, L * 0.08));
    }
    return merge(list);
  });
}

export class SoldierVisual {
  root = new THREE.Group();
  torso = new THREE.Group();
  head = new THREE.Group();
  limbs: THREE.Mesh[] = [];
  ends: THREE.Mesh[] = [];
  gun: THREE.Mesh;
  private gunName = '';
  private marks: THREE.Object3D[] = [];
  private hasWound: Partial<Record<Limb, boolean>> = {};
  private hasTq: Partial<Record<Limb, boolean>> = {};
  private stainTorso: THREE.Mesh | null = null;

  constructor(public s: Soldier) {
    const c = s.country;
    const k = c.id;
    let camo = matCache.get('camo' + k);
    if (!camo) { camo = new THREE.MeshStandardMaterial({ map: camoTexture(c), roughness: 0.95 }); matCache.set('camo' + k, camo); }
    const skin = c.skin[s.id % c.skin.length];
    const has = (e: Country['extras'][number]) => c.extras.includes(e);
    const variant = `${k}_${s.role}_${s.id % 4}`;

    const body = new THREE.Mesh(cached('torso', () => {
      const g = new THREE.CapsuleGeometry(0.17, 0.36, 4, 10);
      g.scale(1.12, 1, 0.78);
      const p = new THREE.BoxGeometry(0.33, 0.17, 0.22);
      p.translate(0, -0.27, 0);
      return mergeGeometries([g, p.toNonIndexed() as THREE.BufferGeometry].map((q) => (q.index ? q.toNonIndexed() : q)), false)!;
    }), camo);
    body.castShadow = true;
    const gear = new THREE.Mesh(cached('gear' + variant, () => {
      const v = c.vest, dark = '#24241c';
      const list = [
        bx(0.36, 0.34, 0.07, v, 0, 0.02, 0.135), bx(0.37, 0.38, 0.07, v, 0, 0.04, -0.135),
        bx(0.07, 0.1, 0.27, v, 0.11, 0.25, 0), bx(0.07, 0.1, 0.27, v, -0.11, 0.25, 0),
        bx(0.39, 0.09, 0.27, v, 0, -0.14, 0), bx(0.37, 0.05, 0.25, dark, 0, -0.21, 0),
      ];
      if (c.armor < 0.2) { list.length = 0; list.push(bx(0.37, 0.05, 0.25, dark, 0, -0.21, 0), bx(0.05, 0.55, 0.29, v, 0.08, 0.02, 0), bx(0.05, 0.55, 0.29, v, -0.08, 0.02, 0)); }
      for (let i = -1; i <= 1; i++) list.push(bx(0.09, 0.15, 0.07, v, i * 0.105, -0.07, 0.19), bx(0.075, 0.03, 0.075, dark, i * 0.105, 0.015, 0.192));
      list.push(bx(0.08, 0.12, 0.08, dark, 0.2, -0.22, 0.03), bx(0.09, 0.1, 0.09, v, -0.19, -0.23, -0.06));
      if (has('backpack') && s.role !== 'marksman') list.push(bx(0.3, 0.4, 0.16, c.vest, 0, 0.02, -0.25), bx(0.24, 0.12, 0.05, dark, 0, -0.06, -0.34));
      if (has('radio') && s.role === 'leader') list.push(bx(0.08, 0.16, 0.07, '#151515', -0.17, 0.1, -0.2), cy(0.006, 0.5, '#111111', -0.17, 0.42, -0.2, 'y'));
      if (s.role === 'medic') list.push(bx(0.12, 0.12, 0.02, '#d8d2c4', 0, 0.02, -0.34), bx(0.09, 0.03, 0.022, '#8e1612', 0, 0.02, -0.345), bx(0.03, 0.09, 0.022, '#8e1612', 0, 0.02, -0.345), bx(0.13, 0.15, 0.11, c.vest, -0.22, -0.2, 0.06));
      if (has('tape_blue')) list.push(bx(0.375, 0.045, 0.285, '#1f64c8', 0, 0.14, 0));
      if (has('tape_white')) list.push(bx(0.375, 0.035, 0.285, '#d9d9d2', 0, 0.14, 0));
      if (has('scarf') || has('shemagh')) list.push(sph(0.12, has('shemagh') ? '#8b7550' : '#4a4a30', 0, 0.29, 0.02, 1.1, 0.55, 1.1, Math.PI));
      return merge(list);
    }), gearMat);
    gear.castShadow = true;
    this.torso.add(body, gear);

    const headGear = new THREE.Mesh(cached('head' + variant, () => {
      const hc = c.helmetColor;
      const list = [sph(0.105, skin, 0, 0, 0, 0.95, 1.1, 1), cy(0.052, 0.09, skin, 0, -0.1, -0.005, 'y'),
        bx(0.022, 0.012, 0.012, '#1a1410', 0.035, 0.012, 0.1), bx(0.022, 0.012, 0.012, '#1a1410', -0.035, 0.012, 0.1), bx(0.022, 0.035, 0.03, skin, 0, -0.015, 0.105)];
      if (has('balaclava')) list.push(sph(0.11, '#2a2d24', 0, -0.015, -0.005, 0.99, 1.1, 1, Math.PI * 0.42), sph(0.108, '#2a2d24', 0, -0.05, 0.004, 1, 0.65, 1.02));
      if (has('shemagh')) list.push(sph(0.112, '#8b7550', 0, -0.055, 0.004, 1, 0.62, 1.04));
      switch (c.helmet) {
        case 'fast': list.push(sph(0.135, hc, 0, 0.018, -0.008, 1, 0.98, 1.1, Math.PI * 0.5), bx(0.03, 0.05, 0.16, '#222222', 0.128, -0.005, -0.01), bx(0.03, 0.05, 0.16, '#222222', -0.128, -0.005, -0.01), bx(0.075, 0.09, 0.07, '#2b2b22', 0.12, -0.035, 0)); break;
        case 'ach': list.push(sph(0.14, hc, 0, 0.012, -0.008, 1.02, 0.98, 1.1, Math.PI * 0.54)); break;
        case 'ratnik': list.push(sph(0.146, hc, 0, 0.01, -0.01, 1.02, 1, 1.08, Math.PI * 0.55), bx(0.06, 0.03, 0.03, '#222222', 0, 0.09, 0.14)); break;
        case 'pasgt': list.push(sph(0.14, hc, 0, 0.018, -0.008, 1.05, 0.95, 1.12, Math.PI * 0.55), cy(0.15, 0.025, hc, 0, 0.005, -0.01, 'y')); break;
        case 'mk7': list.push(sph(0.148, hc, 0, 0.012, -0.01, 1.06, 0.9, 1.14, Math.PI * 0.54), sph(0.11, '#5a5a3a', 0, 0.06, -0.03, 1.3, 0.7, 1.2)); break;
        case 'tall': list.push(sph(0.138, hc, 0, 0.014, -0.008, 1, 1.12, 1.08, Math.PI * 0.53)); break;
        case 'spectra': list.push(sph(0.142, hc, 0, 0.012, -0.012, 1.03, 1.02, 1.1, Math.PI * 0.56)); break;
        case 'mich': list.push(sph(0.14, hc, 0, 0.016, -0.008, 1.02, 1, 1.1, Math.PI * 0.52), sph(0.09, '#6b6648', 0.02, 0.1, -0.02, 1.2, 0.5, 1.2)); break;
        case 'type88': list.push(sph(0.147, hc, 0, 0.012, -0.006, 1.04, 1.02, 1.1, Math.PI * 0.53), cy(0.156, 0.015, hc, 0, -0.005, -0.006, 'y')); break;
        case 'boonie': list.push(cy(0.175, 0.018, hc, 0, 0.055, 0, 'y'), sph(0.11, hc, 0, 0.055, 0, 1.05, 0.75, 1.05, Math.PI * 0.55)); break;
      }
      if (has('goggles')) list.push(bx(0.19, 0.045, 0.03, '#15181a', 0, 0.085, 0.125));
      if (has('nvg') && s.id % 2 === 0) list.push(bx(0.07, 0.05, 0.07, '#1a1a18', 0, 0.12, 0.15), cy(0.022, 0.07, '#111111', 0.03, 0.115, 0.19), cy(0.022, 0.07, '#111111', -0.03, 0.115, 0.19));
      if (has('tape_blue')) list.push(cy(0.146, 0.022, '#1f64c8', 0, 0.045, -0.01, 'y'));
      if (has('tape_white')) list.push(cy(0.15, 0.018, '#d9d9d2', 0, 0.045, -0.01, 'y'));
      return merge(list);
    }), gearMat);
    headGear.castShadow = true;
    this.head.add(headGear);

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = shadow;
      this.root.add(m);
      return m;
    };
    const uArm = cached('uarm', () => limbGeo(0.3, 0.07, 0.057));
    const fArm = cached('farm', () => limbGeo(0.29, 0.055, 0.04));
    const thigh = cached('thigh', () => limbGeo(0.45, 0.103, 0.075));
    const shin = cached('shin', () => limbGeo(0.45, 0.073, 0.056));
    this.limbs = [add(uArm, camo), add(fArm, camo, false), add(uArm, camo), add(fArm, camo, false), add(thigh, camo), add(shin, camo), add(thigh, camo), add(shin, camo)];
    const glove = cached('glove' + k, () => sph(0.047, c.armor < 0.2 ? skin : '#2b2a22', 0, 0, 0, 1, 0.9, 1.1));
    const boot = cached('boot' + k, () => merge([bx(0.12, 0.11, 0.24, c.camo === 'desert' || c.camo === 'multicam' ? '#6d5638' : '#1e1a15', 0, -0.005, 0.05), bx(0.128, 0.035, 0.255, '#111010', 0, -0.055, 0.05)]));
    const pad = cached('pad' + k, () => sph(0.082, has('kneepads') ? '#34332a' : c.colors[1], 0, 0, 0, 1, 0.9, 1));
    this.ends = [add(glove, gearMat, false), add(glove, gearMat, false), add(boot, gearMat, false), add(boot, gearMat, false), add(pad, gearMat, false), add(pad, gearMat, false)];
    // national patches on both shoulders
    let fm = matCache.get('flag' + k);
    if (!fm) { fm = new THREE.MeshStandardMaterial({ map: flagTexture(c), roughness: 0.9, side: THREE.DoubleSide }); matCache.set('flag' + k, fm); }
    for (const [idx, side] of [[0, 1], [2, -1]] as const) {
      const patch = new THREE.Mesh(cached('patch', () => new THREE.PlaneGeometry(0.095, 0.064)), fm);
      patch.position.set(side * 0.078, 0.09, 0);
      patch.rotation.y = side * Math.PI / 2;
      this.limbs[idx].add(patch);
    }
    this.gun = new THREE.Mesh(weaponGeo(s.weapon), gunMat);
    this.gunName = s.weapon.name;
    this.gun.castShadow = true;
    this.root.add(this.torso, this.head, this.gun);
  }

  private addMark(limb: Limb, tq: boolean) {
    const map: Record<Limb, number> = { armL: 0, armR: 2, legL: 4, legR: 6, torso: -1 };
    if (limb === 'torso') {
      if (!this.stainTorso) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), bloodMat);
        m.scale.set(1, 1.3, 0.35); m.position.set(0.05, -0.02, 0.175);
        const m2 = m.clone(); m2.position.z = -0.175;
        this.torso.add(m, m2);
        this.stainTorso = m;
        this.marks.push(m, m2);
      }
      return;
    }
    const parent = this.limbs[map[limb]];
    if (tq) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(limb.startsWith('leg') ? 0.103 : 0.07, 0.018, 5, 12), tqMat);
      t.rotation.x = Math.PI / 2; t.position.y = 0.07;
      parent.add(t);
      this.marks.push(t);
    } else {
      const m = new THREE.Mesh(new THREE.SphereGeometry(limb.startsWith('leg') ? 0.095 : 0.068, 8, 6), bloodMat);
      m.scale.set(1.05, 1.7, 1.05); m.position.y = limb.startsWith('leg') ? 0.26 : 0.17;
      parent.add(m);
      this.marks.push(m);
    }
  }

  private setLimb(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    m.position.copy(a);
    _d.subVectors(b, a).normalize();
    m.quaternion.setFromUnitVectors(UP, _d);
  }

  update(gunPos: THREE.Vector3, gunDir: THREE.Vector3, headYaw: number, droppedGun: boolean) {
    const s = this.s, j = s.joints;
    const up = _a.subVectors(j[J.NECK], j[J.PELVIS]).normalize();
    const left = _b.subVectors(j[J.LS], j[J.RS]).normalize();
    const fwd = _c.crossVectors(left, up).normalize();
    left.crossVectors(up, fwd);
    _m.makeBasis(left, up, fwd);
    this.torso.quaternion.setFromRotationMatrix(_m);
    this.torso.position.addVectors(j[J.NECK], j[J.PELVIS]).multiplyScalar(0.5);
    this.head.position.copy(j[J.HEAD]);
    this.head.quaternion.copy(this.torso.quaternion);
    // head stays upright when posed
    if (!s.ragdoll && !s.carriedBy) this.head.quaternion.setFromAxisAngle(UP, s.yaw + headYaw);
    const pairs = [[3, 5], [5, 7], [4, 6], [6, 8], [9, 11], [11, 13], [10, 12], [12, 14]];
    for (let i = 0; i < 8; i++) this.setLimb(this.limbs[i], j[pairs[i][0]], j[pairs[i][1]]);
    this.ends[0].position.copy(j[J.LH]); this.ends[1].position.copy(j[J.RH]);
    this.ends[2].position.copy(j[J.LF]); this.ends[3].position.copy(j[J.RF]);
    this.ends[4].position.copy(j[J.LK]); this.ends[5].position.copy(j[J.RK]);
    this.ends[2].rotation.set(0, s.yaw, 0); this.ends[3].rotation.set(0, s.yaw, 0);
    if (!droppedGun) {
      const w = s.usingPistol ? s.country.pistol : s.weapon;
      if (w.name !== this.gunName) { this.gun.geometry = weaponGeo(w); this.gunName = w.name; }
      this.gun.visible = gunPos.y > s.pos.y - 2;
      this.gun.position.copy(gunPos);
      _d.copy(gunPos).add(gunDir);
      this.gun.lookAt(_d);
    }
    for (const limb of ['legL', 'legR', 'armL', 'armR', 'torso'] as Limb[]) {
      if (s.wounds[limb] > 0 && !this.hasWound[limb]) { this.hasWound[limb] = true; this.addMark(limb, false); }
      if (s.tq[limb] && !this.hasTq[limb]) { this.hasTq[limb] = true; this.addMark(limb, true); }
    }
  }
}
const _m = new THREE.Matrix4();
