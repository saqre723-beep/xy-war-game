// ─────────────────────────────────────────────────────────────────────────────
// Lightweight OFFLINE Web Audio synth. Zero audio files. Unlocked on first touch.
// ─────────────────────────────────────────────────────────────────────────────
export type SfxName =
  | 'shot_bullet' | 'shot_shotgun' | 'shot_burst' | 'shot_melee' | 'shot_boomerang' | 'shot_laser'
  | 'shot_lob' | 'shot_chain' | 'shot_orbit' | 'shot_mine' | 'shot_flame' | 'shot_drone'
  | 'reload' | 'swap' | 'levelup' | 'hit' | 'crit' | 'kill' | 'explosion' | 'dash' | 'boss'
  | 'pickup' | 'coin' | 'hurt' | 'ability' | 'heal' | 'shield' | 'ui' | 'empty' | 'win' | 'lose' | 'telegraph';

const GAP: Partial<Record<SfxName, number>> = {
  hit: 0.045, crit: 0.06, kill: 0.035, shot_flame: 0.07, shot_orbit: 0.18, coin: 0.04, pickup: 0.04,
  shot_chain: 0.06, shot_drone: 0.07, explosion: 0.05, hurt: 0.1, telegraph: 0.2,
};

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private last: Partial<Record<SfxName, number>> = {};
  muted = false;
  volume = 0.7;

  /** Call from any user gesture (pointerdown / keydown). Safe to call repeatedly. */
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.ratio.value = 5;
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch { /* audio is optional */ }
  }

  setMuted(m: boolean) { this.muted = m; this.apply(); }
  setVolume(v: number) { this.volume = Math.max(0, Math.min(1, v)); this.apply(); }
  private apply() { if (this.master) this.master.gain.value = this.muted ? 0 : this.volume; }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
    const c = this.ctx, m = this.master;
    if (!c || !m) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.01, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(m);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, ftype: BiquadFilterType, f0: number, f1: number, delay = 0, q = 1) {
    const c = this.ctx, m = this.master;
    if (!c || !m || !this.noiseBuf) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = ftype; f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(30, f0), t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(m);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  play(name: SfxName, pitch = 1) {
    if (this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const gap = GAP[name] ?? 0.02;
    if (now - (this.last[name] ?? -9) < gap) return;
    this.last[name] = now;
    const p = pitch * (0.95 + Math.random() * 0.1);
    const T = (ty: OscillatorType, a: number, b: number, d: number, v: number, dl = 0) => this.tone(ty, a * p, b * p, d, v, dl);
    switch (name) {
      case 'shot_bullet': T('square', 920, 240, 0.07, 0.13); this.noise(0.04, 0.12, 'highpass', 3000, 3000); break;
      case 'shot_shotgun': this.noise(0.2, 0.4, 'lowpass', 3200, 260); T('sawtooth', 150, 45, 0.16, 0.3); break;
      case 'shot_burst': T('square', 1300, 520, 0.05, 0.1); break;
      case 'shot_melee': this.noise(0.13, 0.26, 'bandpass', 1400, 4200, 0, 1.5); T('triangle', 700, 300, 0.07, 0.08); break;
      case 'shot_boomerang': T('triangle', 520, 760, 0.12, 0.14); T('triangle', 760, 520, 0.12, 0.1, 0.1); break;
      case 'shot_laser': T('sawtooth', 2000, 80, 0.36, 0.2); this.noise(0.25, 0.16, 'bandpass', 5000, 600); break;
      case 'shot_lob': T('sine', 320, 120, 0.14, 0.3); this.noise(0.08, 0.15, 'lowpass', 900, 300); break;
      case 'shot_chain': this.noise(0.1, 0.2, 'bandpass', 3000 + Math.random() * 3000, 1200, 0, 3); T('square', 2600, 900, 0.07, 0.07); break;
      case 'shot_orbit': T('sine', 520, 740, 0.12, 0.08); break;
      case 'shot_mine': T('sine', 240, 110, 0.1, 0.22); T('square', 1200, 1200, 0.03, 0.06, 0.1); break;
      case 'shot_flame': this.noise(0.09, 0.1, 'lowpass', 1500, 700); break;
      case 'shot_drone': T('square', 1500, 900, 0.04, 0.06); break;
      case 'reload': T('square', 900, 320, 0.035, 0.12); T('square', 620, 260, 0.04, 0.12, 0.17); T('triangle', 300, 600, 0.05, 0.1, 0.32); break;
      case 'swap': [660, 880, 1320].forEach((f, i) => T('sine', f, f, 0.16, 0.2, i * 0.06)); this.noise(0.1, 0.1, 'highpass', 4000, 6000); break;
      case 'levelup': [523, 659, 784, 1046, 1318].forEach((f, i) => { T('square', f, f, 0.16, 0.13, i * 0.07); T('triangle', f / 2, f / 2, 0.2, 0.14, i * 0.07); }); break;
      case 'hit': T('square', 240, 90, 0.05, 0.12); this.noise(0.03, 0.12, 'lowpass', 2000, 800); break;
      case 'crit': T('square', 520, 200, 0.07, 0.15); T('triangle', 1400, 700, 0.1, 0.12); break;
      case 'kill': T('triangle', 360, 60, 0.12, 0.22); this.noise(0.08, 0.14, 'lowpass', 1800, 300); break;
      case 'explosion': this.noise(0.55, 0.55, 'lowpass', 2200, 70); T('sine', 100, 28, 0.45, 0.5); break;
      case 'dash': this.noise(0.2, 0.24, 'bandpass', 400, 2600, 0, 1.2); break;
      case 'boss': T('sawtooth', 95, 38, 0.95, 0.34); T('square', 60, 30, 0.9, 0.2); this.noise(0.8, 0.3, 'lowpass', 800, 80); break;
      case 'pickup': T('sine', 900, 1500, 0.08, 0.14); break;
      case 'coin': T('square', 1250, 1250, 0.045, 0.1); T('square', 1750, 1750, 0.08, 0.1, 0.05); break;
      case 'hurt': T('sawtooth', 220, 55, 0.22, 0.3); this.noise(0.12, 0.2, 'lowpass', 1200, 200); break;
      case 'ability': T('sawtooth', 180, 900, 0.28, 0.2); this.noise(0.25, 0.14, 'bandpass', 600, 3000); break;
      case 'heal': [520, 660, 820].forEach((f, i) => T('sine', f, f * 1.02, 0.14, 0.18, i * 0.07)); break;
      case 'shield': T('triangle', 300, 900, 0.22, 0.2); T('sine', 1200, 1200, 0.2, 0.1, 0.1); break;
      case 'ui': T('square', 700, 900, 0.04, 0.09); break;
      case 'empty': T('square', 140, 100, 0.08, 0.12); break;
      case 'win': [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => T('square', f, f, 0.18, 0.14, i * 0.11)); break;
      case 'lose': [392, 330, 262, 196].forEach((f, i) => T('triangle', f, f * 0.97, 0.3, 0.22, i * 0.16)); break;
      case 'telegraph': T('square', 200, 200, 0.05, 0.06); T('square', 260, 260, 0.05, 0.06, 0.08); break;
    }
  }
}

export const sfx = new Sfx();
