/**
 * Keeps the frame rate by giving up resolution. It watches the time between frames, and when a run of
 * them comes in slow it draws fewer pixels; if that buys nothing (a phone in low-power mode holds every
 * page to 30 frames a second) it puts the pixels back and leaves things alone.
 */
export class Governor {
  private times: number[] = [];
  private level = 0;
  private before = 0;
  private done = false;

  /** `steps`: pixel ratios, sharpest first. */
  constructor(private steps: readonly number[], private slowMs = 24, private window = 50) {}

  get ratio(): number {
    return this.steps[this.level]!;
  }

  /** Feed one frame's interval; returns the new pixel ratio when it changes. */
  frame(ms: number): number | null {
    // A stall (a tab coming back, a shader compiling) says nothing about the usual frame.
    if (this.done || ms > 400) return null;
    this.times.push(ms);
    if (this.times.length < this.window) return null;
    const median = this.times.sort((a, b) => a - b)[this.window >> 1]!;
    this.times = [];
    if (this.before > 0 && median > this.before * 0.93) {
      this.done = true;
      this.level--;
      return this.ratio;
    }
    this.before = 0;
    if (median <= this.slowMs || this.level === this.steps.length - 1) return null;
    this.before = median;
    this.level++;
    return this.ratio;
  }
}
