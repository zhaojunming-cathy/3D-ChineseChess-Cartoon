/**
 * Commercial Audio Suite:
 *   1. Procedural Ancient Chinese Pentatonic BGM (Guqin/Guzheng plucked harmonics + deep War-Drum pulse + stereo echo)
 *   2. Tactile WebAudio Battlefield SFX (Select, Footsteps, Horse Gallop, Blade Clash, Cannon Boom/Whistle/Explosion, Horn, Fanfare)
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  public sfxEnabled = true;
  public bgmEnabled = true;
  public sfxVolume = 0.8;
  public bgmVolume = 0.45;

  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private delayNode: DelayNode | null = null;
  private bgmMaster: GainNode | null = null;

  // D-Pentatonic scale frequencies (古风羽调式: D, F, G, A, C)
  private readonly scale = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23, 392.0, 440.0, 523.25];
  private readonly melodyPattern = [3, 5, 6, 8, 6, 5, 4, 3, 0, 2, 3, 5, 7, 5, 3, 2];

  public unlockAndStartBgm(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    if (this.bgmEnabled && this.bgmTimer === null) {
      this.startBgmLoop();
    }
  }

  private ensureCtx(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.setupBgmBus(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private setupBgmBus(ctx: AudioContext): void {
    this.bgmMaster = ctx.createGain();
    this.bgmMaster.gain.value = this.bgmEnabled ? this.bgmVolume * 0.24 : 0.0;

    // Gentle canyon echo delay for Guqin plucks
    this.delayNode = ctx.createDelay(1.0);
    this.delayNode.delayTime.value = 0.36;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;

    this.delayNode.connect(filter);
    filter.connect(fb);
    fb.connect(this.delayNode);

    this.bgmMaster.connect(ctx.destination);
    this.delayNode.connect(this.bgmMaster);
  }

  public setBgmEnabled(on: boolean): void {
    this.bgmEnabled = on;
    if (this.bgmMaster && this.ctx) {
      this.bgmMaster.gain.setTargetAtTime(
        on ? this.bgmVolume * 0.24 : 0.0,
        this.ctx.currentTime,
        0.15
      );
    }
    if (on && this.bgmTimer === null && this.ctx) {
      this.startBgmLoop();
    } else if (!on && this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  public setVolumes(bgmVol: number, sfxVol: number): void {
    this.bgmVolume = bgmVol;
    this.sfxVolume = sfxVol;
    if (this.bgmMaster && this.ctx) {
      this.bgmMaster.gain.setTargetAtTime(
        this.bgmEnabled ? this.bgmVolume * 0.24 : 0.0,
        this.ctx.currentTime,
        0.1
      );
    }
  }

  private startBgmLoop(): void {
    if (this.bgmTimer !== null) return;
    this.bgmTimer = window.setInterval(() => {
      if (!this.bgmEnabled || !this.ctx || this.ctx.state !== 'running' || !this.bgmMaster) return;
      const now = this.ctx.currentTime;
      const step = this.bgmStep++;

      // Deep distant war-drum heartbeat on downbeats (every 4 steps)
      if (step % 4 === 0) {
        const drum = this.ctx.createOscillator();
        const dg = this.ctx.createGain();
        drum.type = 'sine';
        drum.frequency.setValueAtTime(78, now);
        drum.frequency.exponentialRampToValueAtTime(34, now + 0.42);
        dg.gain.setValueAtTime(0.38, now);
        dg.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
        drum.connect(dg).connect(this.bgmMaster);
        drum.start(now);
        drum.stop(now + 0.48);
      }

      // Guqin / Guzheng pentatonic pluck
      if (step % 2 === 0 || Math.random() < 0.45) {
        const noteIdx = this.melodyPattern[step % this.melodyPattern.length];
        const freq = this.scale[noteIdx];
        this.playGuqinPluck(freq, now);
      }
    }, 520);
  }

  private playGuqinPluck(freq: number, time: number): void {
    if (!this.ctx || !this.bgmMaster) return;
    const osc = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 2.0, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.5, time);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.3, time + 1.1);

    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.24, time + 0.018);
    g.gain.exponentialRampToValueAtTime(0.001, time + 1.45);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(g);
    g.connect(this.bgmMaster);
    if (this.delayNode) g.connect(this.delayNode);

    osc.start(time);
    sub.start(time);
    osc.stop(time + 1.5);
    sub.stop(time + 1.5);
  }

  public playUiClick(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.04);
    g.gain.setValueAtTime(0.09 * this.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playCoinReward(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [587.33, 880.0, 1174.66].forEach((f, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.14 * this.sfxVolume, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  public playSelect(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.055);
    gain.gain.setValueAtTime(0.14 * this.sfxVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playStep(isHorse = false): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHorse ? 165 : 125, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    gain.gain.setValueAtTime(0.18 * this.sfxVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playMeleeClash(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const freq of [1180, 1760, 2640]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.24);
      g.gain.setValueAtTime(0.06 * this.sfxVolume, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.27);
    }
    this.playImpactThud(0.24 * this.sfxVolume);
  }

  public playCannonFire(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.36);
    g.gain.setValueAtTime(0.42 * this.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);

    this.playNoiseBurst(0.28, 950, 0.26 * this.sfxVolume);

    const whistle = ctx.createOscillator();
    const wg = ctx.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(880, now + 0.05);
    whistle.frequency.exponentialRampToValueAtTime(420, now + 0.52);
    wg.gain.setValueAtTime(0.001, now);
    wg.gain.linearRampToValueAtTime(0.06 * this.sfxVolume, now + 0.12);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.54);
    whistle.connect(wg).connect(ctx.destination);
    whistle.start(now + 0.04);
    whistle.stop(now + 0.55);
  }

  public playCannonExplosion(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    this.playImpactThud(0.45 * this.sfxVolume);
    this.playNoiseBurst(0.42, 620, 0.32 * this.sfxVolume);
  }

  public playCheckHorn(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [293.66, 440.0].forEach((freq, idx) => {
      const t = now + idx * 0.11;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1250, t);
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14 * this.sfxVolume, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(filter).connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }

  public playVictoryFanfare(): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [261.63, 329.63, 392.0, 523.25].forEach((freq, idx) => {
      const t = now + idx * 0.1;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.15 * this.sfxVolume, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.78);
    });
  }

  private playImpactThud(volume: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.25);
    g.gain.setValueAtTime(Math.max(0.001, volume), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  private playNoiseBurst(duration: number, cutoffHz: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.32));
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, volume), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
  }
}
