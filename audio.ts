// Fully synthesised battlefield audio
export class Sound {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private noise!: AudioBuffer;
  private last: Record<string, number> = {};
  volume = 0.7;
  listener = { x: 0, z: 0, yaw: 0, dist: 40 };
  private amb: AudioBufferSourceNode | null = null;
  private night = false;
  private cricketT = 0;
  private heartT = 0;

  init() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 6;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let br = 0;
    for (let i = 0; i < len; i++) { br = br * 0.6 + (Math.random() * 2 - 1) * 0.6; d[i] = br; }
  }

  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.value = v; }

  private throttle(key: string, ms: number) {
    const now = performance.now();
    if (now - (this.last[key] || 0) < ms) return true;
    this.last[key] = now;
    return false;
  }

  private spatial(x: number, z: number): [number, number, number] {
    const l = this.listener;
    const dx = x - l.x, dz = z - l.z;
    const d = Math.hypot(dx, dz, l.dist * 0.4);
    const right = dx * Math.cos(l.yaw) - dz * Math.sin(l.yaw);
    return [Math.min(1, 14 / (d + 4)), Math.max(-0.85, Math.min(0.85, right / 30)), d];
  }

  private out(pan: number) {
    const ctx = this.ctx!;
    if (!ctx.createStereoPanner) return this.master as AudioNode;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.master);
    return p as AudioNode;
  }

  private burst(gain: number, dur: number, f0: number, f1: number, pan: number, type: BiquadFilterType = 'lowpass', delay = 0, q = 0.7) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.out(pan));
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, gain: number, dur: number, pan: number, delay = 0, formant = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    if (formant) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = formant; f.Q.value = 3;
      o.connect(f); f.connect(g);
    } else o.connect(g);
    g.connect(this.out(pan));
    o.start(t); o.stop(t + dur + 0.05);
  }

  shot(x: number, z: number, cls: string) {
    if (!this.ctx || this.throttle('shot' + cls, 38)) return;
    const [v, pan, d] = this.spatial(x, z);
    const far = Math.max(1200, 9000 - d * 180);
    const big = cls === 'sniper' ? 1.5 : cls === 'mg' ? 1.2 : cls === 'pistol' ? 0.6 : 1;
    this.burst(v * 0.55 * big, 0.09 * big, far, 500, pan);
    this.burst(v * 0.22 * big, 0.45 * big, 900, 120, pan, 'lowpass', 0.02);
    this.tone('triangle', 160 / big, 45, v * 0.4 * big, 0.09, pan);
  }

  explosion(x: number, z: number) {
    if (!this.ctx || this.throttle('boom', 60)) return;
    const [v0, pan] = this.spatial(x, z);
    const v = Math.min(1, v0 * 1.8);
    this.burst(v, 0.25, 5000, 300, pan);
    this.burst(v * 0.9, 1.8, 500, 50, pan, 'lowpass', 0.03);
    this.tone('sine', 90, 24, v, 0.9, pan);
    for (let i = 0; i < 5; i++) this.burst(v * 0.12, 0.08, 3000, 900, pan, 'bandpass', 0.35 + Math.random() * 0.9);
  }

  impact(x: number, z: number, spark: boolean) {
    if (!this.ctx || this.throttle('imp', 55)) return;
    const [v, pan] = this.spatial(x, z);
    this.burst(v * 0.18, 0.06, spark ? 5000 : 1400, 700, pan, 'bandpass', 0, 1.2);
  }

  ricochet(x: number, z: number) {
    if (!this.ctx || this.throttle('rico', 160)) return;
    const [v, pan] = this.spatial(x, z);
    this.tone('sine', 2600 + Math.random() * 1500, 700, v * 0.09, 0.3, pan);
  }

  crack(x: number, z: number) {
    if (!this.ctx || this.throttle('crack', 90)) return;
    const [v, pan] = this.spatial(x, z);
    this.burst(v * 0.25, 0.03, 7000, 4000, pan, 'highpass');
  }

  thud(x: number, z: number) {
    if (!this.ctx || this.throttle('thud', 70)) return;
    const [v, pan] = this.spatial(x, z);
    this.burst(v * 0.35, 0.12, 400, 90, pan);
  }

  scream(x: number, z: number, seed: number, long = false) {
    if (!this.ctx || this.throttle('scream', 450)) return;
    const [v, pan] = this.spatial(x, z);
    const f = 150 + (seed % 7) * 17 + Math.random() * 30;
    const dur = long ? 1.1 : 0.45;
    this.tone('sawtooth', f * 1.7, f, v * 0.22, dur, pan, 0.05, 750 + (seed % 5) * 90);
    this.tone('sawtooth', f * 1.72, f * 0.98, v * 0.1, dur, pan, 0.05, 1200);
  }

  click(x: number, z: number) {
    if (!this.ctx || this.throttle('click', 90)) return;
    const [v, pan] = this.spatial(x, z);
    this.burst(v * 0.12, 0.025, 3500, 2000, pan, 'bandpass', 0, 3);
    this.burst(v * 0.12, 0.025, 2500, 1500, pan, 'bandpass', 0.18, 3);
  }

  whistle(x: number, z: number, delay: number) {
    if (!this.ctx) return;
    const [v, pan] = this.spatial(x, z);
    this.tone('sine', 1900, 500, v * 0.12, Math.max(0.3, delay), pan);
  }

  buzz(x: number, z: number) {
    if (!this.ctx || this.throttle('buzz', 140)) return;
    const [v, pan] = this.spatial(x, z);
    this.tone('sawtooth', 190 + Math.random() * 25, 200, v * 0.05, 0.18, pan);
  }

  radio() {
    if (!this.ctx || this.throttle('radio', 200)) return;
    this.burst(0.06, 0.07, 2000, 2000, 0, 'bandpass', 0, 4);
    this.tone('square', 1250, 1250, 0.02, 0.05, 0, 0.07);
  }

  ambience(night: boolean) {
    this.night = night;
    if (!this.ctx) return;
    this.stopAmbience();
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = night ? 220 : 380;
    const g = this.ctx.createGain();
    g.gain.value = 0.07;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    this.amb = src;
  }

  stopAmbience() {
    try { this.amb?.stop(); } catch { /* already stopped */ }
    this.amb = null;
  }

  update(dt: number, quiet: boolean, heartbeat: boolean) {
    if (!this.ctx) return;
    if (this.night && quiet) {
      this.cricketT -= dt;
      if (this.cricketT <= 0) {
        this.cricketT = 0.6 + Math.random() * 1.4;
        const pan = Math.random() * 1.6 - 0.8;
        for (let i = 0; i < 4; i++) this.tone('sine', 4300, 4200, 0.012, 0.035, pan, i * 0.06);
      }
    }
    if (heartbeat) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        this.heartT = 0.95;
        this.tone('sine', 62, 38, 0.22, 0.13, 0);
        this.tone('sine', 55, 35, 0.16, 0.13, 0, 0.22);
      }
    }
  }

  dispose() {
    this.stopAmbience();
    void this.ctx?.close();
    this.ctx = null;
  }
}
