/**
 * Commercial Audio Suite:
 *   Tactile WebAudio Battlefield SFX (Select, Footsteps, Horse Gallop, Blade Clash, Cannon Boom/Whistle/Explosion, Horn, Fanfare)
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  public sfxEnabled = true;
  public sfxVolume = 0.8;

  public unlock(): void {
    try {
      this.ensureCtx();
    } catch {
      // Ignore restricted/unsupported WebAudio environments
    }
  }

  private ensureCtx(): AudioContext | null {
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.ctx && this.ctx.state === 'closed') {
        return null;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private safePlay(fn: (ctx: AudioContext) => void): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      fn(ctx);
    } catch {
      // Never allow audio failures to interrupt gameplay or move animations
    }
  }

  public setSfxVolume(sfxVol: number): void {
    this.sfxVolume = sfxVol;
  }

  public playUiClick(): void {
    this.safePlay((ctx) => {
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
    });
  }

  public playCoinReward(): void {
    this.safePlay((ctx) => {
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
    });
  }

  public playSelect(): void {
    this.safePlay((ctx) => {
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
    });
  }

  public playStep(isHorse = false): void {
    this.safePlay((ctx) => {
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
    });
  }

  public playMeleeClash(): void {
    this.safePlay((ctx) => {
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
    });
  }

  public playCannonFire(): void {
    this.safePlay((ctx) => {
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
    });
  }

  public playCannonExplosion(): void {
    this.safePlay(() => {
      this.playImpactThud(0.45 * this.sfxVolume);
      this.playNoiseBurst(0.42, 620, 0.32 * this.sfxVolume);
    });
  }

  public playCheckHorn(): void {
    this.safePlay((ctx) => {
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
    });
  }

  public playVictoryFanfare(): void {
    this.safePlay((ctx) => {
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
