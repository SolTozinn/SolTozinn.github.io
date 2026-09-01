/**
 * Every sound here is synthesised at runtime — no audio files, so the game
 * ships as pure text and still has a heartbeat.
 */
export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
    this.noiseBuffer = null;
    this.droneNodes = null;
  }

  /** Must be called from a user gesture (browsers block autoplay). */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);

    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.55 : 0;
  }

  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  tone({ freq = 220, type = 'sine', dur = 0.2, gain = 0.2, glide = null, delay = 0, attack = 0.01 }) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.t + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, glide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise({ dur = 0.2, gain = 0.2, filter = 1200, q = 1, type = 'lowpass', delay = 0, sweep = null }) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.t + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const biq = this.ctx.createBiquadFilter();
    biq.type = type;
    biq.frequency.setValueAtTime(filter, t0);
    if (sweep) biq.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), t0 + dur);
    biq.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(biq).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  heartbeat(intensity) {
    const g = 0.05 + intensity * 0.28;
    this.tone({ freq: 62, type: 'sine', dur: 0.18, gain: g, glide: 38 });
    this.tone({ freq: 54, type: 'sine', dur: 0.22, gain: g * 0.8, glide: 32, delay: 0.17 });
  }

  step(loud = 0.06) { this.noise({ dur: 0.07, gain: loud, filter: 900, sweep: 300 }); }
  repairTick() { this.tone({ freq: 320, type: 'square', dur: 0.05, gain: 0.05 }); }
  skillGood() {
    this.tone({ freq: 700, type: 'triangle', dur: 0.09, gain: 0.16 });
    this.tone({ freq: 1050, type: 'triangle', dur: 0.13, gain: 0.12, delay: 0.05 });
  }
  skillBad() {
    this.noise({ dur: 0.35, gain: 0.3, filter: 2400, sweep: 200 });
    this.tone({ freq: 140, type: 'sawtooth', dur: 0.3, gain: 0.12, glide: 60 });
  }
  relayDone() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.35, gain: 0.13, delay: i * 0.08 }));
  }
  hit() {
    this.noise({ dur: 0.25, gain: 0.4, filter: 3000, sweep: 120 });
    this.tone({ freq: 180, type: 'sawtooth', dur: 0.35, gain: 0.22, glide: 45 });
  }
  swing() { this.noise({ dur: 0.16, gain: 0.16, filter: 1800, sweep: 600, type: 'bandpass', q: 1.4 }); }
  down() {
    this.tone({ freq: 300, type: 'sawtooth', dur: 0.9, gain: 0.25, glide: 55 });
    this.noise({ dur: 0.7, gain: 0.2, filter: 800, sweep: 90 });
  }
  revive() {
    [392, 523, 659].forEach((f, i) => this.tone({ freq: f, type: 'sine', dur: 0.4, gain: 0.15, delay: i * 0.09 }));
  }
  ability() { this.tone({ freq: 420, type: 'triangle', dur: 0.3, gain: 0.16, glide: 900 }); }
  power() { this.tone({ freq: 240, type: 'sawtooth', dur: 0.4, gain: 0.18, glide: 900 }); }
  wail() {
    this.tone({ freq: 900, type: 'sawtooth', dur: 0.8, gain: 0.2, glide: 180 });
    this.noise({ dur: 0.8, gain: 0.22, filter: 2600, sweep: 300, type: 'bandpass', q: 2 });
  }
  gateOpen() {
    [220, 330, 440, 550].forEach((f, i) => this.tone({ freq: f, type: 'sawtooth', dur: 1.4, gain: 0.1, delay: i * 0.12 }));
    this.noise({ dur: 1.6, gain: 0.16, filter: 400, sweep: 2400, type: 'highpass' });
  }
  escape() {
    [523, 784, 1046, 1318].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.5, gain: 0.16, delay: i * 0.1 }));
  }
  victory() {
    [392, 523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.8, gain: 0.15, delay: i * 0.14 }));
  }
  defeat() {
    [330, 262, 208, 156].forEach((f, i) => this.tone({ freq: f, type: 'sawtooth', dur: 1.0, gain: 0.16, delay: i * 0.2 }));
  }
  click() { this.tone({ freq: 620, type: 'square', dur: 0.05, gain: 0.08 }); }

  /** Low bed that follows the chase: `level` 0..1. */
  startDrone() {
    if (!this.ctx || this.droneNodes) return;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const filt = this.ctx.createBiquadFilter();
    osc.type = 'sawtooth'; osc.frequency.value = 41;
    osc2.type = 'sine'; osc2.frequency.value = 61.5;
    filt.type = 'lowpass'; filt.frequency.value = 240;
    g.gain.value = 0.0001;
    osc.connect(filt); osc2.connect(filt); filt.connect(g).connect(this.master);
    osc.start(); osc2.start();
    this.droneNodes = { osc, osc2, g, filt };
  }

  setDrone(level) {
    if (!this.droneNodes || !this.ctx) return;
    const { g, filt, osc } = this.droneNodes;
    const target = this.enabled ? 0.02 + level * 0.13 : 0.0001;
    g.gain.setTargetAtTime(Math.max(0.0001, target), this.t, 0.4);
    filt.frequency.setTargetAtTime(200 + level * 700, this.t, 0.5);
    osc.frequency.setTargetAtTime(41 + level * 14, this.t, 0.6);
  }

  stopDrone() {
    if (!this.droneNodes) return;
    const { osc, osc2, g } = this.droneNodes;
    try {
      g.gain.setTargetAtTime(0.0001, this.t, 0.2);
      osc.stop(this.t + 0.6); osc2.stop(this.t + 0.6);
    } catch (e) { /* already stopped */ }
    this.droneNodes = null;
  }
}
