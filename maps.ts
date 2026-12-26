import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World, HALF, MAP, Box, Mat } from './world';
import { rng, canvas, noise, blob, surfaceTexture } from './textures';

export type MapId = 'city' | 'forest' | 'industrial' | 'desert' | 'mountain' | 'village';
export type TimeOfDay = 'auto' | 'day' | 'dusk' | 'night' | 'dawn';

export interface MapInfo {
  id: MapId; name: string; desc: string; time: Exclude<TimeOfDay, 'auto'>;
  fog: number; fogColor: number; grade: string;
}

export const MAPS: MapInfo[] = [
  { id: 'city', name: 'Разрушенный город', desc: 'Многоэтажки без стен, воронки, сгоревшая техника. Бой за каждый проём.', time: 'day', fog: 0.008, fogColor: 0x8d877c, grade: '#8a8276' },
  { id: 'forest', name: 'Лесная дорога', desc: 'Туман, разбитая колонна и засада в деревьях.', time: 'dawn', fog: 0.022, fogColor: 0x7f8a84, grade: '#56614f' },
  { id: 'industrial', name: 'Промзона', desc: 'Цеха, цистерны, контейнеры. Бочки взрываются, листовой металл пробивается.', time: 'dusk', fog: 0.009, fogColor: 0x76685c, grade: '#6b625a' },
  { id: 'desert', name: 'Пустынный аванпост', desc: 'Колючая проволока, HESCO, вышка. Открытое место — смерть.', time: 'day', fog: 0.006, fogColor: 0xbba47f, grade: '#b59a6c' },
  { id: 'mountain', name: 'Горная тропа', desc: 'Обрывы и скалы. Упавший с высоты — переломы.', time: 'day', fog: 0.01, fogColor: 0x9aa0a3, grade: '#86827a' },
  { id: 'village', name: 'Ночная деревня', desc: 'Тишина перед боем. Фонари, заборы, сеновалы.', time: 'night', fog: 0.016, fogColor: 0x0c111a, grade: '#2b3240' },
];

export interface MapBuild {
  group: THREE.Group;
  fires: THREE.Vector3[];
  lamps: THREE.Vector3[];
  spawnA: { x: number; z: number };
  spawnB: { x: number; z: number };
  ground: THREE.Mesh;
}

/** Uniforms shared by scenery materials: foliage and high walls thin out where they hide a soldier */
export const cutout = { uS: { value: Array.from({ length: 24 }, () => new THREE.Vector3(0, -99, 0)) }, uN: { value: 0 } };

function addCutout(mat: THREE.Material, minH: number) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uS = cutout.uS;
    sh.uniforms.uN = cutout.uN;
    sh.vertexShader = 'varying vec3 vCut;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vCut = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vCut; uniform vec3 uS[24]; uniform int uN;\n' + sh.fragmentShader.replace('void main() {', `void main() {
      for (int i = 0; i < 24; i++) {
        if (i >= uN) break;
        vec3 d = uS[i] - cameraPosition;
        vec3 f = vCut - cameraPosition;
        float t = dot(f, d) / dot(d, d);
        if (t < 0.985 && vCut.y > uS[i].y + ${minH.toFixed(2)} && length(f - d * t) < 1.25) {
          if (mod(floor(gl_FragCoord.x) + 2.0 * floor(gl_FragCoord.y), 5.0) > 0.5) discard;
          break;
        }
      }`);
  };
  mat.customProgramCacheKey = () => 'cut' + minH.toFixed(2);
}

class Builder {
  parts: Record<string, THREE.BufferGeometry[]> = {};
  group = new THREE.Group();
  fires: THREE.Vector3[] = [];
  lamps: THREE.Vector3[] = [];
  r: () => number;
  constructor(public world: World, seed: number) { this.r = rng(seed); }

  add(geo: THREE.BufferGeometry, key: string, color: number, shade = 0.08) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const c = new THREE.Color(color).multiplyScalar(1 - shade + this.r() * shade * 2);
    for (let i = 0; i < n; i++) {
      // darken the lower part for grime
      const y = g.attributes.position.getY(i) - this.world.terrain(g.attributes.position.getX(i), g.attributes.position.getZ(i));
      const k = y < 0.25 ? 0.68 : 1;
      col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    (this.parts[key] ||= []).push(g);
  }

