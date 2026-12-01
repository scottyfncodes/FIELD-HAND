/**
 * All sound is synthesised: the rig's drone follows the rotary and the weight, grind comes with
 * vibration, and the motor whines when sliding. Nothing to download, and every control is heard.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private drone!: { lp: BiquadFilterNode; gain: GainNode; osc: OscillatorNode; oscGain: GainNode; grind: GainNode; grindF: BiquadFilterNode; whine: OscillatorNode; whineGain: GainNode };
  private wind!: GainNode;
  muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem("fh-muted") === "1";
    } catch {
      this.muted = false;
    }
  }

  /** Audio can only start inside a user gesture. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = b * 3.5 + (Math.random() * 2 - 1) * 0.15;
    }
    // Rig drone.
    const src = this.loop();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 200;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(lp).connect(gain).connect(this.master);
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = 42;
    const oscLp = ctx.createBiquadFilter();
    oscLp.type = "lowpass";
    oscLp.frequency.value = 180;
    const oscGain = ctx.createGain();
    oscGain.gain.value = 0;
    osc.connect(oscLp).connect(oscGain).connect(this.master);
    osc.start();
    const gsrc = this.loop();
    const grindF = ctx.createBiquadFilter();
    grindF.type = "bandpass";
    grindF.frequency.value = 900;
    grindF.Q.value = 3;
    const grind = ctx.createGain();
    grind.gain.value = 0;
    gsrc.connect(grindF).connect(grind).connect(this.master);
    const whine = ctx.createOscillator();
    whine.type = "triangle";
    whine.frequency.value = 320;
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0;
    whine.connect(whineGain).connect(this.master);
    whine.start();
    this.drone = { lp, gain, osc, oscGain, grind, grindF, whine, whineGain };
    // Prairie wind.
    const wsrc = this.loop();
    const wf = ctx.createBiquadFilter();
    wf.type = "bandpass";
    wf.frequency.value = 500;
    wf.Q.value = 0.6;
    this.wind = ctx.createGain();
    this.wind.gain.value = 0.05;
    wsrc.connect(wf).connect(this.wind).connect(this.master);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(wf.frequency);
    lfo.start();
  }

  private loop(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 1.5);
    return s;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      localStorage.setItem("fh-muted", m ? "1" : "0");
    } catch {
      /* private mode: the choice lasts this visit */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** Continuous rig sound. */
  rig(on: boolean, rpm: number, wob: number, stress: number, slide: boolean, onBottom: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.12;
    const d = this.drone;
    const level = on ? 0.16 + 0.1 * wob : 0;
    d.gain.gain.setTargetAtTime(level, t, k);
    d.lp.frequency.setTargetAtTime(140 + rpm * 420 + (onBottom ? 120 : 0), t, k);
    d.osc.frequency.setTargetAtTime(34 + rpm * 38 + (slide ? 6 : 0), t, k);
    d.oscGain.gain.setTargetAtTime(on ? 0.05 + rpm * 0.05 : 0, t, k);
    d.grind.gain.setTargetAtTime(on && onBottom ? Math.min(0.35, stress * 0.3) : 0, t, 0.06);
    d.grindF.frequency.setTargetAtTime(700 + stress * 900, t, k);
    d.whine.frequency.setTargetAtTime(260 + wob * 140, t, k);
    d.whineGain.gain.setTargetAtTime(on && slide && onBottom ? 0.018 : 0, t, k);
  }

  ambient(level: number): void {
    if (!this.ctx) return;
    this.wind.gain.setTargetAtTime(level, this.ctx.currentTime, 0.5);
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo?: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private hit(dur: number, freq: number, vol: number, when = 0): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  click(): void {
    this.hit(0.03, 2400, 0.25);
  }

  clunk(): void {
    this.hit(0.18, 180, 0.9);
    this.blip(70, 0.25, "sine", 0.35);
  }

  formation(): void {
    this.blip(330, 0.5, "sine", 0.12);
    this.blip(495, 0.6, "sine", 0.08, 0.08);
  }

  alarm(): void {
    for (let i = 0; i < 3; i++) {
      this.blip(880, 0.12, "square", 0.06, i * 0.32);
      this.blip(660, 0.12, "square", 0.06, i * 0.32 + 0.15);
    }
  }

  good(): void {
    [392, 494, 587, 784].forEach((f, i) => this.blip(f, 0.9, "triangle", 0.09, i * 0.09));
  }

  bad(): void {
    this.blip(220, 0.9, "sawtooth", 0.06, 0, 110);
    this.blip(165, 1.1, "sine", 0.1, 0.1, 82);
  }

  cash(): void {
    this.blip(1318, 0.12, "triangle", 0.07);
    this.blip(1760, 0.3, "triangle", 0.07, 0.07);
  }

  creak(): void {
    if (!this.ctx) return;
    this.blip(520, 0.35, "sawtooth", 0.012, 0, 380);
  }
}
