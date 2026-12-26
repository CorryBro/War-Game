import * as THREE from 'three';

export const MAP = 72;
export const HALF = MAP / 2;

export type Mat = 'concrete' | 'brick' | 'wood' | 'plywood' | 'metal' | 'sheet' | 'sandbag' | 'earth' | 'rock' | 'foliage' | 'wire';

// resist: energy lost per metre; rico: ricochet chance on grazing hits
export const MATERIALS: Record<Mat, { resist: number; rico: number; dust: number; spark: boolean }> = {
  concrete: { resist: 14, rico: 0.55, dust: 0xb4aea2, spark: true },
  brick: { resist: 6.5, rico: 0.3, dust: 0xa5654a, spark: false },
  wood: { resist: 2.2, rico: 0.05, dust: 0xa98a5c, spark: false },
  plywood: { resist: 1.2, rico: 0, dust: 0xc2a77a, spark: false },
  metal: { resist: 30, rico: 0.75, dust: 0x777777, spark: true },
  sheet: { resist: 4, rico: 0.4, dust: 0x8a8a8a, spark: true },
  sandbag: { resist: 9, rico: 0, dust: 0xb49d72, spark: false },
  earth: { resist: 10, rico: 0.08, dust: 0x8c7454, spark: false },
  rock: { resist: 18, rico: 0.6, dust: 0x9a948a, spark: true },
  foliage: { resist: 0.05, rico: 0, dust: 0x506038, spark: false },
  wire: { resist: 0, rico: 0, dust: 0x777777, spark: false },
};

export interface Box {
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
  mat: Mat;
  alive: boolean;
  hp: number;
  mesh?: THREE.Object3D;
  explosive?: boolean;
}

export interface Platform { x0: number; z0: number; x1: number; z1: number; h0: number; h1: number; axis: 'x' | 'z' | 'none' }

export interface CoverPoint { x: number; z: number; y: number; nx: number; nz: number; high: boolean; taken: number }

export interface Smoke { x: number; y: number; z: number; r: number; t: number; life: number }

export interface Hit { t: number; texit: number; box: Box; nx: number; ny: number; nz: number }

export class World {
  boxes: Box[] = [];
  platforms: Platform[] = [];
  terrain: (x: number, z: number) => number = () => 0;
  blocked = new Uint8Array(MAP * MAP);
  nh = new Float32Array(MAP * MAP);
  covers: CoverPoint[] = [];
  smokes: Smoke[] = [];
  private g = new Float32Array(MAP * MAP);
  private f = new Float32Array(MAP * MAP);
  private came = new Int32Array(MAP * MAP);
  private stamp = new Int32Array(MAP * MAP);
  private closed = new Int32Array(MAP * MAP);
  private run = 0;

