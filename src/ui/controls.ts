/** Tactile controls: levers, a dial, and the instrument strips. Plain DOM and 2D canvas. */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

/** A vertical lever with notches: drag the handle, or tap the track. */
export class Lever {
  readonly root: HTMLElement;
  private handle: HTMLElement;
  private fill: HTMLElement;
  private readout: HTMLElement;
  private track: HTMLElement;
  value: number;
  disabled = false;
  onChange: (v: number) => void = () => {};
  onDetent: () => void = () => {};
  private lastDetent = -1;

  constructor(label: string, private fmt: (v: number) => string, initial: number, private markLabels: [string, string] = ["", ""], short = label) {
    this.value = initial;
    this.root = el("div", "lever");
    this.readout = el("div", "lever-readout");
    this.track = el("div", "lever-track");
    this.fill = el("div", "lever-fill");
    this.handle = el("div", "lever-handle", "<span></span>");
    for (let i = 0; i <= 10; i++) {
      const n = el("i", i % 5 === 0 ? "notch major" : "notch");
      n.style.bottom = `${i * 10}%`;
      this.track.appendChild(n);
    }
    const hi = el("div", "lever-mark hi", markLabels[1]);
    const lo = el("div", "lever-mark lo", markLabels[0]);
    this.track.append(this.fill, this.handle);
    // Phones show the short name (WOB): a driller's own word, and it fits.
    this.root.append(el("div", "ctl-label", `<span class="long">${label}</span><span class="short">${short}</span>`), this.readout, hi, this.track, lo);
    this.root.setAttribute("role", "slider");
    this.root.setAttribute("aria-label", label);
    this.root.tabIndex = 0;
    let dragging = false;
    const set = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      this.set(1 - (e.clientY - r.top) / r.height, true);
    };
    this.track.addEventListener("pointerdown", (e) => {
      if (this.disabled) return;
      dragging = true;
      this.track.setPointerCapture(e.pointerId);
      set(e);
      e.preventDefault();
    });
    this.track.addEventListener("pointermove", (e) => dragging && set(e));
    const end = () => { dragging = false; };
    this.track.addEventListener("pointerup", end);
    this.track.addEventListener("pointercancel", end);
    this.render();
  }

  set(v: number, user = false): void {
    v = Math.min(1, Math.max(0, v));
    if (Math.abs(v - this.value) < 1e-4 && !user) return;
    this.value = v;
    const d = Math.round(v * 20);
    if (user && d !== this.lastDetent) {
      this.lastDetent = d;
      this.onDetent();
    }
    if (user) this.onChange(v);
    this.render();
  }

  nudge(dv: number): void {
    if (!this.disabled) this.set(this.value + dv, true);
  }

  setDisabled(d: boolean): void {
    this.disabled = d;
    this.root.classList.toggle("disabled", d);
  }

  render(): void {
    this.handle.style.bottom = `${this.value * 100}%`;
    this.fill.style.height = `${this.value * 100}%`;
    this.readout.textContent = this.fmt(this.value);
    this.root.setAttribute("aria-valuenow", this.readout.textContent ?? "");
  }
}

/** A dial: drag around the ring to set an angle; the hub is a button or a readout. */
export class Dial {
  readonly root: HTMLElement;
  readonly hub: HTMLButtonElement;
  private needle: HTMLElement;
  private ring: HTMLElement;
  angle: number;
  onChange: (deg: number) => void = () => {};
  onDetent: () => void = () => {};
  private lastDetent = -1;

