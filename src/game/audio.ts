export class HorrorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private lastHeartbeat = 0;
  private lastStep = 0;

  public init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.75;
    this.masterGain.connect(this.ctx.destination);

    // Pre-generate 2 seconds of white/pink noise for breaths, footsteps, static & slams
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
    }

    // Continuous dark ambient sub-drone
    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0.14;
    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 165;

    this.droneOsc1 = this.ctx.createOscillator();
    this.droneOsc1.type = 'sawtooth';
    this.droneOsc1.frequency.value = 46;

    this.droneOsc2 = this.ctx.createOscillator();
    this.droneOsc2.type = 'triangle';
    this.droneOsc2.frequency.value = 46.7;

    this.droneOsc1.connect(droneFilter);
    this.droneOsc2.connect(droneFilter);
    droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.masterGain);

    this.droneOsc1.start();
    this.droneOsc2.start();
    this.initialized = true;
  }

  public setMuted(mute: boolean) {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.75, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public playClick(pitch = 1200) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.035);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  public playFootstep(sprinting: boolean) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const nowMs = performance.now();
    const minInterval = sprinting ? 290 : 470;
    if (nowMs - this.lastStep < minInterval) return;
    this.lastStep = nowMs;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320 + Math.random() * 140;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(sprinting ? 0.24 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 1.2, 0.12);
  }

  public updateProximityDread(stalkerDist: number) {
    if (!this.ctx || !this.masterGain || !this.droneGain) return;
    const proximity = Math.max(0, Math.min(1, 1 - stalkerDist / 20));
    this.droneGain.gain.setTargetAtTime(0.12 + proximity * 0.28, this.ctx.currentTime, 0.15);

    if (proximity > 0.18) {
      const nowMs = performance.now();
      const beatInterval = 1150 - proximity * 760;
      if (nowMs - this.lastHeartbeat >= beatInterval) {
        this.lastHeartbeat = nowMs;
        this.playHeartbeat(0.18 + proximity * 0.45);
      }
    }
  }

  public playHeartbeat(volume = 0.35) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const triggerBeat = (offset: number, peakFreq: number, amp: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(peakFreq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.14);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(amp, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.18);
    };
    triggerBeat(0, 68, volume);
    triggerBeat(0.18, 56, volume * 0.72);
  }

  public playJumpScare(intensity: 'minor' | 'major') {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = intensity === 'major' ? 1.35 : 0.65;

    // 1. Sub-bass impact slam
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(intensity === 'major' ? 140 : 100, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.45);
    subGain.gain.setValueAtTime(intensity === 'major' ? 0.95 : 0.45, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + dur + 0.05);

    // 2. Dissonant metallic screech chord
    const freqs = intensity === 'major' ? [440, 466, 622, 880, 1245] : [370, 392, 554];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.linearRampToValueAtTime(f * (0.85 + Math.random() * 0.35), now + dur);
      g.gain.setValueAtTime(intensity === 'major' ? 0.16 : 0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }

    // 3. Static burst shriek
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, now);
      bp.Q.value = 0.9;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(intensity === 'major' ? 0.55 : 0.25, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.8);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(this.masterGain);
      noise.start(now, 0, dur);
    }
  }

  public playDoorSlam() {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.28);
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  public playPickup(kind: 'coin' | 'fuse' | 'utility') {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = kind === 'coin' ? [880, 1318] : kind === 'fuse' ? [330, 495, 660] : [523, 659];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.16, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.26);
    });
  }

  public playPowerRestored() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(65, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 1.2);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.6);
  }

  public playSanityWhisper(intensity = 0.6) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.2, Math.min(1, intensity));

    // Breathy formant-swept noise whisper
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4.2;
    bp.frequency.setValueAtTime(680 + Math.random() * 240, now);
    bp.frequency.exponentialRampToValueAtTime(1650 + Math.random() * 450, now + 0.45);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.95);

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = (Math.random() * 2 - 1) * 0.85;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 * clamped, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

    noise.connect(bp);
    bp.connect(panner);
    panner.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now, Math.random() * 0.5, 1.1);

    // Eerie high ringing tinnitus shimmer when deeply unstable
    if (clamped > 0.45) {
      const ring = this.ctx.createOscillator();
      const ringGain = this.ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(1950 + Math.random() * 350, now);
      ring.frequency.linearRampToValueAtTime(1820, now + 0.9);
      ringGain.gain.setValueAtTime(0.001, now);
      ringGain.gain.linearRampToValueAtTime(0.035 * clamped, now + 0.18);
      ringGain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      ring.connect(ringGain);
      ringGain.connect(this.masterGain);
      ring.start(now);
      ring.stop(now + 1.0);
    }
  }

  public dispose() {
    try {
      this.droneOsc1?.stop();
      this.droneOsc2?.stop();
      void this.ctx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.initialized = false;
  }
}
