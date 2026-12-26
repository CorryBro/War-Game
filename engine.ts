import * as THREE from 'three';
import type { Country } from '../data/countries';
import { World, HALF, MAP } from './world';
import { buildMap, MapInfo, cutout } from './maps';
import { FX } from './fx';
import { Sound } from './audio';
import { Sim, Settings, Order, LogMsg } from './sim';
import { Soldier, J, ROLE_NAMES } from './soldier';
import { findCover, orderRescue } from './ai';

export type Pending = 'move' | 'grenade' | 'smoke' | 'ability' | 'finish' | null;

export interface SquadView {
  id: number; name: string; role: string; blood: number; ttb: number; status: string; tone: 'ok' | 'warn' | 'bad' | 'dead';
  ammo: number; reserve: number; morale: number; suppression: number; wounds: string[]; tq: string[];
  grenades: number; smokes: number; kits: number; weapon: string; alive: boolean; selected: boolean;
}

export interface Snapshot {
  time: number; paused: boolean; speed: number; squad: SquadView[]; enemyKnown: number; enemyDown: number; enemyTotal: number;
  order: Order; abilityCd: number; pending: Pending; log: LogMsg[]; winner: number; selected: number; covers: boolean;
}

export interface Report {
  winner: number; time: number; saved: number; prisoners: number; finished: number; tourniquets: number; shots: number;
  squad: { name: string; role: string; fate: string; tone: 'ok' | 'warn' | 'bad' | 'dead'; kills: number; saved: number }[];
  enemy: { dead: number; wounded: number; prisoners: number; total: number; escaped: number };
}