  constructor(labels: [string, string, string, string], initial: number, private step = 5, hubLabel = "") {
    this.angle = initial;
    this.root = el("div", "dial");
    this.ring = el("div", "dial-ring");
    for (let i = 0; i < 36; i++) {
      const t = el("i", i % 9 === 0 ? "tick major" : "tick");
      t.style.transform = `rotate(${i * 10}deg)`;
      this.ring.appendChild(t);
    }
    labels.forEach((l, i) => this.ring.appendChild(el("b", `dial-lab l${i}`, l)));
    this.needle = el("div", "dial-needle");
    this.ring.appendChild(this.needle);
    this.hub = el("button", "dial-hub", hubLabel);
    this.hub.type = "button";
    this.root.append(this.ring, this.hub);
    let dragging = false;
    const set = (e: PointerEvent) => {
      const r = this.ring.getBoundingClientRect();
      const a = (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI;
      this.set(a, true);
    };
    this.ring.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      dragging = true;
      this.ring.setPointerCapture(e.pointerId);
      set(e);
      e.preventDefault();
    });
    this.ring.addEventListener("pointermove", (e) => dragging && set(e));
    this.ring.addEventListener("pointerup", () => { dragging = false; });
    this.ring.addEventListener("pointercancel", () => { dragging = false; });
    this.render();
  }

  set(deg: number, user = false): void {
    const a = ((Math.round(deg / this.step) * this.step) % 360 + 360) % 360;
    if (a === this.angle && !user) return;
    const changed = a !== this.angle;
    this.angle = a;
    if (user && changed) {
      const d = Math.round(a / 15);
      if (d !== this.lastDetent) {
        this.lastDetent = d;
        this.onDetent();
      }
      this.onChange(a);
    }
    this.render();
  }

  render(): void {
    this.needle.style.transform = `rotate(${this.angle}deg)`;
  }
}

/** The gamma-ray log, scrolling with depth: cool (clean pay) to the left, hot (shale) to the right. */
export class GammaStrip {
  readonly canvas = el("canvas", "gamma");
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private drawnMd = -1;
  private drawnLen = -1;

  constructor() {
    this.ctx = this.canvas.getContext("2d")!;
  }

  /** Force the next draw (after a resize). */
  /** Size is read once here (on start and resize), never while drawing: a read there forces layout. */
  private cw = 0;
  private ch = 0;

  invalidate(): void {
    this.drawnMd = -1;
    this.cw = 0;
  }

  draw(log: { md: number; gamma: number }[], md: number, payCut = 75): void {
    // Nothing new to show: the bit hasn't moved a pixel's worth and no reading was added.
    if (Math.abs(md - this.drawnMd) < 1.5 && log.length === this.drawnLen) return;
    const dpr = Math.min(2, devicePixelRatio);
    if (this.cw === 0) {
      this.cw = this.canvas.clientWidth;
      this.ch = this.canvas.clientHeight;
    }
    const cw = this.cw, ch = this.ch;
    if (cw === 0) return;
    this.drawnMd = md;
    this.drawnLen = log.length;
    if (cw * dpr !== this.w || ch * dpr !== this.h) {
      this.w = this.canvas.width = Math.round(cw * dpr);
      this.h = this.canvas.height = Math.round(ch * dpr);
    }
    const c = this.ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cw, ch);
    const span = 700;
    const top = md - span * 0.85;
    const y = (m: number) => ((m - top) / span) * ch;
    const x = (g: number) => (Math.min(160, Math.max(0, g)) / 160) * (cw - 8) + 4;
    // Chart paper, printed in green.
    c.strokeStyle = "rgba(66,112,92,0.3)";
    c.lineWidth = 1;
    for (let g = 40; g < 160; g += 40) {
      c.beginPath();
      c.moveTo(x(g), 0);
      c.lineTo(x(g), ch);
      c.stroke();
    }
    for (let m = Math.ceil(top / 100) * 100; m < top + span; m += 100) {
      c.beginPath();
      c.moveTo(0, y(m));
      c.lineTo(cw, y(m));
      c.stroke();
    }
    // Pay cutoff.
    c.setLineDash([3, 3]);
    c.strokeStyle = "rgba(160,48,35,0.75)";
    c.beginPath();
    c.moveTo(x(payCut), 0);
    c.lineTo(x(payCut), ch);
    c.stroke();
    c.setLineDash([]);
    // Shaded trace: gold where clean.
    // (Before the first reading the log is empty: the loops below then draw nothing.)
    let i = Math.max(0, log.length - 1);
    while (i > 0 && log[i]!.md > top) i--;
    c.beginPath();
    c.moveTo(x(0), y(log[i]?.md ?? md));
    for (let k = i; k < log.length; k++) c.lineTo(x(log[k]!.gamma), y(log[k]!.md));
    c.lineTo(x(0), y(log[log.length - 1]?.md ?? md));
    c.closePath();
    const grd = c.createLinearGradient(0, 0, cw, 0);
    grd.addColorStop(0, "rgba(214,138,20,0.95)");
    grd.addColorStop(x(payCut) / cw, "rgba(232,168,56,0.85)");
    grd.addColorStop(Math.min(1, x(payCut) / cw + 0.05), "rgba(110,96,80,0.4)");
    grd.addColorStop(1, "rgba(110,96,80,0.4)");
    c.fillStyle = grd;
    c.fill();
    c.strokeStyle = "#2b1d13";
    c.lineWidth = 1.4;
    c.beginPath();
    for (let k = i; k < log.length; k++) {
      const p = log[k]!;
      if (k === i) c.moveTo(x(p.gamma), y(p.md));
      else c.lineTo(x(p.gamma), y(p.md));
    }
    c.stroke();
    // Bit depth.
    c.strokeStyle = "rgba(160,48,35,0.95)";
    c.beginPath();
    c.moveTo(0, y(md));
    c.lineTo(cw, y(md));
    c.stroke();
  }
}

