import { SurfaceFootstepKind } from './types';

/**
 * Pure Web Audio API procedural sound synthesizer.
 * Zero external audio files. Unlocks cleanly on first user gesture.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private unlocked = false;
  private enabled = true;

  // Continuous beds
  private spaceGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private cockpitGain: GainNode | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  private rocketGain: GainNode | null = null;
  private rocketFilter: BiquadFilterNode | null = null;

  private vehicleGain: GainNode | null = null;
  private vehicleOsc: OscillatorNode | null = null;

  private breathTimer = 0;
  private radioBeepTimer = 4;
  private creatureTimer = 5;
  private stepTimer = 0;

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.55 : 0, this.ctx.currentTime, 0.08);
    }
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public unlock(): void {
    if (this.unlocked) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);

      // Shared white noise buffer (2 seconds)
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.buildContinuousBeds();
      this.unlocked = true;
    } catch {
      // Ignore if audio is blocked by environment
    }
  }

  private buildContinuousBeds(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // 1. Space internal engine rumble + cockpit hum
    this.spaceGain = this.ctx.createGain();
    this.spaceGain.gain.value = 0;
    this.spaceGain.connect(this.masterGain);

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 38;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 95;
    this.engineFilter.Q.value = 2;

    this.engineOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.spaceGain);
    this.engineOsc.start();

    const humOsc = this.ctx.createOscillator();
    humOsc.type = 'sine';
    humOsc.frequency.value = 112;
    this.cockpitGain = this.ctx.createGain();
    this.cockpitGain.gain.value = 0.035;
    humOsc.connect(this.cockpitGain);
    this.cockpitGain.connect(this.spaceGain);
    humOsc.start();

    // 2. Atmospheric wind / entry rushing noise
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 360;
    this.windFilter.Q.value = 1.4;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    // 3. Rocket roar (launch / landing retro-burn)
    const rocketSrc = this.ctx.createBufferSource();
    rocketSrc.buffer = this.noiseBuffer;
    rocketSrc.loop = true;

    this.rocketFilter = this.ctx.createBiquadFilter();
    this.rocketFilter.type = 'lowpass';
    this.rocketFilter.frequency.value = 240;
    this.rocketFilter.Q.value = 0.8;

    this.rocketGain = this.ctx.createGain();
    this.rocketGain.gain.value = 0;
    rocketSrc.connect(this.rocketFilter);
    this.rocketFilter.connect(this.rocketGain);
    this.rocketGain.connect(this.masterGain);
    rocketSrc.start();

    // 4. Vehicle motor hum
    this.vehicleOsc = this.ctx.createOscillator();
    this.vehicleOsc.type = 'triangle';
    this.vehicleOsc.frequency.value = 60;
    const vFilter = this.ctx.createBiquadFilter();
    vFilter.type = 'lowpass';
    vFilter.frequency.value = 260;
    this.vehicleGain = this.ctx.createGain();
    this.vehicleGain.gain.value = 0;
    this.vehicleOsc.connect(vFilter);
    vFilter.connect(this.vehicleGain);
    this.vehicleGain.connect(this.masterGain);
    this.vehicleOsc.start();
  }

  public update(params: {
    dt: number;
    mode: 'loading' | 'space' | 'landing' | 'surface' | 'takeoff';
    throttle: number; // 0..1
    windLevel: number; // 0..1
    airless: boolean;
    moving: boolean;
    running: boolean;
    inVehicle: boolean;
    isHover: boolean;
    vehicleSpeedRatio: number;
    footstepKind: SurfaceFootstepKind;
    rocketIntensity: number; // 0..1
    entryIntensity: number; // 0..1
    hasCreatures: boolean;
    tourActive?: boolean;
  }): void {
    if (!this.ctx || !this.unlocked || !this.enabled) return;
    const now = this.ctx.currentTime;

    // Space engine & cockpit hum (silent when idle or during the guided tour)
    if (this.spaceGain && this.engineOsc && this.engineFilter) {
      const flyingInSpace = params.mode === 'space' && !params.tourActive && params.throttle > 0.01;
      const targetSpace = flyingInSpace ? params.throttle * 0.34 : 0;
      this.spaceGain.gain.setTargetAtTime(targetSpace, now, 0.15);
      this.engineOsc.frequency.setTargetAtTime(34 + params.throttle * 32, now, 0.12);
      this.engineFilter.frequency.setTargetAtTime(75 + params.throttle * 140, now, 0.12);
    }

    // Wind / entry rushing
    if (this.windGain && this.windFilter) {
      let targetWind = 0;
      let targetFreq = 320;
      if (params.mode === 'surface') {
        targetWind = params.windLevel * 0.22;
        targetFreq = 220 + params.windLevel * 520 + Math.sin(now * 0.6) * 90;
      } else if (params.mode === 'landing') {
        targetWind = params.entryIntensity * 0.42;
        targetFreq = 500 + params.entryIntensity * 900;
      }
      this.windGain.gain.setTargetAtTime(targetWind, now, 0.2);
      this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.15);
    }

    // Rocket roar
    if (this.rocketGain && this.rocketFilter) {
      this.rocketGain.gain.setTargetAtTime(params.rocketIntensity * 0.62, now, 0.08);
      this.rocketFilter.frequency.setTargetAtTime(160 + params.rocketIntensity * 520, now, 0.1);
    }

    // Vehicle motor
    if (this.vehicleGain && this.vehicleOsc) {
      const vGain = params.mode === 'surface' && params.inVehicle ? 0.11 + params.vehicleSpeedRatio * 0.16 : 0;
      const baseFreq = params.isHover ? 96 : 52;
      this.vehicleGain.gain.setTargetAtTime(vGain, now, 0.08);
      this.vehicleOsc.frequency.setTargetAtTime(baseFreq + params.vehicleSpeedRatio * (params.isHover ? 140 : 88), now, 0.08);
    }

    // Subtle space radio beeps (paused during guided tour so narration stays clear)
    if (params.mode === 'space' && !params.tourActive) {
      this.radioBeepTimer -= params.dt;
      if (this.radioBeepTimer <= 0) {
        this.radioBeepTimer = 8 + Math.random() * 14;
        this.playRadioBeep(false);
      }
    }

    // Surface footsteps
    if (params.mode === 'surface' && params.moving && !params.inVehicle) {
      this.stepTimer -= params.dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = params.running ? 0.29 : 0.46;
        this.playFootstep(params.footstepKind, params.running);
      }
    } else {
      this.stepTimer = 0.08;
    }

    // Helmet breathing on airless worlds
    if (params.mode === 'surface' && params.airless) {
      this.breathTimer -= params.dt;
      if (this.breathTimer <= 0) {
        this.breathTimer = params.running ? 2.1 : 3.6;
        this.playHelmetBreath(params.running);
      }
    }

    // Ambient creature calls
    if (params.mode === 'surface' && params.hasCreatures) {
      this.creatureTimer -= params.dt;
      if (this.creatureTimer <= 0) {
        this.creatureTimer = 7 + Math.random() * 11;
        this.playCreatureSound(params.airless);
      }
    }
  }

  public playRadioBeep(important = false): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(important ? 1320 : 1040, now);
    if (important) {
      osc.frequency.setValueAtTime(1680, now + 0.08);
    }
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(important ? 0.14 : 0.04, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + (important ? 0.24 : 0.12));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playCountdownBeep(final = false): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = final ? 880 : 520;
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(final ? 0.2 : 0.12, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + (final ? 0.35 : 0.16));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  public playRattleBurst(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || !this.enabled) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 180 + Math.random() * 140;
    filter.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.13);
  }

  private playFootstep(kind: SurfaceFootstepKind, running: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    const vol = running ? 0.13 : 0.085;

    switch (kind) {
      case 'metal':
        filter.type = 'bandpass';
        filter.frequency.value = 880 + Math.random() * 180;
        filter.Q.value = 5.5;
        g.gain.setValueAtTime(vol * 1.1, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        break;
      case 'ice':
        filter.type = 'highpass';
        filter.frequency.value = 1750 + Math.random() * 350;
        g.gain.setValueAtTime(vol, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        break;
      case 'rock':
        filter.type = 'bandpass';
        filter.frequency.value = 520 + Math.random() * 180;
        filter.Q.value = 2.0;
        g.gain.setValueAtTime(vol, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        break;
      case 'grass':
        filter.type = 'bandpass';
        filter.frequency.value = 1100 + Math.random() * 260;
        filter.Q.value = 1.1;
        g.gain.setValueAtTime(vol * 0.75, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        break;
      case 'dust':
      default:
        filter.type = 'lowpass';
        filter.frequency.value = 420 + Math.random() * 120;
        g.gain.setValueAtTime(vol * 0.9, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        break;
    }

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.15);
  }

  private playHelmetBreath(heavy: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(640, now);
    filter.frequency.linearRampToValueAtTime(420, now + 0.7);
    filter.Q.value = 2.2;

    const g = this.ctx.createGain();
    const peak = heavy ? 0.065 : 0.038;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.25);
    g.gain.linearRampToValueAtTime(0.001, now + 0.8);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.85);
  }

  private playCreatureSound(airless: boolean): void {
    if (!this.ctx || !this.masterGain || airless) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const base = 240 + Math.random() * 480;
    osc.type = Math.random() > 0.5 ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * (0.65 + Math.random() * 0.85), now + 0.26);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.04, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  public playTouchdownThump(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.38);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public playImpactExplosion(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || !this.enabled) return;
    const now = this.ctx.currentTime;

    // Deep sub-bass hull impact punch
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);
    oscGain.gain.setValueAtTime(0.42, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);

    // Filtered crunching debris burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.55);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.48, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.6);
  }

  public playBoardChime(boarding: boolean): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(boarding ? 440 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(boarding ? 740 : 380, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playStarCollect(collected: number, total: number): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const ratio = total > 1 ? (collected - 1) / (total - 1) : 0;
    const baseFreq = 523.25 * Math.pow(1.45, ratio); // Cheerful rising C5 -> ~G5 chime
    const notes = [baseFreq, baseFreq * 1.25];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.3);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.32);
    });
  }

  public playHoopCheck(collected: number, total: number): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const ratio = total > 1 ? (collected - 1) / (total - 1) : 0;
    const baseFreq = 587.33 * Math.pow(1.45, ratio); // Bright D5 -> ~A5 rising check chime
    const notes = [baseFreq, baseFreq * 1.25, baseFreq * 1.5];
    notes.forEach((freq, i) => {
      const t0 = now + i * 0.055;
      const osc = this.ctx!.createOscillator();
      const sparkle = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      sparkle.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      sparkle.frequency.setValueAtTime(freq * 2, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(i === notes.length - 1 ? 0.24 : 0.16, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + (i === notes.length - 1 ? 0.42 : 0.24));
      const sg = this.ctx!.createGain();
      sg.gain.value = 0.28;
      osc.connect(g);
      sparkle.connect(sg);
      sg.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      sparkle.start(t0);
      osc.stop(t0 + 0.44);
      sparkle.stop(t0 + 0.44);
    });
  }

  public playVictoryFanfare(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.11;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.15, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.48);
    });
  }

  public dispose(): void {
    try {
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
