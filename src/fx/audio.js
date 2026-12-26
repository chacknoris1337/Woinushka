/**
 * Tiny procedural sound kit: no audio files, everything is synthesised with
 * WebAudio so the build stays light and offline-friendly.
 */
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.ready = false;
    this.enabled = true;
    this._lastScoop = 0;
  }

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.6 : 0;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._makeNoise(2);
      this._startWind();
      this.ready = true;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch {
      this.ready = false;
    }
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(on ? 0.6 : 0, this.ctx.currentTime, 0.05);
    }
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  _makeNoise(seconds) {
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, rate * seconds, rate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  _startWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 0.6;

    const gain = ctx.createGain();
    gain.gain.value = 0.05;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain).connect(gain.gain);

    src.connect(lp).connect(gain).connect(this.master);
    src.start();
    lfo.start();
  }

  _noiseBurst({ duration = 0.2, type = 'lowpass', freq = 1200, freqEnd, q = 1, gain = 0.2 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), now + duration);
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, now);
    env.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    src.connect(filter).connect(env).connect(this.master);
    const offset = Math.random() * 1.5;
    src.start(now, offset, duration + 0.02);
  }

  _tone({ type = 'sine', freq = 440, freqEnd, duration = 0.2, gain = 0.12, delay = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(gain, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    osc.connect(env).connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  whoosh(charge) {
    if (!this.ready) return;
    this._noiseBurst({
      duration: 0.26,
      type: 'bandpass',
      freq: 380 + charge * 260,
      freqEnd: 1500 + charge * 400,
      q: 1.3,
      gain: 0.1 + charge * 0.06,
    });
  }

  kick() {
    if (!this.ready) return;
    this._noiseBurst({ duration: 0.18, type: 'lowpass', freq: 520, freqEnd: 120, q: 0.9, gain: 0.2 });
    this._tone({ type: 'triangle', freq: 128, freqEnd: 44, duration: 0.22, gain: 0.13 });
  }

  splat(size = 1) {
    if (!this.ready) return;
    this._noiseBurst({
      duration: 0.22 + size * 0.1,
      type: 'lowpass',
      freq: 2400,
      freqEnd: 420,
      q: 0.8,
      gain: 0.18 + size * 0.12,
    });
    this._tone({ type: 'sine', freq: 140, freqEnd: 58, duration: 0.16, gain: 0.1 + size * 0.05 });
  }

  pack() {
    if (!this.ready) return;
    this._noiseBurst({ duration: 0.09, type: 'bandpass', freq: 900, freqEnd: 420, q: 2.5, gain: 0.09 });
  }

  scoop() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this._lastScoop < 0.11) return;
    this._lastScoop = now;
    this._noiseBurst({ duration: 0.14, type: 'bandpass', freq: 700, freqEnd: 340, q: 1.8, gain: 0.07 });
  }

  hit(headshot = false) {
    if (!this.ready) return;
    this._tone({ type: 'triangle', freq: headshot ? 1320 : 880, freqEnd: headshot ? 1760 : 1180, duration: 0.16, gain: 0.1 });
    if (headshot) this._tone({ type: 'sine', freq: 1980, duration: 0.12, gain: 0.06, delay: 0.03 });
  }

  /** Снежок прилетел в игрока — глухой удар и хруст. */
  hurt() {
    if (!this.ready) return;
    this._noiseBurst({ duration: 0.24, type: 'lowpass', freq: 900, freqEnd: 160, q: 0.7, gain: 0.2 });
    this._tone({ type: 'sine', freq: 190, freqEnd: 70, duration: 0.28, gain: 0.12 });
  }

  /** Ослепление снегом в лицо: шипящий вдох. */
  blind() {
    if (!this.ready) return;
    this._noiseBurst({ duration: 0.5, type: 'highpass', freq: 1800, freqEnd: 4200, q: 0.6, gain: 0.1 });
  }

  destroy() {
    if (!this.ready) return;
    this._noiseBurst({ duration: 0.45, type: 'lowpass', freq: 1600, freqEnd: 180, q: 0.7, gain: 0.24 });
    this._tone({ type: 'sawtooth', freq: 300, freqEnd: 55, duration: 0.5, gain: 0.12 });
    this._tone({ type: 'triangle', freq: 660, freqEnd: 990, duration: 0.18, gain: 0.07, delay: 0.06 });
  }

  step() {
    if (!this.ready) return;
    this._noiseBurst({ duration: 0.075, type: 'bandpass', freq: 620, freqEnd: 280, q: 1.4, gain: 0.035 });
  }

  land() {
    if (!this.ready) return;
    this._noiseBurst({ duration: 0.13, type: 'lowpass', freq: 900, freqEnd: 200, gain: 0.1 });
  }

  respawn() {
    if (!this.ready) return;
    this._tone({ type: 'sine', freq: 520, freqEnd: 780, duration: 0.22, gain: 0.05 });
  }
}