/** Plan view: the lateral seen from above, inside its ±300 ft drilling corridor. */
export class PlanView {
  readonly canvas = el("canvas", "planview");
  private ctx: CanvasRenderingContext2D;

  constructor() {
    this.ctx = this.canvas.getContext("2d")!;
  }

  private key = "";
  private cw = 0;
  private ch = 0;

  invalidate(): void {
    this.key = "";
    this.cw = 0;
  }

  draw(path: { h: number; off: number }[], reach: number, corridor: number, bit: { h: number; off: number }): void {
    const dpr = Math.min(2, devicePixelRatio);
    if (this.cw === 0) {
      this.cw = this.canvas.clientWidth;
      this.ch = this.canvas.clientHeight;
    }
    const cw = this.cw, ch = this.ch;
    if (cw === 0) return;
    // Redraw only when the bit has moved visibly (or the size changed); resizing a canvas reallocates it.
    const key = `${cw}x${ch}:${path.length}:${Math.round(bit.h / 20)}:${Math.round(bit.off / 5)}`;
    if (key === this.key) return;
    this.key = key;
    const W = Math.round(cw * dpr), H = Math.round(ch * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pad = 8;
    const L = reach + 600;
    const x = (h: number) => pad + (h / L) * (cw - pad * 2);
    const yScale = (ch / 2 - 6) / (corridor * 1.6);
    const y = (o: number) => ch / 2 + o * yScale;
    c.fillStyle = "rgba(234,223,198,0.07)";
    c.fillRect(x(0), y(-corridor), x(L) - x(0), y(corridor) - y(-corridor));
    c.strokeStyle = "rgba(234,223,198,0.45)";
    c.setLineDash([4, 3]);
    c.lineWidth = 1;
    for (const o of [-corridor, corridor]) {
      c.beginPath();
      c.moveTo(x(0), y(o));
      c.lineTo(x(L), y(o));
      c.stroke();
    }
    c.strokeStyle = "rgba(241,195,106,0.7)";
    c.beginPath();
    c.moveTo(x(0), y(0));
    c.lineTo(x(reach + 573), y(0));
    c.stroke();
    c.setLineDash([]);
    // Setback / end of lateral.
    c.strokeStyle = "rgba(216,80,74,0.8)";
    c.beginPath();
    c.moveTo(x(reach + 573), 2);
    c.lineTo(x(reach + 573), ch - 2);
    c.stroke();
    c.strokeStyle = "#f3e9d6";
    c.lineWidth = 2;
    c.beginPath();
    path.forEach((p, i) => (i ? c.lineTo(x(p.h), y(p.off)) : c.moveTo(x(p.h), y(p.off))));
    c.lineTo(x(bit.h), y(bit.off));
    c.stroke();
    c.fillStyle = Math.abs(bit.off) > corridor ? "#d8504a" : "#ffe2a0";
    c.beginPath();
    c.arc(x(bit.h), y(bit.off), 3.2, 0, Math.PI * 2);
    c.fill();
  }
}
