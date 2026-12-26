import * as THREE from 'three';
import type { Country, FlagSpec } from '../data/countries';

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function noise(g: CanvasRenderingContext2D, w: number, h: number, count: number, r: () => number, colors: string[], s0: number, s1: number, alpha = 0.5) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[(r() * colors.length) | 0];
    g.globalAlpha = alpha * (0.4 + r() * 0.6);
    const s = s0 + r() * (s1 - s0);
    g.fillRect(r() * w, r() * h, s, s * (0.5 + r()));
  }
  g.globalAlpha = 1;
}

export function blob(g: CanvasRenderingContext2D, x: number, y: number, rad: number, color: string, alpha: number) {
  const gr = g.createRadialGradient(x, y, 0, x, y, rad);
  gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = alpha; g.fillStyle = gr;
  g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  g.globalAlpha = 1;
}

const matCache: Record<string, THREE.CanvasTexture> = {};
export function surfaceTexture(kind: string): THREE.CanvasTexture {
  if (matCache[kind]) return matCache[kind];
  const [c, g] = canvas(256, 256);
  const r = rng(kind.length * 977 + kind.charCodeAt(0) * 31);
  g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, 256, 256);
  noise(g, 256, 256, 2500, r, ['#fff', '#888', '#aaa', '#666'], 1, 4, 0.45);
  for (let i = 0; i < 14; i++) blob(g, r() * 256, r() * 256, 20 + r() * 50, '#333', 0.25);
  if (kind === 'brick') {
    g.strokeStyle = '#8f8a82'; g.lineWidth = 4;
    for (let y = 0; y <= 256; y += 32) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
      for (let x = (y / 32) % 2 ? 32 : 0; x <= 256; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); }
    }
  } else if (kind === 'wood') {
    for (let x = 0; x < 256; x += 32) {
      g.fillStyle = 'rgba(40,25,10,0.5)'; g.fillRect(x, 0, 2, 256);
      for (let i = 0; i < 12; i++) { g.fillStyle = 'rgba(60,40,20,0.2)'; g.fillRect(x + r() * 30, r() * 256, 1, 30 + r() * 90); }
    }
  } else if (kind === 'metal') {
    for (let x = 0; x < 256; x += 16) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 5, 256); g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x + 7, 0, 3, 256); }
    for (let i = 0; i < 30; i++) blob(g, r() * 256, r() * 256, 4 + r() * 18, '#7a4a2a', 0.45);
  } else if (kind === 'concrete') {
    g.strokeStyle = 'rgba(30,30,30,0.5)'; g.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      let x = r() * 256, y = r() * 256;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 8; j++) { x += r() * 30 - 15; y += r() * 30 - 10; g.lineTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(20,18,16,0.55)'; g.beginPath(); g.arc(r() * 256, r() * 256, 1 + r() * 2.5, 0, 7); g.fill(); }
  } else if (kind === 'rock') {
    for (let i = 0; i < 50; i++) blob(g, r() * 256, r() * 256, 10 + r() * 30, r() > 0.5 ? '#fff' : '#222', 0.4);
  } else if (kind === 'sandbag') {
    for (let y = 0; y < 256; y += 6) { g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(0, y, 256, 2); }
    for (let x = 0; x < 256; x += 6) { g.fillStyle = 'rgba(0,0,0,0.1)'; g.fillRect(x, 0, 2, 256); }
  }
  const t = tex(c);
  matCache[kind] = t;
  return t;
}