const _v = new THREE.Vector3();

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
  world = new World();
  sim: Sim;
  sound: Sound;
  fx: FX;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private last = performance.now();
  private sun = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  target = new THREE.Vector3(0, 0, 14);
  yaw = 0;
  pitch = 0.9;
  dist = 40;
  paused = false;
  speed = 1;
  pending: Pending = null;
  selected = new Set<number>();
  showCovers = false;
  private emitT = 0;
  private miniT = 0;
  private w = 1; private h = 1;
  private keys = new Set<string>();
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; button: number; moved: boolean }>();
  private multi = false;
  private cleanup: (() => void)[] = [];
  private fireLights: THREE.PointLight[] = [];
  private rain: THREE.LineSegments | null = null;
  private weather: string;
  private flare = { t: 14, on: 0, light: null as THREE.PointLight | null, pos: new THREE.Vector3() };
  private seen = new Set<number>();
  private miniBase: HTMLCanvasElement;
  private finishList = new Set<Soldier>();
  private marker: { x: number; z: number; t: number; color: string } | null = null;
  mini: HTMLCanvasElement | null = null;
  private night: boolean;
  private ambientDust = 0;

  constructor(
    private container: HTMLElement, private overlay: HTMLCanvasElement, public settings: Settings, public info: MapInfo,
    countries: [Country, Country], sound: Sound, private onSnap: (s: Snapshot) => void, private onEnd: (r: Report) => void,
  ) {
    const q = settings.quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: q > 0, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, [1, 1.5, 2][q]));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = q > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    container.prepend(this.renderer.domElement);
    this.ctx = overlay.getContext('2d')!;
    this.sound = sound;

    this.fx = new FX(this.world, q);
    this.fx.gore = settings.gore;
    const map = buildMap(info.id, this.world, (Math.random() * 1e9) | 0, q > 1 ? 2048 : 1024);
    this.scene.add(map.group);
    this.sim = new Sim(this.world, this.fx, sound, settings, map, countries);
    this.scene.add(this.sim.group);

    // ----- light & atmosphere
    const time = settings.time === 'auto' ? info.time : settings.time;
    this.night = time === 'night';
    this.sim.night = this.night;
    this.weather = settings.weather === 'auto' ? (info.id === 'forest' ? 'fog' : info.id === 'desert' ? 'dust' : info.id === 'industrial' ? 'rain' : 'clear') : settings.weather;
    const L = {
      day: { sun: 0xffeacb, si: 3.3, sky: 0xbcc8d2, gnd: 0x6e6252, hi: 1.9, fog: info.fogColor, exp: 1.22, dir: [28, 40, 18] },
      dawn: { sun: 0xd9d2c2, si: 2.2, sky: 0xb3c4c8, gnd: 0x58564a, hi: 2.0, fog: 0x7d8782, exp: 1.2, dir: [40, 22, 8] },
      dusk: { sun: 0xffc08c, si: 2.8, sky: 0xa4acbc, gnd: 0x504a44, hi: 1.85, fog: 0x6f665f, exp: 1.22, dir: [-40, 20, 14] },
      night: { sun: 0x8fa8d8, si: 2.1, sky: 0x6a86b8, gnd: 0x3c3a32, hi: 2.4, fog: 0x0e1522, exp: 1.6, dir: [-20, 36, -14] },
    }[time];
    this.sun.color.set(L.sun); this.sun.intensity = L.si;
    this.sun.position.set(L.dir[0], L.dir[1], L.dir[2]);
    this.sun.castShadow = q > 0;
    this.sun.shadow.mapSize.setScalar(q > 1 ? 2048 : 1024);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -34; sc.right = sc.top = 34; sc.near = 1; sc.far = 130;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.04;
    this.hemi.color.set(L.sky); this.hemi.groundColor.set(L.gnd); this.hemi.intensity = L.hi;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.renderer.toneMappingExposure = L.exp;
    let density = info.fog;
    if (this.weather === 'fog') { density = Math.max(density, 0.02); this.sim.visionMul = 0.68; }
    if (this.weather === 'dust') { density = Math.max(density, 0.011); this.sim.visionMul = 0.88; }
    if (this.weather === 'rain') { density += 0.004; this.sim.visionMul = 0.85; }
    const fogColor = this.weather === 'dust' && !this.night ? 0xa08a68 : L.fog;
    // fog is measured from the camera, so compensate for its height
    this.scene.fog = new THREE.Fog(fogColor, 30, this.weather === 'fog' ? 95 : Math.max(120, 2.2 / density));
    this.scene.background = new THREE.Color(fogColor);
    this.fx.smoke.mat.uniforms.uLight.value = this.night ? 0.35 : time === 'dusk' ? 0.8 : 1;

    for (let i = 0; i < Math.min(3, map.fires.length + 1); i++) {
      const l = new THREE.PointLight(0xff7722, map.fires[i] ? 20 : 0, 13, 1.7);
      if (map.fires[i]) l.position.copy(map.fires[i]).y += 1;
      this.fireLights.push(l);
      this.scene.add(l);
    }
    if (this.night || time === 'dusk') {
      for (const p of map.lamps.slice(0, q > 0 ? 6 : 3)) {
        const l = new THREE.PointLight(0xffb560, this.night ? 14 : 6, 11, 1.6);
        l.position.copy(p);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
        bulb.position.copy(p);
        this.scene.add(l, bulb);
      }
    }
    if (this.night) {
      this.flare.light = new THREE.PointLight(0xffe6c0, 0, 90, 1.1);
      this.scene.add(this.flare.light);
    }
    if (this.weather === 'rain') {
      const n = q > 0 ? 1400 : 500;
      const a = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        const x = Math.random() * 60 - 30, y = Math.random() * 25, z = Math.random() * 60 - 30;
        a.set([x, y, z, x + 0.05, y + 0.7, z], i * 6);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(a, 3));
      this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.28 }));
      this.rain.frustumCulled = false;
      this.scene.add(this.rain);
    }

    if (settings.mode !== 'auto') { this.sim.order[0] = 'hold'; }
    this.sim.order[1] = 'auto';
    this.target.set(map.spawnA.x * 0.8, 0, settings.mode === 'auto' ? 0 : map.spawnA.z - 7);
    if (settings.mode === 'auto') this.dist = 66;
    if (window.innerHeight < 500) this.dist *= 0.74;
    if (settings.mode === 'direct') this.selected.add(this.sim.team(0)[0].id);
    this.miniBase = this.drawMiniBase();
    sound.ambience(this.night);
    this.sim.addLog(`${countries[0].name} против: ${countries[1].name}. ${info.name}.`, 'radio');
    if (settings.mode === 'command') this.sim.addLog('Отделение ждёт приказа: «Вперёд» или коснитесь земли', 'info');
    if (settings.mode === 'direct') this.sim.addLog('Выберите бойца и коснитесь точки, куда идти', 'info');
    this.bind();
    this.resize();
    this.loop();
  }

  // ------------------------------------------------------------ input
  private bind() {
    const el = this.overlay;
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.cleanup.push(() => t.removeEventListener(k, f as EventListener, o));
    };
    on(window, 'resize', () => this.resize());
    on(el, 'contextmenu', (e) => e.preventDefault());
    on(el, 'pointerdown', (e) => {
      this.sound.init();
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY, sx: e.offsetX, sy: e.offsetY, t: performance.now(), button: e.button, moved: false });
      if (this.pointers.size > 1) this.multi = true;
    });
    on(el, 'pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const x = e.offsetX, y = e.offsetY;
      if (Math.hypot(x - p.sx, y - p.sy) > 9) p.moved = true;
      if (this.pointers.size === 1) {
        if (p.moved) {
          if (p.button === 2) { this.yaw -= (x - p.x) * 0.006; this.pitch = THREE.MathUtils.clamp(this.pitch + (y - p.y) * 0.003, 0.7, 1.12); }
          else this.pan(x - p.x, y - p.y);
        }
      } else if (this.pointers.size === 2) {
        const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)![1];
        const d0 = Math.hypot(p.x - other.x, p.y - other.y), d1 = Math.hypot(x - other.x, y - other.y);
        const a0 = Math.atan2(p.y - other.y, p.x - other.x), a1 = Math.atan2(y - other.y, x - other.x);
        if (d0 > 10 && d1 > 10) {
          this.zoom(d0 / d1);
          let da = a1 - a0;
          if (da > Math.PI) da -= Math.PI * 2;
          if (da < -Math.PI) da += Math.PI * 2;
          this.yaw += da;
        }
        this.pan((x - p.x) / 2, (y - p.y) / 2);
      }
      p.x = x; p.y = y;
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (p && !p.moved && !this.multi && e.type === 'pointerup') {
        if (p.button === 2) { this.pending = null; this.selected.clear(); }
        // a long press adds a soldier to the group (touch equivalent of Shift)
        else this.tap(p.x, p.y, e.shiftKey || performance.now() - p.t > 420);
        this.emit();
      }
      if (this.pointers.size === 0) this.multi = false;
    };
    on(el, 'pointerup', up);
    on(el, 'pointercancel', up);
    on(el, 'wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
    on(window, 'keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space') { e.preventDefault(); this.paused = !this.paused; this.emit(); }
      if (e.code === 'Escape') { this.pending = null; this.selected.clear(); this.emit(); }
      if (e.code.startsWith('Digit')) {
        const s = this.sim.team(0)[Number(e.code.slice(5)) - 1];
        if (s) this.select(s.id, e.shiftKey);
      }
      if (e.code === 'KeyG') this.setPending('grenade');
      if (e.code === 'KeyF') this.setPending('ability');
      if (e.code === 'KeyR') this.rescue();
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
  }

  private resize() {
    this.w = this.container.clientWidth || window.innerWidth;
    this.h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(this.w, this.h, false);
    const d = Math.min(window.devicePixelRatio, 2);
    this.overlay.width = this.w * d; this.overlay.height = this.h * d;
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    const scale = (this.h * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.fx.smoke.mat.uniforms.uScale.value = scale;
    this.fx.glow.mat.uniforms.uScale.value = scale;
  }

  private pan(dx: number, dy: number) {
    const k = (this.dist * 0.54) / this.h;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const fz = dy / Math.sin(this.pitch);
    this.target.x += (-dx * c - fz * s) * k;
    this.target.z += (dx * s - fz * c) * k;
  }
  zoom(f: number) { this.dist = THREE.MathUtils.clamp(this.dist * f, 16, 105); }
  rotate(a: number) { this.yaw += a; }

  private project(x: number, y: number, z: number): [number, number, boolean] {
    _v.set(x, y, z).project(this.camera);
    return [(_v.x * 0.5 + 0.5) * this.w, (-_v.y * 0.5 + 0.5) * this.h, _v.z < 1];
  }

  private groundAt(sx: number, sy: number) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1), this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    for (let t = 1; t < 300; t += 0.25) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y <= this.world.height(x, z)) return { x: THREE.MathUtils.clamp(x, -HALF + 1, HALF - 1), z: THREE.MathUtils.clamp(z, -HALF + 1, HALF - 1) };
    }
    return null;
  }

  private visibleToPlayer(s: Soldier) {
    if (s.team === 0 || !this.settings.fogOfWar || this.settings.mode === 'auto' || this.sim.winner !== -1) return true;
    const m = this.sim.intel[0].get(s.id);
    if (m && this.sim.time - m.t < 2) { this.seen.add(s.id); return true; }
    if (!s.alive && this.seen.has(s.id)) return true;
    return s.surrendered;
  }

  private pick(sx: number, sy: number) {
    let best: Soldier | null = null, bd = 34;
    for (const s of this.sim.soldiers) {
      if (s.evacuated || !this.visibleToPlayer(s)) continue;
      for (const j of [J.HEAD, J.PELVIS, J.NECK]) {
        const p = s.joints[j];
        const [x, y] = this.project(p.x, p.y, p.z);
        const d = Math.hypot(x - sx, y - sy) + (s.alive ? 0 : 14);
        if (d < bd) { bd = d; best = s; }
      }
    }
    return best;
  }

  private actors(): Soldier[] {
    const mine = this.sim.team(0).filter((s) => s.combatant);
    const sel = mine.filter((s) => this.selected.has(s.id));
    return sel.length ? sel : mine;
  }

  private tap(sx: number, sy: number, shift: boolean) {
    const sim = this.sim;
    const hit = this.pick(sx, sy);
    const ground = this.groundAt(sx, sy);
    const auto = this.settings.mode === 'auto';
    if (this.pending && !auto) {
      const p = this.pending;
      if (p === 'finish') {
        if (hit && hit.team === 1 && hit.alive) this.finishOff(hit);
        else sim.addLog('Выберите раненого противника', 'info');
      } else if (ground) {
        const x = hit ? hit.pos.x : ground.x, z = hit ? hit.pos.z : ground.z;
        if (p === 'ability') sim.useAbility(0, x, z);
        else if (p === 'move') this.moveSquad(x, z);
        else {
          const key = p === 'grenade' ? 'grenades' : 'smokes';
          const who = this.actors().filter((s) => s[key] > 0 && !s.downed && s.arms === 0 && !s.ragdoll)
            .sort((a, b) => Math.hypot(a.pos.x - x, a.pos.z - z) - Math.hypot(b.pos.x - x, b.pos.z - z))[0];
          if (who) { if (who.rescue) sim.abortRescue(who); sim.throwGrenade(who, x, z, p === 'grenade' ? 'frag' : 'smoke'); }
          else sim.addLog(p === 'grenade' ? 'Гранат нет' : 'Дымов нет', 'bad');
        }
        this.marker = { x, z, t: 1.2, color: p === 'grenade' || p === 'ability' ? '#e0522f' : '#d8d2bf' };
      }
      this.pending = null;
      return;
    }
    if (hit && hit.team === 0 && hit.alive) { this.select(hit.id, shift); return; }
    if (auto) return;
    if (hit && hit.team === 1 && hit.alive && !hit.surrendered) {
      if (hit.downed || !hit.conscious) { sim.addLog('Раненый противник почти не опасен. «Добить» — отдельный приказ.', 'info'); return; }
      for (const s of this.actors()) { s.forced = hit; if (s.rescue) sim.abortRescue(s); }
      sim.addLog('Сосредоточить огонь!', 'radio');
      this.marker = { x: hit.pos.x, z: hit.pos.z, t: 1.2, color: '#e0522f' };
      return;
    }
    if (ground && (this.selected.size || this.settings.mode === 'command')) this.moveSquad(ground.x, ground.z);
  }

  private moveSquad(x: number, z: number) {
    const sim = this.sim;
    const list = this.actors().filter((s) => !s.downed);
    if (!list.length) return;
    const cx = list.reduce((a, s) => a + s.pos.x, 0) / list.length, cz = list.reduce((a, s) => a + s.pos.z, 0) / list.length;
    const l = Math.hypot(x - cx, z - cz) || 1;
    const rx = -(z - cz) / l, rz = (x - cx) / l;
    const whole = !this.selected.size;
    if (whole) { sim.orderPoint[0] = { x, z }; if (sim.order[0] === 'retreat') sim.order[0] = 'auto'; }
    list.forEach((s, i) => {
      if (s.rescue) { if (this.selected.has(s.id)) sim.abortRescue(s); else return; }
      const off = (i - (list.length - 1) / 2) * 1.7;
      const k = this.world.nearestFree(x + rx * off, z + rz * off);
      let tx = this.world.cx(k), tz = this.world.cz(k);
      const c = findCover(sim, s, [], tx, tz, 2.6, false);
      if (c && Math.hypot(c.x - tx, c.z - tz) < 2.6) { tx = c.x; tz = c.z; c.taken = s.id; if (s.cover) s.cover.taken = -1; s.cover = null; }
      s.manual = { x: tx, z: tz };
      s.order = null;
      s.forced = null;
      s.path = []; s.pathGoal = null;
      s.thinkT = 0.05 + Math.random() * 0.3;
    });
    sim.addLog(whole ? 'Отделение, выдвигаемся на точку' : `${list.length === 1 ? list[0].name : 'Группа'}: принял, иду`, 'radio');
    this.sound.radio();
    this.marker = { x, z, t: 1.5, color: '#b9d08a' };
  }

  private finishOff(enemy: Soldier) {
    if (!enemy.downed && enemy.conscious) { this.sim.addLog('Он ещё сражается — просто прикажите открыть огонь', 'info'); return; }
    const who = this.actors().filter((s) => !s.downed && !s.noWeapon && !s.rescue)
      .sort((a, b) => a.pos.distanceTo(enemy.pos) - b.pos.distanceTo(enemy.pos))[0];
    if (!who) return;
    who.forced = enemy;
    enemy.marked = true;
    who.thinkT = 0;
    this.finishList.add(enemy);
    who.talk('...Есть.', 2);
  }

  // ------------------------------------------------------------ public commands
  select(id: number, add = false) {
    if (add) { if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id); }
    else if (this.selected.has(id) && this.selected.size === 1) this.selected.clear();
    else { this.selected.clear(); this.selected.add(id); }
    this.emit();
  }
  selectAll() { this.selected.clear(); this.emit(); }
  focus(id: number) {
    const s = this.sim.soldiers.find((q) => q.id === id);
    if (s) { this.target.x = s.pos.x; this.target.z = s.pos.z; this.dist = Math.min(this.dist, 34); }
  }
  setPending(p: Pending) { this.pending = this.pending === p ? null : p; if (p === 'ability' && this.sim.abilityCd[0] > 0) this.pending = null; this.emit(); }
  ability(needsTarget: boolean) {
    if (needsTarget) this.setPending('ability');
    else { this.sim.useAbility(0, 0, 0); this.emit(); }
  }
  setOrder(o: Order) {
    const sim = this.sim;
    const sel = this.actors();
    const whole = !this.selected.size;
    if (whole) { sim.order[0] = o; sim.orderPoint[0] = null; }
    for (const s of sel) {
      s.order = whole ? null : o;
      s.manual = null; s.forced = null; s.path = []; s.pathGoal = null;
      if (o === 'hold' || o === 'suppress') s.manual = { x: s.pos.x, z: s.pos.z };
      if (s.cover) s.cover.taken = -1;
      s.cover = null;
      if (s.rescue && o !== 'retreat') sim.abortRescue(s);
      s.thinkT = Math.random() * 0.3;
    }
    if (whole) for (const s of sim.team(0)) s.order = null;
    const names: Record<Order, string> = { auto: 'Действуйте по обстановке', advance: 'Вперёд!', hold: 'Держать позиции', cover: 'В укрытия!', flank: 'Обходим с фланга', retreat: 'Отходим! Раненых забираем!', suppress: 'Огонь на подавление!' };
    sim.addLog(names[o], 'radio');
    this.sound.radio();
    this.emit();
  }
  rescue() {
    const sim = this.sim;
    const mine = sim.team(0);
    const casualties = mine.filter((p) => p.alive && !p.evacuated && (p.needsAid || p.downed) && !p.carriedBy && !mine.some((s) => s.rescue?.patient === p))
      .sort((a, b) => a.timeToBleed - b.timeToBleed);
    if (!casualties.length) { sim.addLog('Некого спасать — или уже помогают', 'info'); this.emit(); return; }
    const helpers = this.actors().filter((s) => !s.downed && !s.rescue && s.arms < 2 && s.legs === 0);
    for (const p of casualties) {
      let best: Soldier | null = null, bd = 1e9;
      for (const s of helpers) {
        if (s === p || s.rescue) continue;
        const d = s.pos.distanceTo(p.pos) - (s.role === 'medic' ? 8 : 0);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) orderRescue(sim, best, p);
    }
    this.sound.radio();
    this.emit();
  }
  toggleCovers() { this.showCovers = !this.showCovers; this.emit(); }
  setSpeed(v: number) { this.speed = v; this.paused = false; this.emit(); }
  togglePause() { this.paused = !this.paused; this.emit(); }
  miniTap(u: number, v: number) { this.target.x = u * MAP - HALF; this.target.z = v * MAP - HALF; }

  // ------------------------------------------------------------ loop
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const real = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const k = this.keys;
    const mv = real * this.h * 0.9;
    if (k.has('KeyW') || k.has('ArrowUp')) this.pan(0, mv);
    if (k.has('KeyS') || k.has('ArrowDown')) this.pan(0, -mv);
    if (k.has('KeyA') || k.has('ArrowLeft')) this.pan(mv, 0);
    if (k.has('KeyD') || k.has('ArrowRight')) this.pan(-mv, 0);
    if (k.has('KeyQ')) this.yaw -= real * 1.6;
    if (k.has('KeyE')) this.yaw += real * 1.6;

    const dt = this.paused ? 0 : real * this.speed;
    if (dt > 0) {
      const steps = Math.ceil(dt / 0.034);
      for (let i = 0; i < steps; i++) this.sim.update(dt / steps);
      this.atmosphere(dt);
      this.fx.update(dt);
      this.checkFinish();
      for (const s of this.sim.team(0)) if (s.manual && s.forced && !s.forced.alive) s.forced = null;
    }
    this.updateCamera();
    for (const s of this.sim.soldiers) s.visual.root.visible = !s.evacuated && this.visibleToPlayer(s);
    let n = 0;
    for (const s of this.sim.soldiers) {
      if (n >= 24 || !s.alive || !s.visual.root.visible) continue;
      s.chest(cutout.uS.value[n++]);
    }
    cutout.uN.value = n;
    this.renderer.render(this.scene, this.camera);
    this.drawOverlay(real);
    this.miniT -= real;
    if (this.miniT <= 0) { this.miniT = 0.12; this.drawMini(); }
    this.emitT -= real;
    if (this.emitT <= 0) { this.emitT = 0.2; this.emit(); }

    const down = this.sim.team(0).some((s) => s.alive && !s.evacuated && s.timeToBleed < 25);
    this.sound.listener = { x: this.target.x, z: this.target.z, yaw: this.yaw, dist: this.dist };
    const loud = this.sim.projectiles.length > 0;
    this.sound.update(dt, !loud, down && dt > 0);
    if (this.sim.winner !== -1 && !this.ended) {
      this.ended = true;
      this.onEnd(this.report());
    }
  };
  private ended = false;

  private checkFinish() {
    for (const e of this.finishList) {
      if (e.alive) continue;
      this.finishList.delete(e);
      this.sim.stats[0].finished++;
      this.sim.addLog('Раненый добит. В отделении тяжёлое молчание.', 'bad');
      for (const s of this.sim.team(0)) { s.morale -= 18; if (s.forced === e) s.forced = null; if (s.alive && Math.random() < 0.3) s.talk('Зачем...', 3); }
    }
  }

  private atmosphere(dt: number) {
    const fx = this.fx, map = this.sim.map;
    map.fires.forEach((f, i) => {
      if (Math.random() < dt * 14) fx.puff('glow', f.x, f.y, f.z, Math.random() < 0.5 ? 0xff6a10 : 0xffa030, { size: 0.55, grow: -0.4, life: 0.55, a: 0.85, spd: 0.2, up: 1.3, jitter: 0.9 });
      if (Math.random() < dt * 5) fx.puff('smoke', f.x, f.y + 0.7, f.z, 0x1c1a18, { size: 1, grow: 0.8, life: 4.5, a: 0.5, up: 1.2, spd: 0.25, drag: 0.3, vx: 0.5, jitter: 0.5 });
      const light = this.fireLights[i];
      if (light) { light.position.set(f.x, f.y + 1, f.z); light.intensity = 16 + Math.random() * 10; }
    });
    this.ambientDust -= dt;
    if (this.ambientDust <= 0) {
      const dust = this.weather === 'dust';
      this.ambientDust = dust ? 0.05 : 0.25;
      const x = this.target.x + Math.random() * 50 - 25, z = this.target.z + Math.random() * 40 - 20;
      const y = this.world.height(x, z);
      if (this.weather === 'fog') fx.puff('smoke', x, y + 0.5, z, 0xaab2ae, { size: 4.5, grow: 0.3, life: 8, a: 0.09, spd: 0.25, up: 0, drag: 0.1 });
      else if (dust) fx.puff('smoke', x, y + 0.3 + Math.random(), z, 0xc0a577, { size: 2, grow: 0.5, life: 3, a: 0.16, spd: 0.3, vx: 4, drag: 0.1 });
      else fx.puff('smoke', x, y + 0.2 + Math.random() * 2, z, 0xc8beac, { size: 0.05, grow: 0, life: 4, a: 0.5, spd: 0.2, vx: 0.4, drag: 0.1 });
    }
    if (this.rain) {
      const a = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      const arr = a.array as Float32Array;
      for (let i = 0; i < arr.length; i += 6) {
        arr[i + 1] -= dt * 26; arr[i + 4] -= dt * 26;
        if (arr[i + 1] < -1) { arr[i + 1] += 25; arr[i + 4] += 25; }
      }
      a.needsUpdate = true;
      this.rain.position.set(this.target.x, 0, this.target.z);
    }
    const f = this.flare;
    if (f.light) {
      f.t -= dt;
      if (f.t <= 0) {
        f.t = 28 + Math.random() * 20; f.on = 11;
        f.pos.set(Math.random() * 30 - 15, 22, Math.random() * 30 - 15);
        this.sim.addLog('Осветительная ракета!', 'info');
      }
      if (f.on > 0) {
        f.on -= dt;
        f.pos.y -= dt * 1.1; f.pos.x += dt * 0.6;
        f.light.position.copy(f.pos);
        f.light.intensity = Math.min(1, f.on) * (260 + Math.random() * 40);
        fx.puff('glow', f.pos.x, f.pos.y, f.pos.z, 0xfff0d0, { size: 1.2, life: 0.08, a: 1, spd: 0 });
        if (Math.random() < dt * 12) fx.puff('smoke', f.pos.x, f.pos.y, f.pos.z, 0x999999, { size: 0.4, grow: 0.7, life: 3, a: 0.3, up: 0.5 });
        this.sim.visionMul = f.on > 0 ? 1.55 : 1;
      } else f.light.intensity = 0;
    }
  }

  private updateCamera() {
    const t = this.target;
    t.x = THREE.MathUtils.clamp(t.x, -HALF, HALF);
    t.z = THREE.MathUtils.clamp(t.z, -HALF, HALF);
    t.y += (this.world.terrain(t.x, t.z) * 0.5 - t.y) * 0.1;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const sh = this.fx.shake * this.fx.shake * 0.7;
    const ox = (Math.random() - 0.5) * sh, oz = (Math.random() - 0.5) * sh;
    this.camera.position.set(t.x + Math.sin(this.yaw) * cp * this.dist + ox, t.y + sp * this.dist, t.z + Math.cos(this.yaw) * cp * this.dist + oz);
    this.camera.lookAt(t.x + ox, t.y, t.z + oz);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = this.dist * (this.weather === 'fog' ? 0.55 : 0.85);
    fog.far = this.dist + (this.weather === 'fog' ? 62 : this.weather === 'dust' ? 100 : 140);
    this.sun.target.position.set(t.x, 0, t.z);
    this.sunDir ||= this.sun.position.clone().normalize();
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 55);
  }
  private sunDir: THREE.Vector3 | null = null;

  // ------------------------------------------------------------ 2D overlay
  private ring(x: number, z: number, r: number, color: string, width = 2, dash: number[] = []) {
    const g = this.ctx;
    g.beginPath();
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const [sx, sy] = this.project(px, this.world.height(x, z) + 0.05, pz);
      if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy);
    }
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.setLineDash([]);
  }

  private drawOverlay(dt: number) {
    const g = this.ctx;
    g.clearRect(0, 0, this.w, this.h);
    this.camera.updateMatrixWorld();
    const sim = this.sim;
    const small = this.h < 500;
    g.textAlign = 'center';

    if (this.showCovers || this.pending === 'move') {
      for (const c of this.world.covers) {
        if (Math.hypot(c.x - this.target.x, c.z - this.target.z) > this.dist * 0.32) continue;
        const [x, y, ok] = this.project(c.x, c.y + 0.1, c.z);
        if (!ok) continue;
        g.fillStyle = c.high ? 'rgba(150,190,210,0.75)' : 'rgba(200,190,140,0.6)';
        g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y - 4); g.lineTo(x + 4, y); g.lineTo(x, y + 5); g.lineTo(x - 4, y); g.closePath(); g.fill();
      }
    }
    for (const s of sim.strikes) if (s.team === 0 || s.t < 1.2) this.ring(s.x, s.z, 4, s.team === 0 ? 'rgba(230,170,60,0.8)' : 'rgba(230,60,40,0.9)', 1.5, [6, 6]);
    for (const gr of sim.grenades) if (gr.kind === 'frag') this.ring(gr.p.x, gr.p.z, 1.2 + (gr.fuse % 0.4), 'rgba(240,80,40,0.8)', 1.5);
    if (this.marker) {
      this.marker.t -= dt;
      this.ring(this.marker.x, this.marker.z, 0.5 + (this.marker.t % 0.5), this.marker.color, 2);
      if (this.marker.t <= 0) this.marker = null;
    }
    if (sim.orderPoint[0]) this.ring(sim.orderPoint[0].x, sim.orderPoint[0].z, 1.4, 'rgba(185,208,138,0.5)', 1.5, [5, 5]);

    for (const s of sim.soldiers) {
      if (s.evacuated || !this.visibleToPlayer(s)) continue;
      const head = s.joints[J.HEAD];
      const [x, y, ok] = this.project(head.x, head.y + 0.42, head.z);
      if (!ok || x < -60 || x > this.w + 60 || y < -40 || y > this.h + 40) continue;
      const mine = s.team === 0;
      const sel = this.selected.has(s.id);
      if (sel) {
        this.ring(s.pos.x, s.pos.z, 0.75, '#e8e2c8', 2);
        if (s.manual && Math.hypot(s.manual.x - s.pos.x, s.manual.z - s.pos.z) > 1.2) {
          const [tx, ty] = this.project(s.manual.x, this.world.height(s.manual.x, s.manual.z), s.manual.z);
          const [px, py] = this.project(s.pos.x, s.pos.y, s.pos.z);
          g.strokeStyle = 'rgba(232,226,200,0.55)'; g.setLineDash([4, 5]); g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(px, py); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]);
          this.ring(s.manual.x, s.manual.z, 0.4, 'rgba(232,226,200,0.7)', 1.5);
        }
      }
      if (mine && s.rescue) {
        const p = s.rescue.patient;
        if (s.rescue.phase === 'approach') {
          const [px, py] = this.project(p.pos.x, p.pos.y + 0.3, p.pos.z);
          const [qx, qy] = this.project(s.pos.x, s.pos.y + 1, s.pos.z);
          g.strokeStyle = 'rgba(130,200,160,0.7)'; g.setLineDash([3, 4]); g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(qx, qy); g.lineTo(px, py); g.stroke(); g.setLineDash([]);
        }
        if (s.rescue.phase === 'treat') {
          g.strokeStyle = '#8ecf9e'; g.lineWidth = 3;
          g.beginPath(); g.arc(x, y - 18, 7, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * s.rescue.t) / 3.6); g.stroke();
        }
      }
      if (!s.alive) {
        if (mine) { g.fillStyle = 'rgba(200,200,190,0.55)'; g.font = '12px sans-serif'; g.fillText(`✝ ${s.name}`, x, y + 10); }
        continue;
      }
      if (mine) {
        const bw = small ? 22 : 30;
        g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x - bw / 2 - 1, y - 1, bw + 2, 5);
        g.fillStyle = s.blood > 70 ? '#9bbd7a' : s.blood > 42 ? '#d2a13c' : '#c23a2b';
        g.fillRect(x - bw / 2, y, (bw * Math.max(0, s.blood)) / 100, 3);
        if (sel || this.dist < 50) {
          g.font = `600 ${small ? 9 : 11}px sans-serif`;
          g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillText(s.name, x + 1, y - 3);
          g.fillStyle = sel ? '#fff6d0' : '#d8e2c4'; g.fillText(s.name, x, y - 4);
        }
        if (s.role === 'medic') { g.fillStyle = '#d8d2c4'; g.fillRect(x + bw / 2 + 3, y - 3, 9, 9); g.fillStyle = '#a0201a'; g.fillRect(x + bw / 2 + 6.5, y - 2, 2, 7); g.fillRect(x + bw / 2 + 4, y + 0.5, 7, 2); }
      } else if (!s.surrendered) {
        g.fillStyle = s.downed ? 'rgba(160,110,100,0.8)' : '#d9432f';
        g.beginPath(); g.moveTo(x - 5, y - 4); g.lineTo(x + 5, y - 4); g.lineTo(x, y + 3); g.fill();
      }
      const ttb = s.timeToBleed;
      if (ttb < 120 && (mine || this.dist < 40)) {
        const urgent = ttb < 20;
        const label = `🩸 ${Math.ceil(ttb / this.settings.bleed / 0.75)}с`;
        g.font = `bold ${small ? 10 : 12}px sans-serif`;
        const tw = g.measureText(label).width + 8;
        g.fillStyle = urgent && Math.floor(sim.time * 3) % 2 ? 'rgba(170,20,10,0.95)' : 'rgba(60,8,4,0.85)';
        g.fillRect(x - tw / 2, y + 6, tw, 15);
        g.fillStyle = '#ffd9d0'; g.fillText(label, x, y + 18);
      }
      if (s.sayT > 0 && s.say) {
        g.font = `600 ${small ? 10 : 12}px sans-serif`;
        const tw = g.measureText(s.say).width + 10;
        g.globalAlpha = Math.min(1, s.sayT * 2);
        g.fillStyle = 'rgba(14,13,10,0.8)';
        g.fillRect(x - tw / 2, y - 31, tw, 16);
        g.fillStyle = mine ? '#e9e4d2' : '#f0b7a8';
        g.fillText(s.say, x, y - 19);
        g.globalAlpha = 1;
      }
    }
  }

  // ------------------------------------------------------------ minimap
  private drawMiniBase() {
    const c = document.createElement('canvas');
    c.width = c.height = 144;
    const g = c.getContext('2d')!;
    for (let k = 0; k < MAP * MAP; k++) {
      const h = this.world.nh[k];
      const v = Math.max(20, Math.min(110, 52 + h * 11));
      g.fillStyle = `rgb(${v},${v - 3},${v - 12})`;
      g.fillRect((k % MAP) * 2, Math.floor(k / MAP) * 2, 2, 2);
    }
    for (const b of this.world.boxes) {
      if (!b.alive) continue;
      g.fillStyle = b.mat === 'foliage' ? '#3f5a34' : b.mat === 'wood' && b.y1 - b.y0 > 3 ? '#33482a' : b.mat === 'wire' ? '#777' : '#aaa393';
      g.fillRect((b.x0 + HALF) * 2, (b.z0 + HALF) * 2, Math.max(1, (b.x1 - b.x0) * 2), Math.max(1, (b.z1 - b.z0) * 2));
    }
    return c;
  }

  private drawMini() {
    const c = this.mini;
    if (!c) return;
    const g = c.getContext('2d')!;
    const S = c.width, k = S / MAP;
    g.drawImage(this.miniBase, 0, 0, S, S);
    const px = (v: number) => (v + HALF) * k;
    for (const s of this.world.smokes) { g.fillStyle = 'rgba(220,220,215,0.45)'; g.beginPath(); g.arc(px(s.x), px(s.z), s.r * k, 0, 7); g.fill(); }
    for (const f of this.sim.map.fires) { g.fillStyle = '#ff8a20'; g.fillRect(px(f.x) - 2, px(f.z) - 2, 4, 4); }
    if (this.settings.fogOfWar && this.settings.mode !== 'auto') {
      for (const [, m] of this.sim.intel[0]) {
        const age = this.sim.time - m.t;
        if (age > 2 && age < 15) { g.strokeStyle = `rgba(230,80,60,${1 - age / 15})`; g.lineWidth = 1.5; g.strokeRect(px(m.x) - 2.5, px(m.z) - 2.5, 5, 5); }
      }
    }
    for (const s of this.sim.soldiers) {
      if (s.evacuated || !this.visibleToPlayer(s)) continue;
      g.fillStyle = !s.alive ? '#222' : s.team === 0 ? (s.downed ? '#e0a030' : '#a9e08a') : '#e8422c';
      g.beginPath(); g.arc(px(s.pos.x), px(s.pos.z), this.selected.has(s.id) ? 4 : 2.6, 0, 7); g.fill();
    }
    for (const d of this.sim.drones) { g.fillStyle = '#fff'; g.fillRect(px(d.mesh.position.x) - 2, px(d.mesh.position.z) - 2, 4, 4); }
    // camera footprint
    g.save();
    g.translate(px(this.target.x), px(this.target.z));
    g.rotate(-this.yaw);
    const w = this.dist * 0.27 * this.camera.aspect * k, h = this.dist * 0.34 * k;
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1;
    g.strokeRect(-w, -h, w * 2, h * 2);
    g.restore();
  }

  // ------------------------------------------------------------ UI data
  private status(s: Soldier): [string, SquadView['tone']] {
    if (!s.alive) return [`Погиб: ${s.fate}`, 'dead'];
    if (s.evacuated) return ['Эвакуирован', 'ok'];
    if (s.surrendered) return ['В плену', 'bad'];
    if (s.carriedBy) return ['Его несут', 'warn'];
    if (!s.conscious) return [s.stabilized ? 'Без сознания (стабилен)' : 'Без сознания', 'bad'];
    if (s.ragdoll) return ['Сбит с ног', 'warn'];
    if (s.rescue) return [s.rescue.phase === 'move' ? `Тащит: ${s.rescue.patient.name}` : s.rescue.phase === 'treat' ? `Перевязывает` : `Бежит к: ${s.rescue.patient.name}`, 'warn'];
    if (s.selfAidT > 0) return ['Накладывает жгут', 'warn'];
    if (s.downed) return [s.stabilized ? 'Лежит, стабилен' : 'Тяжело ранен', 'bad'];
    if (s.reloadT > 0) return ['Перезарядка', s.wounded ? 'warn' : 'ok'];
    if (s.suppression > 0.7) return ['Подавлен', 'warn'];
    if (s.wounded) return [s.legs ? 'Хромает' : s.noWeapon ? 'Без оружия' : 'Ранен', 'warn'];
    if (s.aiming) return ['Ведёт огонь', 'ok'];
    if (s.path.length) return ['Перемещается', 'ok'];
    if (s.cover) return ['В укрытии', 'ok'];
    return ['Готов', 'ok'];
  }

  emit() {
    const sim = this.sim;
    for (const id of this.selected) if (!sim.soldiers.some((s) => s.id === id && s.alive && !s.evacuated && !s.surrendered)) this.selected.delete(id);
    const limbs: Record<string, string> = { legL: 'Л.нога', legR: 'П.нога', armL: 'Л.рука', armR: 'П.рука', torso: 'Корпус' };
    const squad: SquadView[] = sim.team(0).map((s) => {
      const [status, tone] = this.status(s);
      const keys = Object.keys(limbs) as (keyof typeof s.wounds)[];
      return {
        id: s.id, name: s.name, role: ROLE_NAMES[s.role], blood: Math.max(0, s.blood), ttb: s.alive && !s.evacuated ? s.timeToBleed / this.settings.bleed / 0.75 : Infinity,
        status, tone, ammo: s.ammo, reserve: s.usingPistol ? 0 : s.reserve, morale: s.morale, suppression: s.suppression,
        wounds: keys.filter((l) => s.wounds[l] > 0).map((l) => limbs[l]), tq: keys.filter((l) => s.tq[l]).map((l) => limbs[l]),
        grenades: s.grenades, smokes: s.smokes, kits: s.kits, weapon: s.noWeapon ? '—' : (s.usingPistol ? s.country.pistol : s.weapon).name,
        alive: s.alive, selected: this.selected.has(s.id),
      };
    });
    const foes = sim.team(1);
    this.onSnap({
      time: sim.time, paused: this.paused, speed: this.speed, squad,
      enemyKnown: foes.filter((f) => f.alive && this.visibleToPlayer(f) && !f.downed && !f.surrendered && !f.evacuated).length,
      enemyDown: foes.filter((f) => (!f.alive || f.downed || f.surrendered) && this.visibleToPlayer(f)).length,
      enemyTotal: foes.length,
      order: sim.order[0], abilityCd: sim.abilityCd[0], pending: this.pending, log: sim.log.slice(-6), winner: sim.winner, selected: this.selected.size, covers: this.showCovers,
    });
  }

  report(): Report {
    const sim = this.sim;
    const st = sim.stats[0];
    const foes = sim.team(1);
    return {
      winner: sim.winner, time: sim.time, saved: st.saved, prisoners: st.prisoners, finished: st.finished, tourniquets: st.tourniquets, shots: st.shots,
      squad: sim.team(0).map((s) => {
        let fate = 'Жив и цел', tone: SquadView['tone'] = 'ok';
        if (!s.alive) { fate = `Погиб — ${s.fate}`; tone = 'dead'; }
        else if (s.surrendered) { fate = 'Попал в плен'; tone = 'bad'; }
        else if (s.evacuated) fate = s.wounded ? 'Эвакуирован раненым' : 'Вышел из боя';
        else if (s.downed) { fate = s.stabilized || sim.winner === 0 ? 'Тяжело ранен, выживет' : 'Тяжело ранен, судьба неизвестна'; tone = 'bad'; }
        else if (s.wounded) { fate = s.fractured ? 'Ранен, перелом' : 'Ранен, выживет'; tone = 'warn'; }
        return { name: s.name, role: ROLE_NAMES[s.role], fate, tone, kills: s.kills, saved: s.saved };
      }),
      enemy: {
        dead: foes.filter((f) => !f.alive).length,
        wounded: foes.filter((f) => f.alive && f.wounded && !f.surrendered).length,
        prisoners: foes.filter((f) => f.surrendered).length,
        escaped: foes.filter((f) => f.evacuated).length,
        total: foes.length,
      },
    };
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    this.sound.stopAmbience();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry && m.parent === this.sim.map.group) m.geometry.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
