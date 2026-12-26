import * as THREE from 'three';
import { canvas, blob, rng } from './textures';
import type { World } from './world';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; g: number; b: number; a: number; size: number; grow: number; life: number; max: number; grav: number; drag: number }

class Particles {
  list: P[] = [];
  points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private pos: Float32Array; private col: Float32Array; private siz: Float32Array;
  mat: THREE.ShaderMaterial;
  constructor(private cap: number, additive: boolean, soft: THREE.Texture) {
    this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 4); this.siz = new Float32Array(cap);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 }, uMap: { value: soft }, uLight: { value: 1 } },
      vertexShader: `attribute float aSize; attribute vec4 aColor; varying vec4 vC; uniform float uScale;
        void main(){ vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(512.0,aSize*uScale/-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uLight; varying vec4 vC;
        void main(){ float a=texture2D(uMap,gl_PointCoord).a*vC.a; if(a<0.01) discard; gl_FragColor=vec4(vC.rgb*uLight,a); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
  }
  add(p: P) {
    if (this.list.length >= this.cap) this.list.shift();
    this.list.push(p);
  }
  update(dt: number) {
    let n = 0;
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt;
      L[n] = p;
      const k = p.life / p.max;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.col[n * 4] = p.r; this.col[n * 4 + 1] = p.g; this.col[n * 4 + 2] = p.b;
      this.col[n * 4 + 3] = p.a * Math.min(1, k * 2) * Math.min(1, (1 - k) * 8 + 0.3);
      this.siz[n] = p.size;
      n++;
    }
    L.length = n;
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
}

interface Bit { p: THREE.Vector3; v: THREE.Vector3; e: THREE.Euler; w: THREE.Vector3; s: THREE.Vector3; rest: boolean }

class Bits {
  mesh: THREE.InstancedMesh;
  list: Bit[] = [];
  private next = 0;
  private o = new THREE.Object3D();
  constructor(private cap: number, geo: THREE.BufferGeometry, mat: THREE.Material) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  }
  add(p: THREE.Vector3, v: THREE.Vector3, s: THREE.Vector3, color: number) {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    this.list[i] = { p: p.clone(), v: v.clone(), e: new THREE.Euler(Math.random() * 3, Math.random() * 3, 0), w: new THREE.Vector3(Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7), s: s.clone(), rest: false };
    this.mesh.count = Math.min(this.cap, Math.max(this.mesh.count, i + 1));
    this.mesh.setColorAt(i, new THREE.Color(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt: number, world: World) {
    let dirty = false;
    for (let i = 0; i < this.list.length; i++) {
      const b = this.list[i];
      if (!b || b.rest) continue;
      dirty = true;
      b.v.y -= 9.8 * dt;
      b.p.addScaledVector(b.v, dt);
      b.e.x += b.w.x * dt; b.e.y += b.w.y * dt; b.e.z += b.w.z * dt;
      const g = world.height(b.p.x, b.p.z) + b.s.y * 0.5;
      if (b.p.y < g) {
        b.p.y = g;
        if (Math.abs(b.v.y) < 1.2) { b.rest = true; b.e.x = 0; b.e.z = Math.PI / 2; }
        b.v.y = -b.v.y * 0.35; b.v.x *= 0.55; b.v.z *= 0.55; b.w.multiplyScalar(0.6);
      }
      this.o.position.copy(b.p); this.o.rotation.copy(b.e); this.o.scale.copy(b.s);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const TRACERS = 300;

export class FX {
  group = new THREE.Group();
  smoke: Particles;
  glow: Particles;
  debris: Bits;
  shells: Bits;
  private tracerPos = new Float32Array(TRACERS * 6);
  private tracerCol = new Float32Array(TRACERS * 6);
  private tracerGeo = new THREE.BufferGeometry();
  private tn = 0;
  private decals: THREE.Mesh[] = [];
  private pools: { m: THREE.Mesh; target: number }[] = [];
  private bloodTex: THREE.Texture[] = [];
  private scorchTex: THREE.Texture;
  private holeTex: THREE.Texture;
  private lights: { l: THREE.PointLight; t: number; max: number; i: number }[] = [];
  private lightNext = 0;
  private decalGeo = new THREE.PlaneGeometry(1, 1);
  shake = 0;
  gore = 1;

  constructor(private world: World, quality: number) {
    const mk = (fn: (g: CanvasRenderingContext2D, r: () => number) => void, seed: number) => {
      const [c, g] = canvas(64, 64);
      fn(g, rng(seed));
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const soft = mk((g, r) => { blob(g, 32, 32, 26, '#ffffff', 0.7); for (let i = 0; i < 22; i++) { const a = r() * 7, d = r() * 19; blob(g, 32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 5 + r() * 8, '#fff', 0.55); } }, 5);
    for (let s = 0; s < 3; s++) this.bloodTex.push(mk((g, r) => {
      g.fillStyle = '#4a0302';
      for (let i = 0; i < 26; i++) { const a = r() * 7, d = r() * r() * 26; g.beginPath(); g.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 2 + r() * (10 - d * 0.3), 0, 7); g.fill(); }
      for (let i = 0; i < 16; i++) { g.beginPath(); g.arc(r() * 64, r() * 64, 0.5 + r() * 1.8, 0, 7); g.fill(); }
    }, 11 + s * 7));
    this.scorchTex = mk((g, r) => { blob(g, 32, 32, 31, '#050302', 1); blob(g, 32, 32, 18, '#000', 0.9); for (let i = 0; i < 40; i++) { const a = r() * 7; g.strokeStyle = 'rgba(8,5,3,0.6)'; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * (18 + r() * 14), 32 + Math.sin(a) * (18 + r() * 14)); g.stroke(); } }, 3);
    this.holeTex = mk((g) => { blob(g, 32, 32, 30, '#000', 0.6); g.fillStyle = '#060504'; g.beginPath(); g.arc(32, 32, 12, 0, 7); g.fill(); }, 9);

    this.smoke = new Particles(quality > 0 ? 3000 : 1400, false, soft);
    this.glow = new Particles(quality > 0 ? 1500 : 700, true, soft);
    this.debris = new Bits(quality > 0 ? 350 : 150, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.9 }));
    this.debris.mesh.castShadow = quality > 0;
    this.shells = new Bits(quality > 0 ? 500 : 200, new THREE.CylinderGeometry(0.5, 0.5, 1, 5), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.8 }));
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerGeo.setAttribute('color', new THREE.BufferAttribute(this.tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    const lines = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    lines.frustumCulled = false;
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 14, 1.8);
      this.lights.push({ l, t: 0, max: 1, i: 0 });
      this.group.add(l);
    }
    this.group.add(this.smoke.points, this.glow.points, this.debris.mesh, this.shells.mesh, lines);
  }

  flash(p: THREE.Vector3, color: number, intensity: number, dur: number, dist = 14) {
    const s = this.lights[this.lightNext];
    this.lightNext = (this.lightNext + 1) % this.lights.length;
    s.l.position.copy(p); s.l.color.set(color); s.l.distance = dist;
    s.t = dur; s.max = dur; s.i = intensity; s.l.intensity = intensity;
  }

  puff(sys: 'smoke' | 'glow', x: number, y: number, z: number, color: number, o: { n?: number; size?: number; grow?: number; life?: number; a?: number; spd?: number; up?: number; grav?: number; drag?: number; jitter?: number; vx?: number; vy?: number; vz?: number } = {}) {
    const c = new THREE.Color(color);
    const n = o.n ?? 1;
    for (let i = 0; i < n; i++) {
      const sp = o.spd ?? 0.4, j = o.jitter ?? 0.05;
      const life = (o.life ?? 1) * (0.6 + Math.random() * 0.8);
      this[sys].add({
        x: x + (Math.random() - 0.5) * j, y: y + (Math.random() - 0.5) * j, z: z + (Math.random() - 0.5) * j,
        vx: (Math.random() - 0.5) * sp * 2 + (o.vx ?? 0), vy: (Math.random() - 0.3) * sp + (o.up ?? 0) + (o.vy ?? 0), vz: (Math.random() - 0.5) * sp * 2 + (o.vz ?? 0),
        r: c.r, g: c.g, b: c.b, a: o.a ?? 0.6, size: (o.size ?? 0.4) * (0.7 + Math.random() * 0.6), grow: o.grow ?? 0.3, life, max: life, grav: o.grav ?? 0, drag: o.drag ?? 1,
      });
    }
  }

  blood(p: THREE.Vector3, dir: THREE.Vector3, amount = 1) {
    if (this.gore <= 0) return;
    this.puff('smoke', p.x, p.y, p.z, 0x6e0a06, { n: Math.round(10 * amount), size: 0.09, grow: 0.12, life: 0.55, a: 0.95, spd: 1.2, grav: 7, vx: dir.x * 2.5, vy: dir.y * 2, vz: dir.z * 2.5 });
    this.puff('smoke', p.x, p.y, p.z, 0x8c1a10, { n: 2, size: 0.3, grow: 0.9, life: 0.35, a: 0.5 });
    if (Math.random() < 0.8) this.decal('blood', p.x + dir.x * (0.4 + Math.random()), p.z + dir.z * (0.4 + Math.random()), 0.4 + Math.random() * 0.6 * amount);
  }

  private placeDecal(tex: THREE.Texture, x: number, y: number, z: number, size: number, opacity: number) {
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: tex === this.scorchTex ? 1 : 0.3 });
    const m = new THREE.Mesh(this.decalGeo, mat);
    m.position.set(x, y, z);
    m.scale.set(size, size, 1);
    m.receiveShadow = true;
    this.group.add(m);
    this.decals.push(m);
    if (this.decals.length > 220) {
      const old = this.decals.shift()!;
      this.group.remove(old);
      (old.material as THREE.Material).dispose();
      this.pools = this.pools.filter((p) => p.m !== old);
    }
    return m;
  }

  // ground decal aligned to terrain slope
  decal(kind: 'blood' | 'scorch', x: number, z: number, size: number) {
    if (kind === 'blood' && this.gore <= 0) return null;
    const h = this.world.height.bind(this.world);
    const y = h(x, z);
    const tex = kind === 'blood' ? this.bloodTex[(Math.random() * 3) | 0] : this.scorchTex;
    const m = this.placeDecal(tex, x, y + 0.025 + Math.random() * 0.01, z, size, kind === 'blood' ? 0.9 : 0.85);
    const e = 0.4;
    const n = new THREE.Vector3(h(x - e, z) - h(x + e, z), e * 2, h(x, z - e) - h(x, z + e)).normalize();
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    m.rotateZ(Math.random() * 6);
    return m;
  }

  pool(x: number, z: number, target: number) {
    const m = this.decal('blood', x, z, 0.15);
    if (m) this.pools.push({ m, target });
  }

  hole(p: THREE.Vector3, nx: number, ny: number, nz: number) {
    const m = this.placeDecal(this.holeTex, p.x + nx * 0.012, p.y + ny * 0.012, p.z + nz * 0.012, 0.09 + Math.random() * 0.06, 0.9);
    m.lookAt(p.x + nx, p.y + ny, p.z + nz);
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3, r: number, g: number, bl: number) {
    if (this.tn >= TRACERS) return;
    const i = this.tn * 6;
    this.tracerPos[i] = a.x; this.tracerPos[i + 1] = a.y; this.tracerPos[i + 2] = a.z;
    this.tracerPos[i + 3] = b.x; this.tracerPos[i + 4] = b.y; this.tracerPos[i + 5] = b.z;
    this.tracerCol[i] = 0; this.tracerCol[i + 1] = 0; this.tracerCol[i + 2] = 0;
    this.tracerCol[i + 3] = r; this.tracerCol[i + 4] = g; this.tracerCol[i + 5] = bl;
    this.tn++;
  }

  update(dt: number) {
    this.smoke.update(dt);
    this.glow.update(dt);
    this.debris.update(dt, this.world);
    this.shells.update(dt, this.world);
    this.tracerGeo.setDrawRange(0, this.tn * 2);
    this.tracerGeo.attributes.position.needsUpdate = true;
    this.tracerGeo.attributes.color.needsUpdate = true;
    this.tn = 0;
    for (const p of this.pools) if (p.m.scale.x < p.target) { const s = p.m.scale.x + dt * 0.07; p.m.scale.set(s, s, 1); }
    for (const l of this.lights) if (l.t > 0) { l.t -= dt; l.l.intensity = Math.max(0, (l.t / l.max) * l.i); }
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }
}