const camoCache: Record<string, THREE.CanvasTexture> = {};
export function camoTexture(cn: Country): THREE.CanvasTexture {
  if (camoCache[cn.id]) return camoCache[cn.id];
  const [c, g] = canvas(128, 128);
  const r = rng(cn.id.charCodeAt(0) * 131 + cn.id.charCodeAt(1));
  const [a, b, d, e] = cn.colors;
  g.fillStyle = a; g.fillRect(0, 0, 128, 128);
  const patch = (color: string, x: number, y: number, s: number, stretch = 1) => {
    g.fillStyle = color;
    for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) {
      g.beginPath();
      g.ellipse(x + ox, y + oy, s * stretch, s * (0.5 + (s % 3) * 0.2), (x % 7) * 0.4, 0, 7);
      g.fill();
    }
  };
  const many = (col: string, n: number, s0: number, s1: number, st = 1) => { for (let i = 0; i < n; i++) patch(col, r() * 128, r() * 128, s0 + r() * (s1 - s0), st); };
  switch (cn.camo) {
    case 'digital': case 'm05': {
      const px = cn.camo === 'm05' ? 6 : 4;
      for (const [col, n] of [[b, 55], [d, 40], [e, 25]] as const) for (let i = 0; i < n; i++) {
        let x = ((r() * 128) / px | 0) * px, y = ((r() * 128) / px | 0) * px;
        g.fillStyle = col;
        for (let j = 0; j < 7; j++) { g.fillRect(x, y, px * 2, px); x += ((r() * 3 | 0) - 1) * px; y += ((r() * 3 | 0) - 1) * px; }
      }
      break;
    }
    case 'flecktarn': many(b, 160, 2, 5); many(d, 120, 2, 4); many(e, 110, 1.5, 4); break;
    case 'multicam': many(b, 40, 6, 14, 1.7); many(d, 35, 4, 10, 1.5); many(e, 45, 1.5, 4); many(d, 60, 1, 2); break;
    case 'woodland': many(b, 26, 9, 18, 1.4); many(d, 20, 7, 14, 1.4); many(e, 24, 4, 11, 1.6); break;
    case 'dpm': many(b, 30, 7, 15, 1.8); many(d, 22, 5, 12, 2); many(e, 28, 3, 8, 2); break;
    case 'tiger': many(b, 34, 3, 6, 4.5); many(e, 30, 2, 4, 5); many(d, 14, 3, 5, 3); break;
    case 'desert': many(b, 20, 10, 20, 1.6); many(d, 20, 6, 14, 1.4); many(e, 30, 1.5, 3); break;
    case 'splinter': {
      for (const col of [b, d, e]) for (let i = 0; i < 18; i++) {
        const x = r() * 128, y = r() * 128;
        g.fillStyle = col; g.beginPath(); g.moveTo(x, y);
        g.lineTo(x + r() * 34 - 8, y + r() * 14 - 7); g.lineTo(x + r() * 24 - 12, y + r() * 30 - 8); g.fill();
      }
      break;
    }
    case 'solid': many(b, 18, 8, 16); many(d, 14, 6, 12); break;
  }
  noise(g, 128, 128, 900, r, ['#000', '#fff', '#554'], 1, 2, 0.13);
  // fabric folds and grime
  for (let i = 0; i < 10; i++) blob(g, r() * 128, r() * 128, 10 + r() * 22, '#140f08', 0.3);
  const t = tex(c);
  camoCache[cn.id] = t;
  return t;
}