  height(x: number, z: number): number {
    for (let i = 0; i < this.platforms.length; i++) {
      const p = this.platforms[i];
      if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) {
        if (p.axis === 'none') return p.h0;
        const k = p.axis === 'x' ? (x - p.x0) / (p.x1 - p.x0) : (z - p.z0) / (p.z1 - p.z0);
        return p.h0 + (p.h1 - p.h0) * k;
      }
    }
    return this.terrain(x, z);
  }

  idx(x: number, z: number) {
    const i = Math.max(0, Math.min(MAP - 1, Math.floor(x + HALF)));
    const j = Math.max(0, Math.min(MAP - 1, Math.floor(z + HALF)));
    return j * MAP + i;
  }
  cx(i: number) { return (i % MAP) - HALF + 0.5; }
  cz(i: number) { return Math.floor(i / MAP) - HALF + 0.5; }

  buildNav() {
    for (let k = 0; k < MAP * MAP; k++) this.nh[k] = this.height(this.cx(k), this.cz(k));
    for (let k = 0; k < MAP * MAP; k++) this.blocked[k] = this.cellBlocked(k) ? 1 : 0;
    this.buildCovers();
  }

  private cellBlocked(k: number) {
    const x = this.cx(k), z = this.cz(k), g = this.nh[k];
    if (Math.abs(x) > HALF - 1 || Math.abs(z) > HALF - 1) return true;
    const r = 0.28;
    for (const b of this.boxes) {
      if (!b.alive || b.mat === 'foliage') continue;
      if (x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1 && b.y1 > g + 0.4 && b.y0 < g + 1.6) return true;
    }
    return false;
  }

  refreshArea(x: number, z: number, r: number) {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      const k = this.idx(x + a, z + b);
      this.blocked[k] = this.cellBlocked(k) ? 1 : 0;
    }
  }

  private buildCovers() {
    this.covers = [];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let k = 0; k < MAP * MAP; k++) {
      if (this.blocked[k]) continue;
      const x = this.cx(k), z = this.cz(k), g = this.nh[k];
      for (const [dx, dz] of dirs) {
        const px = x + dx * 0.75, pz = z + dz * 0.75;
        let top = this.height(px, pz) - g;
        for (const b of this.boxes) {
          if (!b.alive || b.mat === 'foliage' || b.mat === 'wire') continue;
          if (px >= b.x0 - 0.1 && px <= b.x1 + 0.1 && pz >= b.z0 - 0.1 && pz <= b.z1 + 0.1 && b.y0 < g + 0.5) top = Math.max(top, b.y1 - g);
        }
        if (top >= 0.65) {
          this.covers.push({ x, z, y: g, nx: dx, nz: dz, high: top >= 1.55, taken: -1 });
          break;
        }
      }
    }
  }

  walkableEdge(a: number, b: number) {
    return !this.blocked[b] && Math.abs(this.nh[a] - this.nh[b]) <= 0.72;
  }

  nearestFree(x: number, z: number): number {
    const k = this.idx(x, z);
    if (!this.blocked[k]) return k;
    for (let r = 1; r < 8; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
      const n = this.idx(x + a, z + b);
      if (!this.blocked[n]) return n;
    }
    return k;
  }

  // A* over the 1m grid; danger callback adds cost to exposed cells
  findPath(sx: number, sz: number, tx: number, tz: number, danger?: (k: number) => number): { x: number; z: number }[] {
    const start = this.nearestFree(sx, sz), goal = this.nearestFree(tx, tz);
    this.run++;
    const run = this.run;
    const open: number[] = [start];
    const { g, f, came, stamp, closed } = this;
    g[start] = 0; stamp[start] = run; came[start] = -1;
    const gx = goal % MAP, gz = Math.floor(goal / MAP);
    const h = (k: number) => {
      const dx = Math.abs((k % MAP) - gx), dz = Math.abs(Math.floor(k / MAP) - gz);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    f[start] = h(start);
    let best = start, bestH = h(start), iter = 0;
    while (open.length && iter++ < 3500) {
      // binary heap pop
      const cur = open[0];
      const last = open.pop()!;
      if (open.length) {
        open[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < open.length && f[open[l]] < f[open[m]]) m = l;
          if (r < open.length && f[open[r]] < f[open[m]]) m = r;
          if (m === i) break;
          [open[i], open[m]] = [open[m], open[i]]; i = m;
        }
      }
      if (closed[cur] === run) continue;
      closed[cur] = run;
      if (cur === goal) { best = goal; break; }
      const hc = h(cur);
      if (hc < bestH) { bestH = hc; best = cur; }
      const ci = cur % MAP, cj = Math.floor(cur / MAP);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        if (!a && !b) continue;
        const i = ci + a, j = cj + b;
        if (i < 0 || j < 0 || i >= MAP || j >= MAP) continue;
        const n = j * MAP + i;
        if (closed[n] === run || !this.walkableEdge(cur, n)) continue;
        if (a && b && (this.blocked[cj * MAP + i] || this.blocked[j * MAP + ci])) continue;
        const ng = g[cur] + (a && b ? 1.414 : 1) + (danger ? danger(n) : 0);
        if (stamp[n] !== run || ng < g[n]) {
          stamp[n] = run; g[n] = ng; f[n] = ng + h(n); came[n] = cur;
          open.push(n);
          let c = open.length - 1;
          while (c > 0) {
            const p = (c - 1) >> 1;
            if (f[open[p]] <= f[open[c]]) break;
            [open[p], open[c]] = [open[c], open[p]]; c = p;
          }
        }
      }
    }
    const path: { x: number; z: number }[] = [];
    let c = best;
    while (c !== -1 && c !== start) { path.push({ x: this.cx(c), z: this.cz(c) }); c = came[c]; }
    path.reverse();
    return path;
  }

  // Nearest box along a ray (direction normalised)
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, skip?: Box | null): Hit | null {
    let best: Box | null = null, bt = maxT, bx = 0, bAxis = 0;
    const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
    const boxes = this.boxes;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!b.alive || b === skip) continue;
      let t1 = (b.x0 - ox) * ix, t2 = (b.x1 - ox) * ix;
      let tmin = t1 < t2 ? t1 : t2, tmax = t1 < t2 ? t2 : t1, axis = 0;
      t1 = (b.y0 - oy) * iy; t2 = (b.y1 - oy) * iy;
      let lo = t1 < t2 ? t1 : t2, hi = t1 < t2 ? t2 : t1;
      if (lo > tmin) { tmin = lo; axis = 1; }
      if (hi < tmax) tmax = hi;
      if (tmax < tmin) continue;
      t1 = (b.z0 - oz) * iz; t2 = (b.z1 - oz) * iz;
      lo = t1 < t2 ? t1 : t2; hi = t1 < t2 ? t2 : t1;
      if (lo > tmin) { tmin = lo; axis = 2; }
      if (hi < tmax) tmax = hi;
      if (tmax < tmin || tmax < 0 || tmin >= bt || tmin < 0) continue;
      best = b; bt = tmin; bx = tmax; bAxis = axis;
    }
    if (!best) return null;
    return {
      t: bt, texit: bx, box: best,
      nx: bAxis === 0 ? -Math.sign(dx) : 0,
      ny: bAxis === 1 ? -Math.sign(dy) : 0,
      nz: bAxis === 2 ? -Math.sign(dz) : 0,
    };
  }

  // Visibility 0..1 between two points (0 = blocked)
  los(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return 1;
    dx /= len; dy /= len; dz /= len;
    const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
    let vis = 1;
    for (const b of this.boxes) {
      if (!b.alive || b.mat === 'wire') continue;
      const tx1 = (b.x0 - ax) * ix, tx2 = (b.x1 - ax) * ix;
      let tmin = Math.min(tx1, tx2), tmax = Math.max(tx1, tx2);
      const ty1 = (b.y0 - ay) * iy, ty2 = (b.y1 - ay) * iy;
      tmin = Math.max(tmin, Math.min(ty1, ty2)); tmax = Math.min(tmax, Math.max(ty1, ty2));
      if (tmax < tmin) continue;
      const tz1 = (b.z0 - az) * iz, tz2 = (b.z1 - az) * iz;
      tmin = Math.max(tmin, Math.min(tz1, tz2)); tmax = Math.min(tmax, Math.max(tz1, tz2));
      if (tmax < tmin || tmax < 0 || tmin > len) continue;
      if (b.mat === 'foliage') { vis *= 0.55; if (vis < 0.15) return 0; continue; }
      return 0;
    }
    const steps = Math.ceil(len / 0.8);
    for (let i = 1; i < steps; i++) {
      const t = (i / steps) * len;
      if (ay + dy * t < this.height(ax + dx * t, az + dz * t) - 0.02) return 0;
    }
    for (const s of this.smokes) {
      const px = s.x - ax, py = s.y - ay, pz = s.z - az;
      const t = Math.max(0, Math.min(len, px * dx + py * dy + pz * dz));
      const d = Math.hypot(px - dx * t, py - dy * t, pz - dz * t);
      if (d < s.r * 0.85) return 0;
    }
    return vis;
  }
}