  boxGeo(w: number, h: number, d: number) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / 2, (uv.getY(i) * dims[f][1]) / 2);
    }
    return g;
  }

  collide(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Mat, extra: Partial<Box> = {}): Box {
    const b: Box = { x0, y0, z0, x1, y1, z1, mat, alive: true, hp: 100, ...extra };
    this.world.boxes.push(b);
    return b;
  }

  // solid box standing on terrain (yo = height above ground)
  box(x: number, z: number, w: number, h: number, d: number, mat: Mat, color: number, tex: string = mat, yo = 0, collide = true) {
    const base = this.world.terrain(x, z) + yo - (yo === 0 ? 0.15 : 0);
    const hh = h + (yo === 0 ? 0.15 : 0);
    const g = this.boxGeo(w, hh, d);
    g.translate(x, base + hh / 2, z);
    this.add(g, tex, color);
    if (collide) this.collide(x - w / 2, base, z - d / 2, x + w / 2, base + hh, z + d / 2, mat);
  }

  deco(x: number, y: number, z: number, w: number, h: number, d: number, color: number, tex = 'concrete', rx = 0, ry = 0, rz = 0) {
    const g = this.boxGeo(w, h, d);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, this.world.height(x, z) + y, z);
    this.add(g, tex, color);
  }

  cyl(x: number, y: number, z: number, rt: number, rb: number, h: number, color: number, tex = 'plain', rx = 0, rz = 0, seg = 10) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (rx || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)));
    g.translate(x, this.world.terrain(x, z) + y, z);
    this.add(g, tex, color);
  }

  rubble(x: number, z: number, rad: number, n: number, color = 0x8d877d) {
    for (let i = 0; i < n; i++) {
      const a = this.r() * 7, d = Math.sqrt(this.r()) * rad, s = 0.08 + this.r() * 0.35;
      this.deco(x + Math.cos(a) * d, s * 0.25, z + Math.sin(a) * d, s * (1 + this.r()), s * 0.6, s, color, 'concrete', this.r() - 0.5, this.r() * 3, this.r() - 0.5);
    }
  }

  rebar(x: number, y: number, z: number) {
    for (let i = 0; i < 4; i++) this.deco(x + this.r() * 0.3 - 0.15, y + 0.25, z + this.r() * 0.3 - 0.15, 0.03, 0.7, 0.03, 0x4a2a18, 'plain', this.r() - 0.5, 0, this.r() - 0.5);
  }

  // wall along x (horizontal) or z with door/window openings
  wall(x: number, z: number, len: number, alongX: boolean, h: number, mat: Mat, color: number, opts: { ruin?: number; win?: boolean; door?: boolean; t?: number } = {}) {
    const t = opts.t ?? 0.4;
    const seg = 1;
    const n = Math.round(len / seg);
    const door = opts.door ? 1 + Math.floor(this.r() * Math.max(1, n - 3)) : -9;
    for (let i = 0; i < n; i++) {
      const off = -len / 2 + seg / 2 + i * seg;
      const px = alongX ? x + off : x, pz = alongX ? z : z + off;
      const w = alongX ? seg : t, d = alongX ? t : seg;
      if (i === door || i === door + 1) {
        if (h > 2.4) this.box(px, pz, w, h - 2.2, d, mat, color, mat, 2.2);
        continue;
      }
      let hh = h;
      if (opts.ruin && this.r() < opts.ruin) { hh = this.r() < 0.35 ? 0 : 0.5 + this.r() * (h - 0.8); if (this.r() < 0.5) this.rubble(px, pz, 1, 6, color); }
      if (hh <= 0.05) continue;
      if (opts.win && i % 3 === 1 && hh > 2) {
        this.box(px, pz, w, 1.05, d, mat, color);
        if (hh > 2.2) this.box(px, pz, w, hh - 2.1, d, mat, color, mat, 2.1);
      } else {
        this.box(px, pz, w, hh, d, mat, color);
        if (opts.ruin && hh < h && this.r() < 0.5) this.rebar(px, hh, pz);
      }
    }
  }

  sandbags(x: number, z: number, len: number, alongX: boolean) {
    const base = this.world.terrain(x, z);
    for (let row = 0; row < 4; row++) {
      const n = Math.round(len / 0.55) - (row % 2);
      for (let i = 0; i < n; i++) {
        const off = -(n * 0.55) / 2 + 0.275 + i * 0.55;
        const g = new THREE.CapsuleGeometry(0.15, 0.32, 3, 7);
        g.rotateZ(Math.PI / 2);
        if (!alongX) g.rotateY(Math.PI / 2);
        g.scale(1, 0.85, 1);
        g.translate(alongX ? x + off : x, base + 0.13 + row * 0.25, alongX ? z : z + off);
        this.add(g, 'sandbag', 0x9c875c, 0.15);
      }
    }
    const w = alongX ? len : 0.5, d = alongX ? 0.5 : len;
    this.collide(x - w / 2, base - 0.1, z - d / 2, x + w / 2, base + 1.05, z + d / 2, 'sandbag');
  }

  dynamic(mesh: THREE.Mesh, box: Box) {
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.group.add(mesh);
    box.mesh = mesh;
  }

  crate(x: number, z: number, s = 0.95) {
    const y = this.world.height(x, z);
    const m = new THREE.Mesh(this.boxGeo(s, s, s), new THREE.MeshStandardMaterial({ map: surfaceTexture('wood'), color: 0x8c6c42, roughness: 0.9 }));
    m.position.set(x, y + s / 2, z);
    this.dynamic(m, this.collide(x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2, 'wood', { hp: 60 }));
  }

  barrel(x: number, z: number) {
    const y = this.world.height(x, z);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.95, 12), new THREE.MeshStandardMaterial({ map: surfaceTexture('metal'), color: 0x7b2d20, roughness: 0.6, metalness: 0.4 }));
    m.position.set(x, y + 0.48, z);
    this.dynamic(m, this.collide(x - 0.3, y, z - 0.3, x + 0.3, y + 0.95, z + 0.3, 'sheet', { hp: 30, explosive: true }));
  }

  car(x: number, z: number, alongX: boolean, burnt = true, color = 0x2c2a27) {
    const L = 3.9, W = 1.7;
    const w = alongX ? L : W, d = alongX ? W : L;
    const c = burnt ? (this.r() < 0.5 ? 0x2b231d : 0x4a3022) : color;
    this.box(x, z, w, 0.65, d, 'sheet', c, 'metal', 0.35);
    this.box(x, z, alongX ? 1.9 : 1.55, 0.6, alongX ? 1.55 : 1.9, 'sheet', c, 'metal', 1.0);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const px = alongX ? x + a * 1.3 : x + b * 0.82, pz = alongX ? z + b * 0.82 : z + a * 1.3;
      this.cyl(px, 0.34, pz, 0.36, 0.36, 0.25, 0x111111, 'plain', alongX ? Math.PI / 2 : 0, alongX ? 0 : Math.PI / 2);
    }
    this.collide(x - w / 2, this.world.terrain(x, z) - 0.1, z - d / 2, x + w / 2, this.world.terrain(x, z) + 0.45, z + d / 2, 'metal');
  }

  tank(x: number, z: number, burning = true) {
    const c = 0x35342a;
    this.box(x, z, 3.2, 1.0, 5.6, 'metal', c, 'metal', 0.35);
    for (const s of [-1.55, 1.55]) {
      this.deco(x + s, 0.4, z, 0.55, 0.75, 6, 0x1c1a17, 'metal');
      for (let i = -2; i <= 2; i++) this.cyl(x + s * 1.02, 0.38, z + i * 1.2, 0.34, 0.34, 0.55, 0x252420, 'plain', 0, Math.PI / 2);
    }
    this.box(x + 0.15, z + 0.3, 2.2, 0.75, 2.6, 'metal', 0x3a392c, 'metal', 1.35);
    this.cyl(x + 0.7, 1.75, z - 2.3, 0.11, 0.13, 3.6, 0x22211c, 'plain', Math.PI / 2 - 0.08, 0.14);
    this.collide(x - 1.8, this.world.terrain(x, z) - 0.1, z - 2.9, x + 1.8, this.world.terrain(x, z) + 0.5, z + 2.9, 'metal');
    this.rubble(x, z, 3.5, 30, 0x2a2620);
    if (burning) this.fires.push(new THREE.Vector3(x, this.world.height(x, z) + 1.9, z + 1));
  }

  tree(x: number, z: number, pine: boolean) {
    const h = 3.5 + this.r() * 2.5;
    const y = this.world.terrain(x, z);
    this.cyl(x, h / 2, z, 0.12, 0.24, h, 0x4b3a29, 'wood', 0, 0, 7);
    this.collide(x - 0.22, y - 0.2, z - 0.22, x + 0.22, y + h, z + 0.22, 'wood');
    if (pine) {
      for (let i = 0; i < 4; i++) {
        const g = new THREE.ConeGeometry(1.25 - i * 0.24, 1.2, 8);
        g.translate(x, y + h - 1.4 + i * 0.6, z);
        this.add(g, 'leaf', 0x3c5230, 0.2);
      }
    } else {
      for (let i = 0; i < 4; i++) {
        const g = new THREE.IcosahedronGeometry(0.6 + this.r() * 0.5, 0);
        g.translate(x + this.r() * 1.4 - 0.7, y + h - 0.2 + this.r() * 0.6, z + this.r() * 1.4 - 0.7);
        this.add(g, 'leaf', 0x536a38, 0.25);
      }
    }
  }

  bush(x: number, z: number) {
    const y = this.world.terrain(x, z);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.IcosahedronGeometry(0.35 + this.r() * 0.35, 0);
      g.translate(x + this.r() * 0.9 - 0.45, y + 0.3 + this.r() * 0.3, z + this.r() * 0.9 - 0.45);
      this.add(g, 'leaf', 0x56683a, 0.3);
    }
    this.collide(x - 0.7, y, z - 0.7, x + 0.7, y + 1.15, z + 0.7, 'foliage');
  }

  rock(x: number, z: number, s: number) {
    const y = this.world.terrain(x, z);
    const g = new THREE.DodecahedronGeometry(s, 0);
    g.scale(1, 0.8, 1);
    g.rotateY(this.r() * 6);
    g.translate(x, y + s * 0.35, z);
    this.add(g, 'rock', 0x7d776c, 0.18);
    if (s > 0.5) this.collide(x - s * 0.75, y - 0.3, z - s * 0.75, x + s * 0.75, y + s * 0.95, z + s * 0.75, 'rock');
  }

  wire(x: number, z: number, len: number, alongX: boolean) {
    const y = this.world.terrain(x, z);
    for (let i = 0; i <= len * 2.5; i++) {
      const off = -len / 2 + i * 0.4;
      const g = new THREE.TorusGeometry(0.38, 0.012, 3, 9);
      if (alongX) g.rotateY(Math.PI / 2);
      g.rotateZ(this.r() * 0.3 - 0.15);
      g.translate(alongX ? x + off : x, y + 0.4, alongX ? z : z + off);
      this.add(g, 'plain', 0x55524c);
    }
    for (let off = -len / 2; off <= len / 2; off += 2) this.cyl(alongX ? x + off : x, 0.5, alongX ? z : z + off, 0.04, 0.04, 1.1, 0x3a352c);
    const w = alongX ? len : 0.7, d = alongX ? 0.7 : len;
    this.collide(x - w / 2, y, z - d / 2, x + w / 2, y + 0.8, z + d / 2, 'wire');
  }

  // raised walkable block with a stair ramp
  platform(x0: number, z0: number, x1: number, z1: number, h: number, color: number, rampSide: 'w' | 'e' | 's' | 'n', tex = 'concrete', mat: Mat = 'concrete') {
    const g = this.boxGeo(x1 - x0, h, z1 - z0);
    g.translate((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
    this.add(g, tex, color);
    this.world.platforms.push({ x0, z0, x1, z1, h0: h, h1: h, axis: 'none' });
    this.collide(x0, -0.5, z0, x1, h, z1, mat);
    const len = Math.ceil(h / 0.55), wid = 2;
    let rx0 = x0, rx1 = x0 + wid, rz0 = z0, rz1 = z0 + wid, h0 = 0, h1 = h;
    let axis: 'x' | 'z' = 'x';
    if (rampSide === 'w') { rx0 = x0 - len; rx1 = x0; }
    if (rampSide === 'e') { rx0 = x1; rx1 = x1 + len; h0 = h; h1 = 0; }
    if (rampSide === 's') { axis = 'z'; rz0 = z1; rz1 = z1 + len; h0 = h; h1 = 0; }
    if (rampSide === 'n') { axis = 'z'; rz0 = z0 - len; rz1 = z0; }
    this.world.platforms.push({ x0: rx0, z0: rz0, x1: rx1, z1: rz1, h0, h1, axis });
    const steps = len * 2;
    for (let i = 0; i < steps; i++) {
      const k = (i + 0.5) / steps;
      const sh = Math.max(0.1, h0 + (h1 - h0) * k);
      const sw = axis === 'x' ? (rx1 - rx0) / steps : wid, sd = axis === 'z' ? (rz1 - rz0) / steps : wid;
      const s = this.boxGeo(sw, sh, sd);
      s.translate(axis === 'x' ? rx0 + k * (rx1 - rx0) : (rx0 + rx1) / 2, sh / 2, axis === 'z' ? rz0 + k * (rz1 - rz0) : (rz0 + rz1) / 2);
      this.add(s, tex, color);
    }
    // parapet with gaps on the sides without the ramp
    const parapet = (px: number, pz: number, w: number, d: number) => {
      const p = this.boxGeo(w, 0.8, d); p.translate(px, h + 0.4, pz); this.add(p, tex, color);
      this.collide(px - w / 2, h, pz - d / 2, px + w / 2, h + 0.8, pz + d / 2, mat);
    };
    for (let x = x0 + 0.5; x < x1; x += 1) {
      if (this.r() < 0.6 && !(rampSide === 'n' && x < x0 + 2)) parapet(x, z0 + 0.15, 1, 0.3);
      if (this.r() < 0.6 && !(rampSide === 's' && x < x0 + 2)) parapet(x, z1 - 0.15, 1, 0.3);
    }
    for (let z = z0 + 0.5; z < z1; z += 1) {
      if (this.r() < 0.6 && !(rampSide === 'w' && z < z0 + 2)) parapet(x0 + 0.15, z, 0.3, 1);
      if (this.r() < 0.6 && !(rampSide === 'e' && z < z0 + 2)) parapet(x1 - 0.15, z, 0.3, 1);
    }
  }
}

// ---------------- Terrain per map ----------------
function craters(seed: number, n: number) {
  const r = rng(seed);
  return Array.from({ length: n }, () => ({ x: r() * 56 - 28, z: r() * 44 - 22, rad: 1.6 + r() * 2.2, d: 0.35 + r() * 0.5 }));
}

function terrainFor(id: MapId, cr: ReturnType<typeof craters>): (x: number, z: number) => number {
  const dent = (x: number, z: number) => {
    let h = 0;
    for (const c of cr) {
      const d = Math.hypot(x - c.x, z - c.z) / c.rad;
      if (d < 1) h -= c.d * (1 - d * d);
      else if (d < 1.35) h += c.d * 0.25 * (1 - Math.abs(d - 1.15) / 0.2) * (d < 1.35 ? 1 : 0);
    }
    return h;
  };
  if (id === 'mountain') return (x, z) => {
    const path = Math.sin(z * 0.11) * 7;
    const off = x - path;
    let h = Math.sin(x * 0.23) * 0.25 + Math.cos(z * 0.19) * 0.3;
    if (off < -9) h += Math.min(7, (-9 - off) * 0.55); // rising ridge (walkable slope)
    if (off > 12) h -= Math.min(9, (off - 12) * 4); // cliff drop
    const ledge = Math.hypot(x - path + 13, (z - 2) * 0.6);
    if (ledge < 6) h = Math.max(h, 3.2 * Math.min(1, (6 - ledge) / 4.5));
    return h;
  };
  if (id === 'forest') return (x, z) => {
    let h = Math.sin(x * 0.17 + z * 0.05) * 0.35 + Math.cos(z * 0.21) * 0.3;
    const road = z - x * 0.22;
    const d = Math.abs(Math.abs(road) - 5);
    if (d < 1.6) h -= 0.75 * (1 - (d / 1.6) ** 2); // roadside ditches
    if (Math.abs(road) < 3.4) h *= 0.15;
    return h + dent(x, z);
  };
  if (id === 'desert') return (x, z) => Math.sin(x * 0.12) * Math.cos(z * 0.09) * 0.7 * Math.min(1, Math.hypot(x, z + 8) / 18) + dent(x, z);
  if (id === 'village') return (x, z) => Math.sin(x * 0.09) * 0.3 + Math.sin(z * 0.13) * 0.2 + dent(x, z);
  return (x, z) => dent(x, z);
}

// ---------------- Ground painting ----------------
function paintGround(id: MapId, cr: ReturnType<typeof craters>, size: number) {
  const [c, g] = canvas(size, size);
  const r = rng(id.length * 7919);
  const s = size / MAP;
  const px = (x: number) => (x + HALF) * s;
  const base: Record<MapId, string> = { city: '#55514a', forest: '#41412c', industrial: '#57524b', desert: '#a58a61', mountain: '#6c6657', village: '#474130' };
  g.fillStyle = base[id]; g.fillRect(0, 0, size, size);
  const pal: Record<MapId, string[]> = {
    city: ['#3a3733', '#6b665d', '#4c473f', '#7a7266'], forest: ['#2c351c', '#53512f', '#62553a', '#252a18'],
    industrial: ['#3c3834', '#6e675c', '#4a3f33', '#2a2724'], desert: ['#8f754f', '#bfa476', '#a88c60', '#766042'],
    mountain: ['#514c41', '#8b8373', '#5d6043', '#403b32'], village: ['#2e3320', '#5a4d35', '#3a3a24', '#665942'],
  };
  for (let i = 0; i < 260; i++) blob(g, r() * size, r() * size, (1 + r() * 4) * s, pal[id][(r() * 4) | 0], 0.55);
  noise(g, size, size, size * 22, r, pal[id], 1, Math.max(2, s * 0.14), 0.7);

  if (id === 'city') {
    g.fillStyle = '#34332f';
    g.fillRect(0, px(-4.5), size, 9 * s); g.fillRect(px(-4.5), 0, 9 * s, size);
    noise(g, size, size, size * 8, r, ['#222', '#555', '#444'], 1, 3, 0.5);
    g.fillStyle = 'rgba(190,185,160,0.55)';
    for (let t = -36; t < 36; t += 3) { g.fillRect(px(t), px(-0.08), 1.5 * s, 0.16 * s); g.fillRect(px(-0.08), px(t), 0.16 * s, 1.5 * s); }
    for (let i = 0; i < 6; i++) g.fillRect(px(-4 + i * 1.4), px(5.2), 0.7 * s, 2 * s);
  }
  if (id === 'forest' || id === 'village') {
    g.save(); g.translate(size / 2, size / 2);
    g.rotate(id === 'forest' ? Math.atan(0.22) : 0);
    const w = id === 'forest' ? 6.4 : 5;
    g.fillStyle = id === 'forest' ? '#4b4336' : '#574a36';
    g.fillRect(-size, (-w / 2) * s, size * 2, w * s);
    g.fillStyle = 'rgba(28,22,15,0.55)';
    g.fillRect(-size, -1.3 * s, size * 2, 0.45 * s); g.fillRect(-size, 0.9 * s, size * 2, 0.45 * s);
    for (let i = 0; i < 40; i++) blob(g, r() * size - size / 2, (r() - 0.5) * w * s, (0.3 + r()) * s, '#1d242a', 0.7);
    g.restore();
  }
  if (id === 'industrial') {
    g.strokeStyle = 'rgba(20,18,16,0.6)'; g.lineWidth = 2;
    for (let t = -36; t <= 36; t += 6) {
      g.beginPath(); g.moveTo(px(t), 0); g.lineTo(px(t), size); g.moveTo(0, px(t)); g.lineTo(size, px(t)); g.stroke();
    }
    for (let i = 0; i < 30; i++) blob(g, r() * size, r() * size, (0.5 + r() * 2) * s, '#14110d', 0.8);
    g.fillStyle = 'rgba(180,140,30,0.45)'; for (let t = -30; t < 30; t += 2) g.fillRect(px(t), px(8), s, 0.3 * s);
  }
  if (id === 'mountain') {
    g.strokeStyle = 'rgba(160,140,105,0.55)'; g.lineWidth = 4.5 * s; g.lineCap = 'round';
    g.beginPath();
    for (let z = -36; z <= 36; z += 2) g.lineTo(px(Math.sin(z * 0.11) * 7), px(z));
    g.stroke();
    for (let i = 0; i < 100; i++) blob(g, r() * size, r() * size, (0.4 + r()) * s, '#48543a', 0.55);
  }
  if (id === 'desert') {
    g.strokeStyle = 'rgba(90,70,45,0.35)'; g.lineWidth = 0.35 * s;
    for (const off of [-1, 1]) { g.beginPath(); for (let z = -36; z <= 36; z += 3) g.lineTo(px(off + Math.sin(z * 0.08) * 6), px(z)); g.stroke(); }
  }
  for (const cc of cr) {
    if (id === 'mountain' || id === 'industrial') break;
    blob(g, px(cc.x), px(cc.z), cc.rad * s * 1.5, '#15100a', 0.85);
    noise(g, 1, 1, 0, r, ['#000'], 1, 2);
    for (let i = 0; i < 90; i++) {
      const a = r() * 7, d = cc.rad * s * (0.7 + r() * 0.9);
      g.fillStyle = r() < 0.5 ? '#1c1610' : '#8a7c66';
      g.fillRect(px(cc.x) + Math.cos(a) * d, px(cc.z) + Math.sin(a) * d, 2, 2);
    }
  }
  // old scorch marks and shell casings
  for (let i = 0; i < 40; i++) blob(g, r() * size, r() * size, (0.3 + r() * 1.4) * s, '#0d0b08', 0.45);
  for (let i = 0; i < 700; i++) { g.fillStyle = 'rgba(176,136,60,0.8)'; g.fillRect(r() * size, r() * size, 2, 1); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------------- Layouts ----------------
function ruinedBlock(b: Builder, x: number, z: number, w: number, d: number, floors: number, color: number) {
  const h = 3;
  const mat: Mat = b.r() < 0.5 ? 'concrete' : 'brick';
  const col = mat === 'brick' ? 0x8e5a45 : color;
  b.wall(x, z - d / 2, w, true, h, mat, col, { ruin: 0.28, win: true, door: true });
  b.wall(x, z + d / 2, w, true, h, mat, col, { ruin: 0.28, win: true, door: true });
  b.wall(x - w / 2, z, d, false, h, mat, col, { ruin: 0.3, win: true, door: true });
  b.wall(x + w / 2, z, d, false, h, mat, col, { ruin: 0.5, win: true });
  if (w > 7) b.wall(x, z - 0.5, d - 4, false, 2.6, 'plywood', 0xa08a66, { door: true, t: 0.12 });
  // exposed upper floors: columns and broken slabs
  for (let f = 1; f <= floors; f++) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const hh = f === floors ? 1 + b.r() * 2 : 3;
      b.deco(x + (sx * w) / 2, (f - 1) * h + 3 + hh / 2 - 3 + (f > 0 ? 0 : 0), z + (sz * d) / 2, 0.45, hh, 0.45, 0x8a857a);
    }
    if (f < floors) {
      // partial slab hanging in the back corner
      b.deco(x - w / 4, f * h + 0.1, z - d / 4, w / 2, 0.22, d / 2.3, 0x7d786e);
      b.deco(x + w / 2 - 0.3, f * h + 1.4, z - d / 4, 0.3, 2.6, d / 3, col, 'brick');
      b.deco(x + w / 8, f * h - 0.5, z - d / 3, 1.6, 0.15, 1.2, 0x6e695f, 'concrete', 0, 0, -0.6);
    }
  }
  b.rubble(x + w / 2 + 0.8, z, 2.2, 40);
  b.rubble(x, z, w / 2, 24);
}

export function buildMap(id: MapId, world: World, seed: number, texSize: number): MapBuild {
  const cr = craters(seed + 3, id === 'city' ? 8 : id === 'desert' ? 7 : id === 'mountain' ? 0 : 5);
  world.boxes = []; world.platforms = []; world.smokes = [];
  world.terrain = terrainFor(id, cr);
  const b = new Builder(world, seed);
  const r = b.r;
  let spawnA = { x: 0, z: 29 }, spawnB = { x: 0, z: -29 };
  const free = (x: number, z: number) => Math.hypot(x - spawnA.x, z - spawnA.z) > 6 && Math.hypot(x - spawnB.x, z - spawnB.z) > 6;

  if (id === 'city') {
    ruinedBlock(b, -18, -14, 12, 10, 3, 0x9b958a);
    ruinedBlock(b, 18, -15, 11, 9, 4, 0xa29a88);
    ruinedBlock(b, -19, 14, 11, 10, 2, 0x8f8a80);
    ruinedBlock(b, 19, 13, 10, 9, 3, 0x989083);
    b.platform(-33, -5, -26, 2, 2.75, 0x8a857b, 'e');
    b.platform(26, -2, 33, 5, 2.75, 0x8f887c, 'w');
    b.tank(5.5, -3);
    b.car(-9, 2.5, true); b.car(-2, -11, false); b.car(2.5, 12, false); b.car(11, 2, true); b.car(-12, -3, true);
    b.sandbags(-5, 7, 4, true); b.sandbags(6, 9, 3, true); b.sandbags(-6, -8, 3, true); b.sandbags(8, -9, 4, true); b.sandbags(0, 3, 3, true);
    b.sandbags(-7, 21, 4, true); b.sandbags(8, 20, 4, true); b.sandbags(-7, -23, 4, true); b.sandbags(9, -23, 4, true);
    for (let i = 0; i < 26; i++) { const x = r() * 60 - 30, z = r() * 44 - 22; if (free(x, z)) b.rubble(x, z, 1.5, 14); }
    for (let i = 0; i < 10; i++) { const x = r() * 40 - 20, z = r() * 36 - 18; if (free(x, z)) b.box(x, z, 0.8 + r() * 2, 0.7 + r() * 0.5, 0.6 + r(), 'concrete', 0x8b867c); }
    b.wall(-10, 24, 6, true, 1.3, 'concrete', 0x8d887e, { ruin: 0.4 }); b.wall(12, -24, 6, true, 1.3, 'concrete', 0x8d887e, { ruin: 0.4 });
    for (const [x, z] of [[-24, 25], [25, -26], [-28, -24], [30, 24]]) ruinedBlock(b, x, z, 6, 6, 3, 0x87827a);
  }

  if (id === 'forest') {
    spawnA = { x: -3, z: 29 }; spawnB = { x: 3, z: -29 };
    for (let i = 0; i < 230; i++) {
      const x = r() * 68 - 34, z = r() * 68 - 34;
      if (Math.abs(z - x * 0.22) < 6 || !free(x, z)) continue;
      b.tree(x, z, r() < 0.7);
    }
    for (let i = 0; i < 90; i++) { const x = r() * 66 - 33, z = r() * 66 - 33; if (Math.abs(z - x * 0.22) > 4.5) b.bush(x, z); }
    for (let i = 0; i < 16; i++) {
      const x = r() * 56 - 28, z = r() * 50 - 25;
      if (!free(x, z)) continue;
      const ax = r() < 0.6, y = world.terrain(x, z);
      b.cyl(x, 0.35, z, 0.32, 0.36, 3, 0x4a3826, 'wood', ax ? 0 : Math.PI / 2, ax ? Math.PI / 2 : 0);
      b.collide(x - (ax ? 1.5 : 0.32), y - 0.2, z - (ax ? 0.32 : 1.5), x + (ax ? 1.5 : 0.32), y + 0.75, z + (ax ? 0.32 : 1.5), 'wood');
    }
    b.tank(-8, -1.8, true); b.car(2, 0.5, true, true); b.car(9, 2.6, true, false, 0x3d4a2c); b.car(-19, -4.5, true);
    for (let i = 0; i < 12; i++) { const x = r() * 50 - 25; b.rock(x, x * 0.22 + (r() < 0.5 ? -9 : 9) + r() * 4, 0.6 + r() * 0.7); }
    b.sandbags(10, -11, 3, true); b.sandbags(-12, 11, 3, true);
    b.rubble(0, 0, 5, 40, 0x35302a);
  }

  if (id === 'industrial') {
    const hall = (x: number, z: number, w: number, d: number) => {
      b.wall(x, z - d / 2, w, true, 3.6, 'sheet', 0x67727a, { win: true, door: true, t: 0.15 });
      b.wall(x, z + d / 2, w, true, 3.6, 'sheet', 0x67727a, { win: true, door: true, ruin: 0.15, t: 0.15 });
      b.wall(x - w / 2, z, d, false, 3.6, 'brick', 0x8d6c5c, { door: true, ruin: 0.15 });
      b.wall(x + w / 2, z, d, false, 3.6, 'brick', 0x8d6c5c, { door: true, ruin: 0.2 });
      for (let i = -w / 2; i <= w / 2; i += 3) b.deco(x + i, 4.2, z, 0.18, 0.25, d, 0x4a2e20, 'metal');
      for (let i = 0; i < 4; i++) b.crate(x - w / 2 + 1.5 + r() * (w - 3), z - d / 2 + 1.5 + r() * (d - 3));
      for (let i = 0; i < 2; i++) b.box(x - w / 4 + (i * w) / 2, z, 1.8, 1.15, 0.9, 'metal', 0x4e5a48, 'metal');
    };
    hall(-17, -10, 14, 12); hall(17, 9, 14, 12);
    const tankCyl = (x: number, z: number, rad: number, h: number) => {
      b.cyl(x, h / 2, z, rad, rad, h, 0x8d8a7e, 'metal', 0, 0, 24);
      b.cyl(x, h + 0.25, z, rad * 0.3, rad, 0.5, 0x6d6a60, 'metal', 0, 0, 24);
      const k = rad * 0.82;
      b.collide(x - k, -0.5, z - k, x + k, h, z + k, 'metal');
    };
    tankCyl(15, -14, 3, 4.5); tankCyl(23, -10, 2.4, 3.8); tankCyl(-17, 14, 3.2, 4);
    b.cyl(19, 2.2, -12, 0.2, 0.2, 9, 0x6b4a30, 'metal', 0, Math.PI / 2);
    const cont = (x: number, z: number, ax: boolean, col: number, yo = 0) => b.box(x, z, ax ? 6 : 2.4, 2.5, ax ? 2.4 : 6, 'sheet', col, 'metal', yo);
    cont(-4, 2, true, 0x86584a); cont(6, -4, false, 0x2e4a5c); cont(-1, -16, true, 0x5a5c30); cont(2, 16, true, 0x6e4a22); cont(-28, 3, false, 0x3f5a50); cont(29, -2, false, 0x86584a); cont(-4, 2, true, 0x3c4650, 2.5);
    b.platform(-2, 7, 6, 11, 2.2, 0x6c675e, 'w', 'metal', 'metal');
    for (let i = 0; i < 16; i++) { const x = r() * 44 - 22, z = r() * 36 - 18; if (free(x, z)) b.barrel(x, z); }
    for (let i = 0; i < 18; i++) { const x = r() * 50 - 25, z = r() * 42 - 21; if (free(x, z)) b.crate(x, z, 0.8 + r() * 0.4); }
    b.sandbags(-9, 20, 4, true); b.sandbags(10, -21, 4, true); b.sandbags(10, 21, 4, true); b.sandbags(-11, -22, 4, true);
    b.cyl(28, 6, 24, 0.9, 1.3, 12, 0x8a5340, 'brick'); b.collide(27, 0, 23, 29, 12, 25, 'brick');
    for (let i = 0; i < 14; i++) b.rubble(r() * 50 - 25, r() * 44 - 22, 1.4, 12, 0x6c5c4c);
    b.fires.push(new THREE.Vector3(-12, 0.4, 3), new THREE.Vector3(10, 0.4, -9));
  }

  if (id === 'desert') {
    const hesco = (x: number, z: number, len: number, ax: boolean) => {
      for (let i = 0; i < len; i += 1.2) {
        const off = -len / 2 + 0.6 + i;
        b.box(ax ? x + off : x, ax ? z : z + off, 1.15, 1.35 + r() * 0.15, 1.15, 'earth', 0x9a8662, 'sandbag');
      }
    };
    hesco(-10, -18, 9.6, true); hesco(10, -18, 9.6, true); hesco(-14.5, -12, 9.6, false); hesco(14.5, -12, 9.6, false);
    hesco(-9, -3, 7.2, true); hesco(9, -3, 7.2, true);
    b.platform(-4, -16, 1, -12, 2.75, 0x8d7450, 'e', 'wood', 'wood');
    for (const [px, pz] of [[-3.8, -15.8], [0.8, -15.8], [-3.8, -12.2], [0.8, -12.2]]) b.deco(px, 1.2, pz, 0.15, 2.4, 0.15, 0x6a4f30, 'wood');
    b.deco(-1.5, 2.6, -14, 5.4, 0.12, 4.4, 0x7a6a48, 'sandbag');
    // tents
    for (const tx of [-9, 8]) {
      b.wall(tx, -12, 5, true, 1.9, 'plywood', 0x8d7c58, { t: 0.08, win: false, door: true });
      b.deco(tx, 2.2, -11, 5.2, 0.08, 1.9, 0x756846, 'sandbag', 0.45);
      b.deco(tx, 2.2, -13, 5.2, 0.08, 1.9, 0x756846, 'sandbag', -0.45);
    }
    b.wire(-20, 3, 12, true); b.wire(20, 3, 12, true); b.wire(0, 4, 8, true); b.wire(-22, -10, 14, false); b.wire(22, -10, 14, false);
    b.car(10, -8, true, false, 0x8a744c); b.car(-20, 12, false); b.tank(19, 14, true);
    for (const [x, z] of [[-6, 10], [6, 11], [0, 17], [-14, 19], [14, 21], [-25, -1], [26, -3], [-8, -24], [9, -25], [-1, -7]]) b.sandbags(x, z, 2.5 + r() * 1.5, true);
    for (let i = 0; i < 26; i++) { const x = r() * 66 - 33, z = r() * 60 - 24; if (free(x, z)) b.rock(x, z, 0.3 + r() * 0.9); }
    for (let i = 0; i < 8; i++) b.crate(r() * 20 - 10, -9 - r() * 3);
    b.barrel(11, -14); b.barrel(12, -14); b.barrel(-12, -15);
  }

  if (id === 'mountain') {
    spawnA = { x: Math.sin(29 * 0.11) * 7, z: 29 }; spawnB = { x: Math.sin(-29 * 0.11) * 7, z: -29 };
    for (let i = 0; i < 130; i++) {
      const z = r() * 64 - 32, path = Math.sin(z * 0.11) * 7;
      const x = path + (r() * 30 - 17);
      if (!free(x, z) || Math.abs(x) > 34) continue;
      b.rock(x, z, Math.abs(x - path) < 3 ? 0.55 + r() * 0.4 : 0.6 + r() * 1.3);
    }
    for (let z = -34; z < 35; z += 1.7) { // jagged edge of the cliff and ridge
      const path = Math.sin(z * 0.11) * 7;
      if (r() < 0.45) b.rock(path + 11.5 + r(), z, 0.4 + r() * 0.6);
      b.rock(path - 22 - r() * 5, z, 1 + r() * 1.8);
    }
    for (let i = 0; i < 26; i++) { const z = r() * 60 - 30, x = Math.sin(z * 0.11) * 7 - 7 - r() * 14; if (free(x, z)) b.tree(x, z, true); }
    for (let i = 0; i < 30; i++) b.bush(r() * 40 - 25, r() * 56 - 28);
    b.sandbags(-4, 6, 3, true); b.sandbags(5, -8, 3, true);
    b.wall(8, 4, 5, true, 1.4, 'rock', 0x7a7468, { ruin: 0.3, t: 0.7 }); b.wall(-8, -12, 5, true, 1.4, 'rock', 0x7a7468, { ruin: 0.3, t: 0.7 });
    b.car(Math.sin(-4 * 0.11) * 7 + 1, -4, false);
  }

  if (id === 'village') {
    const house = (x: number, z: number, w: number, d: number, col: number, mat: Mat) => {
      const tex = mat === 'brick' ? 'brick' : 'wood';
      b.wall(x, z - d / 2, w, true, 2.8, mat, col, { win: true, door: r() < 0.5, t: 0.25 });
      b.wall(x, z + d / 2, w, true, 2.8, mat, col, { win: true, door: true, t: 0.25 });
      b.wall(x - w / 2, z, d, false, 2.8, mat, col, { win: true, t: 0.25 });
      b.wall(x + w / 2, z, d, false, 2.8, mat, col, { win: true, door: true, t: 0.25 });
      // half-collapsed roof so the inside stays visible
      const sl = d / 2 + 0.4;
      b.deco(x - w / 4, 3.45, z - d / 4, w / 2 + 0.5, 0.1, sl * 1.15, 0x4b332a, tex, -0.5);
      for (let i = -w / 2; i <= w / 2; i += 1.2) b.deco(x + i, 3.5, z, 0.12, 0.14, d + 0.4, 0x3b2b1c, 'wood');
      b.lamps.push(new THREE.Vector3(x + w / 2 + 0.5, 2.5, z + d / 2 - 1));
    };
    house(-15, -10, 8, 7, 0x8a6a48, 'wood'); house(14, -12, 9, 7, 0x9a6650, 'brick'); house(-17, 9, 7, 8, 0xa08a70, 'brick'); house(15, 8, 8, 6, 0x7b5c3e, 'wood'); house(0, -16, 7, 6, 0x8c7a5c, 'wood'); house(-28, -2, 6, 6, 0x855a45, 'brick'); house(28, -1, 6, 7, 0x7b6040, 'wood');
    const fence = (x: number, z: number, len: number, ax: boolean) => b.wall(x, z, len, ax, 1.25, 'plywood', 0x6e573a, { ruin: 0.25, t: 0.08 });
    fence(-8, 4, 8, true); fence(9, 3.5, 9, true); fence(-8, -4, 7, true); fence(8, -4, 7, true); fence(-9, 16, 8, false); fence(7, 17, 9, false); fence(-7, -20, 6, false); fence(22, 16, 8, true); fence(-24, 17, 8, true);
    b.cyl(0, 0.45, 5.5, 0.8, 0.8, 0.9, 0x6d675c, 'brick'); b.collide(-0.7, -0.5, 4.8, 0.7, 0.9, 6.2, 'concrete');
    for (const [x, z] of [[-5, 12], [-3.6, 13], [6, -9], [20, 1], [-22, 0]]) {
      b.cyl(x, 0.6, z, 0.55, 0.85, 1.3, 0xa08a48, 'sandbag'); b.collide(x - 0.65, -0.5, z - 0.65, x + 0.65, 1.25, z + 0.65, 'earth');
    }
    b.car(5, 1.2, true, false, 0x33495a); b.car(-12, -1.5, true); b.car(3, -6, false, false, 0x5c4a30);
    for (let i = 0; i < 46; i++) { const x = r() * 66 - 33, z = r() * 66 - 33; if (free(x, z) && Math.abs(z) > 4 && !world.boxes.some((q) => Math.hypot((q.x0 + q.x1) / 2 - x, (q.z0 + q.z1) / 2 - z) < 2.2)) b.tree(x, z, r() < 0.3); }
    for (let i = 0; i < 14; i++) { const x = r() * 40 - 20, z = r() * 36 - 18; if (free(x, z)) b.crate(x, z, 0.7 + r() * 0.3); }
    for (let i = 0; i < 40; i++) b.bush(r() * 60 - 30, r() * 60 - 30);
    b.fires.push(new THREE.Vector3(-3, 0.35, -2));
  }

  // grass tufts and small stones everywhere (visual detail)
  const grassCol = id === 'desert' ? 0xbca668 : id === 'city' || id === 'industrial' ? 0x77774a : 0x6f7f43;
  const tufts = id === 'forest' ? 1400 : id === 'city' || id === 'industrial' ? 250 : 700;
  for (let i = 0; i < tufts; i++) {
    const x = r() * 70 - 35, z = r() * 70 - 35;
    const y = world.height(x, z);
    if (id === 'forest' && Math.abs(z - x * 0.22) < 3.2) continue;
    for (let j = 0; j < 4; j++) {
      const hh = 0.14 + r() * 0.24;
      const g = new THREE.ConeGeometry(0.022, hh, 3);
      g.rotateZ(r() * 0.8 - 0.4);
      g.rotateX(r() * 0.8 - 0.4);
      g.translate(x + r() * 0.24 - 0.12, y + hh * 0.4, z + r() * 0.24 - 0.12);
      b.add(g, 'plain', grassCol, 0.3);
    }
  }

  // terrain mesh
  const seg = 160, size = MAP + 40;
  const tg = new THREE.PlaneGeometry(size, size, seg, seg);
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, uv = tg.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, world.terrain(x, z));
    uv.setXY(i, (x + HALF) / MAP, 1 - (z + HALF) / MAP);
  }
  tg.computeVertexNormals();
  const gtex = paintGround(id, cr, texSize);
  gtex.wrapS = gtex.wrapT = THREE.MirroredRepeatWrapping;
  const detail = surfaceTexture('rock').clone();
  detail.repeat.set(40, 40); detail.colorSpace = THREE.NoColorSpace; detail.needsUpdate = true;
  const ground = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.96, bumpMap: detail, bumpScale: 1.6 }));
  ground.receiveShadow = true;
  b.group.add(ground);

  for (const [key, list] of Object.entries(b.parts)) {
    const merged = mergeGeometries(list, false);
    if (!merged) continue;
    const mapKey = key === 'leaf' || key === 'plain' ? null : key === 'earth' ? 'sandbag' : key === 'sheet' ? 'metal' : key === 'plywood' ? 'wood' : key === 'foliage' || key === 'wire' ? null : key;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: mapKey ? surfaceTexture(mapKey) : null,
      roughness: key === 'metal' || key === 'sheet' ? 0.62 : 0.93,
      metalness: key === 'metal' || key === 'sheet' ? 0.3 : 0,
      flatShading: key === 'leaf' || key === 'rock',
    });
    if (key === 'leaf') addCutout(mat, -0.6);
    else if (key !== 'plain' && key !== 'sandbag' && key !== 'earth' && key !== 'rock') addCutout(mat, 0.75);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    b.group.add(mesh);
    list.forEach((g) => g.dispose());
  }

  world.buildNav();
  return { group: b.group, fires: b.fires, lamps: b.lamps, spawnA, spawnB, ground };
}
