/**
 * LAB SOUND: a tiny Web Audio synth. No sample files.
 *
 *   tone(freq, dur, type, vol, slideTo)   one note, optionally sliding in pitch
 *   noise(dur, vol, freq, q)              a burst of filtered noise: splashes, thuds, pops
 *   hiss(freq)                            a standing noise whose level you set every frame
 *
 * Browsers only allow sound after a click or key press; the core calls unlock() on those.
 * Load this before core/lab-core.js.
 */
(function (root) {
  'use strict';

  const sound = {
    ctx: null,
    muted: false,           // the core sets this from the mute button
    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    get ready() { return !!this.ctx && this.ctx.state === 'running' && !this.muted; },
    /** A single note. `slideTo` bends the pitch over the note's length. */
    tone(freq, dur, type, vol, slideTo) {
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol || 0.1, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    },
    _noiseBuffer: null,
    _noise() {
      if (!this._noiseBuffer) {
        const len = this.ctx.sampleRate;
        this._noiseBuffer = this.ctx.createBuffer(1, len, len);
        const d = this._noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      return this._noiseBuffer;
    },
    /** A burst of filtered noise: splashes, thuds, pops. */
    noise(dur, vol, freq, q) {
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq || 1200;
      filter.Q.value = q || 0.8;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol || 0.1, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter).connect(gain).connect(this.ctx.destination);
      src.start(t);
      src.stop(t + dur + 0.02);
    },
    /** A continuous hiss whose loudness you set every frame (pouring sand, wind). */
    hiss(freq) {
      const self = this;
      let gain = null;
      return {
        level(v) {
          if (!self.ready) { if (gain) gain.gain.value = 0; return; }
          if (!gain) {
            const src = self.ctx.createBufferSource();
            src.buffer = self._noise();
            src.loop = true;
            const filter = self.ctx.createBiquadFilter();
            filter.type = 'bandpass';
            filter.frequency.value = freq || 3000;
            gain = self.ctx.createGain();
            gain.gain.value = 0;
            src.connect(filter).connect(gain).connect(self.ctx.destination);
            src.start();
          }
          gain.gain.setTargetAtTime(Math.max(0, Math.min(0.3, v)), self.ctx.currentTime, 0.08);
        }
      };
    }
  };

  root.LabSound = sound;
})(window);