export function drawFlag(g: CanvasRenderingContext2D, f: FlagSpec, w: number, h: number) {
  const fill = (c: string, x = 0, y = 0, ww = w, hh = h) => { g.fillStyle = c; g.fillRect(x, y, ww, hh); };
  const circle = (c: string, x: number, y: number, rad: number) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill(); };
  const star = (c: string, x: number, y: number, rad: number, pts = 5) => {
    g.fillStyle = c; g.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = (i * Math.PI) / pts - Math.PI / 2, rr = i % 2 ? rad * 0.42 : rad;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.fill();
  };
  const crescent = (c: string, bg: string, x: number, y: number, rad: number) => { circle(c, x, y, rad); circle(bg, x + rad * 0.3, y, rad * 0.8); };
  const line = (c: string, lw: number, pts: number[]) => {
    g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.stroke();
  };
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip();
  const jack = (ww: number, hh: number) => {
    fill('#012169', 0, 0, ww, hh);
    g.save(); g.beginPath(); g.rect(0, 0, ww, hh); g.clip();
    line('#fff', hh * 0.2, [0, 0, ww, hh]); line('#fff', hh * 0.2, [ww, 0, 0, hh]);
    line('#c8102e', hh * 0.08, [0, 0, ww, hh]); line('#c8102e', hh * 0.08, [ww, 0, 0, hh]);
    fill('#fff', ww * 0.4, 0, ww * 0.2, hh); fill('#fff', 0, hh * 0.33, ww, hh * 0.34);
    fill('#c8102e', ww * 0.44, 0, ww * 0.12, hh); fill('#c8102e', 0, hh * 0.4, ww, hh * 0.2);
    g.restore();
  };
  switch (f.t) {
    case 'h': f.c.forEach((c, i) => fill(c, 0, (h / f.c.length) * i, w, h / f.c.length + 1)); break;
    case 'v': f.c.forEach((c, i) => fill(c, (w / f.c.length) * i, 0, w / f.c.length + 1)); break;
    case 'nordic': fill(f.bg); fill(f.c, w * 0.28, 0, w * 0.16, h); fill(f.c, 0, h * 0.38, w, h * 0.24); break;
    case 'us': fill('#fff'); for (let i = 0; i < 13; i += 2) fill('#b22234', 0, (h / 13) * i, w, h / 13);
      fill('#3c3b6e', 0, 0, w * 0.45, h * 0.54);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) circle('#fff', w * 0.05 + x * w * 0.085, h * 0.08 + y * h * 0.125, h * 0.025); break;
    case 'uk': jack(w, h); break;
    case 'il': fill('#fff'); fill('#0038b8', 0, h * 0.12, w, h * 0.13); fill('#0038b8', 0, h * 0.75, w, h * 0.13);
      for (const s of [1, -1]) line('#0038b8', h * 0.05, [w / 2, h / 2 - s * h * 0.2, w / 2 + h * 0.18, h / 2 + s * h * 0.1, w / 2 - h * 0.18, h / 2 + s * h * 0.1, w / 2, h / 2 - s * h * 0.2]); break;
    case 'cn': fill('#de2910'); star('#ffde00', w * 0.2, h * 0.3, h * 0.2); for (const [x, y] of [[0.38, 0.12], [0.45, 0.24], [0.45, 0.4], [0.38, 0.52]]) star('#ffde00', w * x, h * y, h * 0.07); break;
    case 'kp': fill('#024fa2'); fill('#fff', 0, h * 0.17, w, h * 0.66); fill('#ed1c27', 0, h * 0.22, w, h * 0.56); circle('#fff', w * 0.33, h / 2, h * 0.2); star('#ed1c27', w * 0.33, h / 2, h * 0.19); break;
    case 'pk': fill('#01411c'); fill('#fff', 0, 0, w * 0.25, h); crescent('#fff', '#01411c', w * 0.6, h / 2, h * 0.26); star('#fff', w * 0.72, h * 0.32, h * 0.09); break;
    case 'in': fill('#ff9933', 0, 0, w, h / 3); fill('#fff', 0, h / 3, w, h / 3); fill('#138808', 0, (h * 2) / 3, w, h / 3 + 1); g.strokeStyle = '#000080'; g.lineWidth = h * 0.04; g.beginPath(); g.arc(w / 2, h / 2, h * 0.13, 0, 7); g.stroke(); break;
    case 'br': fill('#009c3b'); g.fillStyle = '#ffdf00'; g.beginPath(); g.moveTo(w * 0.08, h / 2); g.lineTo(w / 2, h * 0.1); g.lineTo(w * 0.92, h / 2); g.lineTo(w / 2, h * 0.9); g.fill(); circle('#002776', w / 2, h / 2, h * 0.22); break;
    case 'tr': fill('#e30a17'); crescent('#fff', '#e30a17', w * 0.38, h / 2, h * 0.27); star('#fff', w * 0.6, h / 2, h * 0.14); break;
    case 'ir': fill('#239f40', 0, 0, w, h / 3); fill('#fff', 0, h / 3, w, h / 3); fill('#da0000', 0, (h * 2) / 3, w, h / 3 + 1); circle('#da0000', w / 2, h / 2, h * 0.1); break;
    case 'sy': fill('#007a3d', 0, 0, w, h / 3); fill('#fff', 0, h / 3, w, h / 3); fill('#000', 0, (h * 2) / 3, w, h / 3 + 1); for (const x of [0.28, 0.5, 0.72]) star('#ce1126', w * x, h / 2, h * 0.13); break;
    case 'kr': fill('#fff'); circle('#003478', w / 2, h / 2, h * 0.25); g.fillStyle = '#c60c30'; g.beginPath(); g.arc(w / 2, h / 2, h * 0.25, Math.PI, 0); g.fill();
      for (const [x, y] of [[0.17, 0.25], [0.83, 0.25], [0.17, 0.75], [0.83, 0.75]]) for (let i = -1; i < 2; i++) fill('#000', w * x - h * 0.1, h * y + i * h * 0.07 - 1, h * 0.2, h * 0.04); break;
    case 'jp': fill('#fff'); circle('#bc002d', w / 2, h / 2, h * 0.3); break;
    case 'au': fill('#012169'); jack(w * 0.5, h * 0.5); star('#fff', w * 0.25, h * 0.76, h * 0.14, 7); for (const [x, y] of [[0.75, 0.18], [0.63, 0.45], [0.86, 0.4], [0.75, 0.82]]) star('#fff', w * x, h * y, h * 0.08, 7); break;
    case 'ca': fill('#fff'); fill('#d52b1e', 0, 0, w * 0.25, h); fill('#d52b1e', w * 0.75, 0, w * 0.25, h); star('#d52b1e', w / 2, h * 0.47, h * 0.3, 7); fill('#d52b1e', w / 2 - 1, h * 0.55, 2, h * 0.28); break;
    case 'es': fill('#aa151b'); fill('#f1bf00', 0, h * 0.25, w, h * 0.5); fill('#aa151b', w * 0.24, h * 0.36, w * 0.1, h * 0.28); break;
    case 'vn': fill('#da251d'); star('#ffff00', w / 2, h / 2, h * 0.32); break;
  }
  g.restore();
}

const flagCache: Record<string, string> = {};
export function flagURL(c: Country) {
  if (flagCache[c.id]) return flagCache[c.id];
  const [cv, g] = canvas(96, 64);
  drawFlag(g, c.flag, 96, 64);
  return (flagCache[c.id] = cv.toDataURL());
}
export function flagTexture(c: Country) {
  const key = 'flag_' + c.id;
  if (matCache[key]) return matCache[key];
  const [cv, g] = canvas(48, 32);
  drawFlag(g, c.flag, 48, 32);
  g.fillStyle = 'rgba(40,30,20,0.25)'; g.fillRect(0, 0, 48, 32);
  return (matCache[key] = tex(cv, false));
}
