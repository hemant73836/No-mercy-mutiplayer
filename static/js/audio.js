const SFX_FILES = {
  shot_sniper: '/static/sfx/awp_shot.ogg',
  shot_ar: '/static/sfx/ak47_shot.ogg',
  shot_shotgun: '/static/sfx/remington_shot.ogg',
  shot_smg: '/static/sfx/mp5_shot.ogg',
  reload_sniper: '/static/sfx/awp_reload.ogg',
  reload_ar: '/static/sfx/ak47_reload.ogg',
  reload_shotgun: '/static/sfx/remington_reload.ogg',
  reload_smg: '/static/sfx/deagle_reload.ogg',
};

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.buffers = new Map();
    this._loadingStarted = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.002;
        comp.release.value = 0.12;
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.72;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this._loadingStarted) {
      this._loadingStarted = true;
      this._preloadAll();
    }
  }

  async _preloadAll() {
    for (const [key, url] of Object.entries(SFX_FILES)) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const arr = await res.arrayBuffer();
        const buf = await this.ctx.decodeAudioData(arr);
        this.buffers.set(key, buf);
      } catch {
        // Fallback synth handles unsupported codecs gracefully
      }
    }
  }

  _playBuffer(key, gainVal = 0.65, rateJitter = 0.03) {
    if (this.muted || !this.ctx) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 1 + (Math.random() - 0.5) * 2 * rateJitter;
      const gain = this.ctx.createGain();
      gain.gain.value = Math.max(0.02, Math.min(0.85, gainVal));
      src.connect(gain);
      gain.connect(this.master || this.ctx.destination);
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  _noiseBurst(duration, filterFreq, filterType, gainVal, q = 1.0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.35));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master || this.ctx.destination);
    src.start(now);
  }

  _tone(freqStart, freqEnd, duration, type, gainVal) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.master || this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playShot(weaponId, distance = 0) {
    if (this.muted || !this.ctx) return;
    const atten = distance > 0 ? Math.max(0.08, 1 - distance / 58) : 1.0;
    const baseGain = weaponId === 'sniper' ? 0.36 : weaponId === 'shotgun' ? 0.38 : weaponId === 'ar' ? 0.30 : 0.27;
    if (this._playBuffer(`shot_${weaponId}`, baseGain * atten, 0.035)) {
      return;
    }

    if (weaponId === 'sniper') {
      this._noiseBurst(0.24, 950, 'lowpass', 0.28 * atten);
      this._tone(160, 42, 0.20, 'sawtooth', 0.20 * atten);
    } else if (weaponId === 'shotgun') {
      this._noiseBurst(0.20, 1200, 'lowpass', 0.30 * atten);
      this._tone(130, 38, 0.16, 'triangle', 0.22 * atten);
    } else if (weaponId === 'ar') {
      this._noiseBurst(0.11, 1800, 'bandpass', 0.20 * atten, 0.8);
      this._tone(210, 65, 0.08, 'square', 0.11 * atten);
    } else {
      this._noiseBurst(0.075, 2400, 'bandpass', 0.16 * atten, 1.0);
      this._tone(290, 95, 0.06, 'triangle', 0.09 * atten);
    }
  }

  playHit(isHeadshot) {
    if (isHeadshot) {
      this._tone(1450, 1950, 0.08, 'sine', 0.18);
    } else {
      this._tone(780, 520, 0.055, 'triangle', 0.13);
    }
  }

  playReload(weaponId = 'ar') {
    if (this._playBuffer(`reload_${weaponId}`, 0.34, 0.015)) {
      return;
    }
    this._tone(420, 620, 0.05, 'square', 0.08);
    setTimeout(() => this._tone(580, 820, 0.05, 'square', 0.08), 160);
  }

  playStep() {
    this._noiseBurst(0.045, 320, 'lowpass', 0.05);
  }
}

export const sound = new SoundEngine();
