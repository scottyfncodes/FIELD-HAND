/**
 * The game: one company, one lease, a well at a time. Explore, plan, rig up, drill, decide,
 * produce, and go again while the money lasts.
 */
import * as THREE from "three";
import { World } from "./world/world";
import { Sound } from "./audio/sound";
import { Dial, GammaStrip, Lever, PlanView, el } from "./ui/controls";
import {
  FORMATIONS, OFFSETS, PADS, PAY, emptyKnowledge, ground, maxLateralReach, prognosedQuality, prognosedThickness, prognosedTop,
  type Knowledge, type PadSite,
} from "./sim/geology";
import {
  CORRIDOR_FT, MAX_LATERAL_FT, PLAN_RADIUS, bitXY, callTD, makePlan, phaseOf, planXY, startDrill, step, timeScale, totalCost, tripForBit,
  type Drill, type DrillEvent, type Plan,
} from "./sim/drill";
import {
  COSTS, CREDIT_LINE, barrelsBetween, cash, dateOf, initialRate, monthOf, netback, oilPrice, openBook, post, pv10, rateAt, type Book,
} from "./sim/economy";
import { toWorldX, toWorldZ } from "./world/coords";
import { autoDrive } from "./sim/autodriller";

type Mode = "title" | "explore" | "plan" | "rigup" | "drill" | "result" | "production" | "over";

interface Well {
  pad: string;
  name: string;
  azi: number;
  ip: number;
  onlineHour: number;
  status: "producing" | "plugged";
  cost: number;
  payFt: number;
  lateralFt: number;
}

const money = (n: number) => (n < 0 ? "−$" : "$") + Math.round(Math.abs(n)).toLocaleString("en-US");
const moneyK = (n: number) => (Math.abs(n) >= 1e6 ? `${n < 0 ? "−" : ""}$${(Math.abs(n) / 1e6).toFixed(2)}M` : `${n < 0 ? "−" : ""}$${Math.round(Math.abs(n) / 1000).toLocaleString("en-US")}k`);
const ft = (n: number) => `${Math.round(n).toLocaleString("en-US")} ft`;
const MIN_TO_SPUD = 500_000;
const WELL_NAMES = ["Caprock Draw 14 No. 1H", "Caprock Draw 14 No. 2H", "Caprock Draw 14 No. 3H", "Caprock Draw 14 No. 4H"];

function newSeed(): string {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return [...a].map((v) => v.toString(16).padStart(8, "0")).join("");
}

export class Game {
  private world: World;
  private sound = new Sound();
  private ui: HTMLElement;
  private mode: Mode = "title";
  private seed: string;
  private book: Book;
  private k: Knowledge;
  private hours = 0;
  private wells: Well[] = [];
  private selected: string | null = null;
  private azi = 90;
  private plan: Plan | null = null;
  private drill: Drill | null = null;
  private chargedDrill = 0;
  private surveyOn = false;
  private lastTanker = 0;
  private lastCounty = 0;
  private hudT = 0;
  private toastBox!: HTMLElement;
  private sheet!: HTMLElement;
  private top!: HTMLElement;
  private stats!: Record<"cash" | "prod" | "price" | "date", HTMLElement>;
  private labels = new Map<string, HTMLElement>();
  private dh!: DrillHud;
  private titleEl!: HTMLElement;
  private ffwd: { left: number; total: number; done: () => void } | null = null;
  private drillIntro = true;
  private frameT = 1;
  private topBottom = 0;
  private labelPos = new THREE.Vector3();
  /** For automated checks: let the autodriller take the chair, and run time faster. */
  autopilot = false;
  speed = 1;

  constructor(world: World, ui: HTMLElement, seed = newSeed()) {
    this.world = world;
    this.ui = ui;
    this.seed = seed;
    this.book = openBook();
    this.k = emptyKnowledge();
    this.buildChrome();
    world.paintSurvey(seed, this.k);
    this.showTitle();
    addEventListener("keydown", (e) => this.key(e));
    const canvas = world.renderer.domElement;
    let down: { x: number; y: number; t: number } | null = null;
    canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; this.sound.unlock(); });
    canvas.addEventListener("pointerup", (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved < 8 && performance.now() - down.t < 500) this.tapWorld(e.clientX, e.clientY);
      down = null;
    });
  }

  // ── Chrome

  private buildChrome(): void {
    this.top = el("header", "topbar");
    const brand = el("div", "brand", `<span class="mark">BLACK GOLD</span><span class="sub">Field Hand</span>`);
    const stats = el("div", "stats");
    const stat = (label: string) => {
      const s = el("div", "stat");
      const v = el("b");
      s.append(el("span", "", label), v);
      stats.appendChild(s);
      return v;
    };
    this.stats = { cash: stat("Cash"), prod: stat("Production"), price: stat("WTI"), date: stat("Date") };
    this.stats.cash.parentElement!.classList.add("cash");
    const mute = el("button", "mute", "");
    mute.type = "button";
    const paintMute = () => {
      mute.textContent = this.sound.muted ? "Sound off" : "Sound on";
      mute.setAttribute("aria-pressed", String(!this.sound.muted));
    };
    paintMute();
    mute.onclick = () => {
      this.sound.unlock();
      this.sound.setMuted(!this.sound.muted);
      paintMute();
    };
    this.top.append(brand, stats, mute);
    this.sheet = el("section", "sheet");
    this.sheet.setAttribute("aria-live", "polite");
    this.toastBox = el("div", "toasts");
    const labelBox = el("div", "padlabels");
    for (const p of PADS) {
      const l = el("button", "padlabel", `<b>${p.id}</b><span></span>`);
      l.type = "button";
      l.onclick = () => { this.sound.unlock(); this.selectPad(p.id); };
      labelBox.appendChild(l);
      this.labels.set(p.id, l);
    }
    this.dh = new DrillHud(this.sound, this.world);
    this.ui.append(this.top, labelBox, this.dh.root, this.sheet, this.toastBox);
    this.refreshStats();
  }

  private refreshStats(): void {
    const c = cash(this.book);
    this.stats.cash.textContent = money(c);
    this.stats.cash.parentElement!.classList.toggle("neg", c < 0);
    this.stats.prod.textContent = `${Math.round(this.production()).toLocaleString("en-US")} BOPD`;
    this.stats.price.textContent = `$${oilPrice(this.seed, monthOf(this.hours)).toFixed(2)}`;
    this.stats.date.textContent = dateOf(this.hours);
  }

  private production(): number {
    return this.wells.reduce((s, w) => s + (w.status === "producing" ? rateAt(w.ip, this.hours - w.onlineHour) : 0), 0);
  }

  toast(text: string, kind: "info" | "good" | "bad" | "warn" = "info"): void {
    const t = el("div", `toast ${kind}`, text);
    this.toastBox.appendChild(t);
    while (this.toastBox.children.length > 3) this.toastBox.firstElementChild!.remove();
    setTimeout(() => t.classList.add("out"), 3200);
    setTimeout(() => t.remove(), 3700);
  }

  private card(title: string, body: string, actions: { label: string; primary?: boolean; disabled?: boolean; onClick: () => void; note?: string }[] = [], extra?: HTMLElement): void {
    this.sheet.innerHTML = "";
    this.sheet.className = "sheet show";
    const h = el("h2", "", title);
    const b = el("div", "body", body);
    this.sheet.append(h, b);
    if (extra) this.sheet.appendChild(extra);
    if (actions.length) {
      const row = el("div", "actions");
      for (const a of actions) {
        const btn = el("button", a.primary ? "btn primary" : "btn", a.label + (a.note ? `<small>${a.note}</small>` : ""));
        btn.type = "button";
        btn.disabled = !!a.disabled;
        btn.onclick = () => { this.sound.unlock(); this.sound.click(); a.onClick(); };
        row.appendChild(btn);
      }
      this.sheet.appendChild(row);
    }
  }

  private hideCard(): void {
    this.sheet.className = "sheet";
  }

  // ── Title

  private showTitle(): void {
    this.mode = "title";
    this.ui.classList.add("titling");
    this.titleEl = el("div", "title", `
      <div class="title-inner">
        <div class="kicker">Caprock Draw Unit · Ector County, Texas · 1988</div>
        <h1><span>BLACK GOLD</span></h1>
        <div class="subtitle">Field Hand</div>
        <p>Six hundred and forty acres of caliche and mesquite, and a mile and a half of rock between you and the Wolfcamp. Oil is at sixteen dollars. The bank is nervous.</p>
        <button class="btn primary big" type="button">Take the lease</button>
        <div class="fine">An experiment in miniature. Drag to turn the lease, pinch or scroll to zoom.</div>
      </div>`);
    this.ui.appendChild(this.titleEl);
    this.titleEl.querySelector("button")!.addEventListener("click", () => {
      this.sound.unlock();
      this.sound.click();
      this.titleEl.classList.add("out");
      this.ui.classList.remove("titling");
      setTimeout(() => this.titleEl.remove(), 700);
      this.enterExplore(true);
    });
  }

  // ── Explore

  private enterExplore(first = false): void {
    this.mode = "explore";
    this.world.showPlan(null);
    this.world.select(null);
    this.selected = null;
    this.ui.classList.remove("drilling");
    const free = PADS.filter((p) => !this.wells.some((w) => w.pad === p.id));
    const c = cash(this.book);
    const producing = this.wells.some((w) => w.status === "producing");
    if (free.length === 0) return this.endOfLease();
    if (c < MIN_TO_SPUD) {
      if (producing) {
        this.card("The account is thin", `The bank wants ${money(MIN_TO_SPUD)} on hand before it will let you spud another well. You have ${money(c)}. The pumpjacks will get you there if you give them time.`, [
          { label: "Let the wells pump for three months", primary: true, onClick: () => this.wait(24 * 91) },
        ]);
      } else {
        this.gameOver();
      }
      return;
    }
    const surveyBtn = { label: this.surveyOn ? "Hide survey map" : "Show survey map", onClick: () => this.toggleSurvey() };
    const seismic = this.k.seismic ? [] : [{ label: "Shoot 3D seismic", note: money(COSTS.seismic), onClick: () => this.shootSeismic() }];
    const intro = this.wells.length === 0;
    const title = intro ? "Caprock Draw Unit" : "Back on the lease";
    const body = intro
      ? `Four pad sites are staked, flagged in pink. Somewhere under all of them, at about 8,200 feet, lies the <em>Wolfcamp A</em>: forty feet of oil-bearing rock. <strong>Tap a pad</strong> to look at it. The survey map shows where the company thinks the rock is best.`
      : `${free.length} staked pad${free.length > 1 ? "s" : ""} left. ${this.k.seismic ? "The seismic map shows where the rock is thick and rich." : "Three old wells around the lease are all the company has to go on. Seismic would show more."} Tap a pad.`;
    this.card(title, body, [...seismic, surveyBtn]);
    if (first) {
      this.world.focus(0, 6, 50, 26, 1.8);
      setTimeout(() => { if (!this.surveyOn && this.mode === "explore") this.toggleSurvey(); }, 1400);
    }
  }

  private toggleSurvey(): void {
    this.surveyOn = !this.surveyOn;
    this.world.showSurvey(this.surveyOn);
    for (const b of this.sheet.querySelectorAll<HTMLButtonElement>(".btn")) {
      if (/survey map/i.test(b.textContent ?? "")) b.textContent = this.surveyOn ? "Hide survey map" : "Show survey map";
    }
  }

  private shootSeismic(): void {
    post(this.book, this.hours, "seismic", "3D seismic survey", -COSTS.seismic);
    this.refreshStats();
    this.hideCard();
    this.toast("The seismic crew is on the lease.");
    this.surveyOn = false;
    this.world.showSurvey(false);
    this.world.overview(1.2);
    this.world.shootSeismic(() => {
      this.k.seismic = true;
      this.world.paintSurvey(this.seed, this.k);
      this.surveyOn = true;
      this.world.showSurvey(true);
      this.sound.good();
      this.toast("Seismic processed: the sweet spots and a fault, in colour.", "good");
      if (this.selected) this.selectPad(this.selected);
      else this.enterExplore();
    });
    this.hours += 24 * 6;
  }

  private tapWorld(x: number, y: number): void {
    if (this.mode !== "explore" && this.mode !== "plan") return;
    const id = this.world.pickPad(x, y);
    if (id) this.selectPad(id);
  }

  private selectPad(id: string): void {
    if (this.mode !== "explore" && this.mode !== "plan") return;
    this.mode = "explore";
    this.selected = id;
    this.world.select(id);
    this.world.showPlan(null);
    const pad = PADS.find((p) => p.id === id)!;
    this.world.focus(toWorldX(pad.x), toWorldZ(pad.y), 16, 10);
    const well = this.wells.find((w) => w.pad === id);
    if (well) {
      if (well.status === "producing") {
        const q = rateAt(well.ip, this.hours - well.onlineHour);
        const cum = barrelsBetween(well.ip, 0, this.hours - well.onlineHour);
        this.card(well.name, `On pump. <strong>${Math.round(q)} barrels a day</strong>, ${Math.round(cum).toLocaleString("en-US")} barrels so far. Started at ${well.ip} a day. ${ft(well.lateralFt)} of lateral, ${Math.round((100 * well.payFt) / Math.max(1, well.lateralFt))}% of it in the pay. Cost ${money(well.cost)}.`, [
          { label: "Back to the lease", onClick: () => this.enterExplore() },
        ]);
      } else {
        this.card(well.name, `Plugged and abandoned. ${money(well.cost)} in the ground and nothing to show for it but a marker post. Its logs still tell the company where the pay lies nearby.`, [
          { label: "Back to the lease", onClick: () => this.enterExplore() },
        ]);
      }
      return;
    }
    const g = ground(this.seed);
    const top = prognosedTop(g, this.k, pad.x, pad.y);
    const q = prognosedQuality(g, this.k, pad.x, pad.y);
    const near = [...OFFSETS].sort((a, b) => Math.hypot(a.x - pad.x, a.y - pad.y) - Math.hypot(b.x - pad.x, b.y - pad.y))[0]!;
    const unc = this.k.seismic ? "± 15 ft" : "± 45 ft";
    const body = `
      <dl class="facts">
        <div><dt>Wolfcamp A</dt><dd>${ft(top)} <small>${unc}</small></dd></div>
        <div><dt>Rock under the pad</dt><dd>${this.k.seismic ? qualityWord(q) : "Unknown"}</dd></div>
        <div><dt>Nearest offset</dt><dd>${near.name} <small>${near.operator}, ${near.year}</small></dd></div>
      </dl>
      <p class="hint">${this.k.seismic ? "Steer the lateral through the warm colours on the survey map." : "Without seismic the map is a guess drawn between three old wells."}</p>`;
    this.card(pad.label, body, [
      { label: "Plan a well here", primary: true, onClick: () => this.enterPlan(pad) },
      { label: "Back", onClick: () => { this.world.overview(); this.enterExplore(); } },
    ]);
  }

  // ── Plan

  private enterPlan(pad: PadSite): void {
    this.mode = "plan";
    this.selected = pad.id;
    // Start pointed at the longest, richest line the company can see.
    const g = ground(this.seed);
    let best = -1;
    for (let a = 0; a < 360; a += 15) {
      const reach = Math.min(MAX_LATERAL_FT, maxLateralReach(pad.x, pad.y, a) - PLAN_RADIUS);
      if (reach < 1500) continue;
      let s = 0;
      for (let h = PLAN_RADIUS; h < PLAN_RADIUS + reach; h += 250) {
        const r = (a * Math.PI) / 180;
        s += prognosedQuality(g, this.k, pad.x + Math.sin(r) * h, pad.y + Math.cos(r) * h);
      }
      if (s > best) {
        best = s;
        this.azi = a;
      }
    }
    if (!this.surveyOn) this.toggleSurvey();
    this.renderPlanCard();
    const a = (this.azi * Math.PI) / 180, mid = (PLAN_RADIUS + (this.plan?.reach ?? 3000)) / 2;
    const span = (PLAN_RADIUS + (this.plan?.reach ?? 3000)) / 100;
    this.world.focus(toWorldX(pad.x + Math.sin(a) * mid), toWorldZ(pad.y + Math.cos(a) * mid), span / 2 + 6, span / 3 + 6);
  }

  private planDial: Dial | null = null;

  private renderPlanCard(): void {
    const pad = PADS.find((p) => p.id === this.selected)!;
    const g = ground(this.seed);
    this.plan = makePlan(g, this.k, pad, this.azi);
    this.world.showPlan(this.plan);
    const extra = el("div", "planner");
    const dial = new Dial(["N", "E", "S", "W"], this.azi, 15, `${this.azi}°`);
    dial.hub.disabled = true;
    dial.onDetent = () => this.sound.click();
    dial.onChange = (a) => {
      this.azi = a;
      dial.hub.textContent = `${a}°`;
      this.plan = makePlan(g, this.k, pad, a);
      this.world.showPlan(this.plan);
      paint();
    };
    this.planDial = dial;
    const info = el("div", "planinfo");
    const strip = el("div", "qstrip");
    extra.append(dial.root, info);
    const paint = () => {
      const p = this.plan!;
      const cells: number[] = [];
      for (let i = 0; i < 16; i++) {
        const h = PLAN_RADIUS + (p.reach * (i + 0.5)) / 16;
        const [x, y] = planXY(p, h, 0);
        cells.push(prognosedQuality(g, this.k, x, y) * (prognosedThickness(g, this.k, x, y) / 44));
      }
      strip.innerHTML = cells.map((v) => `<i style="background:${this.k.seismic ? rampCss(v) : "rgba(243,233,214,0.14)"}"></i>`).join("");
      const avg = cells.reduce((a, b) => a + b, 0) / cells.length;
      const word = this.k.seismic ? qualityWord(avg) : "No seismic";
      const estDays = (60 + 26 + p.reach / 80 + 10) / 24;
      const drillCost = estDays * 24 * COSTS.spreadPerHour + 2 * COSTS.bit + 70_000;
      const afe = COSTS.moveIn + drillCost + COSTS.casing + COSTS.completion;
      const short = p.reach < 1600;
      info.innerHTML = `
        <dl class="facts tight">
          <div><dt>Lateral</dt><dd>${ft(p.reach)}${p.reach >= MAX_LATERAL_FT - 1 ? "" : ` <small>to the setback</small>`}</dd></div>
          <div><dt>Land at</dt><dd>${ft(p.landTvd)} <small>TVD</small></dd></div>
          <div><dt>Kick off</dt><dd>${ft(p.kop)}</dd></div>
          <div><dt>AFE</dt><dd>${moneyK(afe)} <small>est.</small></dd></div>
        </dl>
        <div class="qlabel"><span>Rock along the lateral</span><b>${word}</b></div>`;
      info.appendChild(strip);
      if (short) info.insertAdjacentHTML("beforeend", `<p class="warn">Short lateral: the lease line is close this way.</p>`);
      const go = this.sheet.querySelector<HTMLButtonElement>(".btn.primary");
      if (go) go.disabled = p.reach < 600 || cash(this.book) < MIN_TO_SPUD;
    };
    this.card(`Plan · ${pad.label}`, `Turn the dial to aim the lateral. It kicks off near ${ft(this.plan.kop)}, curves through ninety degrees and runs out along the line on the map.`, [
      { label: "Rig up and spud", note: money(COSTS.moveIn), primary: true, onClick: () => this.rigUp() },
      { label: "Back", onClick: () => this.selectPad(pad.id) },
    ], extra);
    paint();
  }

  // ── Rig up

  private rigUp(): void {
    if (!this.plan) return;
    this.mode = "rigup";
    const plan = this.plan;
    post(this.book, this.hours, "move-in", `${plan.pad.label}: road, pad and rig move`, -COSTS.moveIn);
    this.hours += 24 * 4;
    this.refreshStats();
    this.world.showPlan(null);
    this.world.showSurvey(false);
    this.surveyOn = false;
    this.world.select(null);
    this.card("Moving in", "Dozers are cutting the lease road and building the pad. The rig follows on three trucks.", []);
    const p = this.world.pads.get(plan.pad.id)!;
    this.world.focus(p.x, p.z, 13, 9, 1.4);
    this.world.buildRoad(plan.pad.id, 2.6, () => {
      this.sound.clunk();
      this.world.rigUp(plan.pad.id, () => {
        this.sound.clunk();
        this.toast("Rigged up. Spud.", "good");
        setTimeout(() => this.startDrilling(), 700);
      });
    });
  }

  // ── Drill

  private startDrilling(): void {
    if (!this.plan) return;
    this.mode = "drill";
    this.hideCard();
    this.ui.classList.add("drilling");
    this.drill = startDrill(this.seed, this.plan);
    this.chargedDrill = totalCost(this.drill);
    post(this.book, this.hours, "drilling", "Drilling", -this.chargedDrill);
    const name = WELL_NAMES[this.wells.length] ?? `Caprock Draw No. ${this.wells.length + 1}H`;
    this.dh.start(this.drill, name, {
      trip: () => { if (this.drill) { tripForBit(this.drill); this.sound.clunk(); this.toast("Tripping out for a new bit."); } },
      td: () => { if (this.drill && this.drill.landed) callTD(this.drill, "You called TD."); },
    });
    const cut = this.world.openSection(this.seed, this.k, this.plan, () => {
      if (this.drillIntro && !this.autopilot) {
        this.dh.intro(() => { this.drillIntro = false; });
      }
    });
    this.dh.setSection(cut.labelAnchors);
  }

  private drillFrame(dt: number): void {
    const d = this.drill!;
    const paused = this.dh.paused;
    if (!paused && this.world.section) {
      const gameDt = dt * timeScale(d) * this.speed;
      const n = Math.ceil(gameDt / 0.08);
      for (let i = 0; i < n && d.status !== "td"; i++) {
        if (this.autopilot) autoDrive(d, this.k, { tdAt: 2400 });
        step(d, this.k, gameDt / n);
      }
      // Money flows both ways while the rig runs.
      const c = totalCost(d);
      post(this.book, this.hours, "drilling", "Drilling", -(c - this.chargedDrill));
      this.chargedDrill = c;
      this.advanceClock(gameDt);
      if (cash(this.book) < -CREDIT_LINE && d.status !== "td") {
        callTD(d, "The bank called the note: the credit line was spent.");
        this.toast("The bank has called the note. TD.", "bad");
        this.sound.alarm();
      }
      for (const ev of d.events) this.drillEvent(ev, d);
      d.events.length = 0;
    }
    this.dh.frame(d, dt, this.hours, cash(this.book));
    this.world.insets = this.dh.insets();
    const phase = phaseOf(d);
    this.world.followBit(d, phase, dt, this.dh.surface);
    this.world.setShake(d.status === "drilling" && d.wob > 0.03 ? d.stress : 0);
    const onBottom = d.status === "drilling" && d.wob >= 0.03 && d.wear < 1;
    this.sound.rig(true, d.status === "drilling" ? (d.slide ? 0.15 : d.rpm) : 0.3, d.wob, d.stress, d.slide, onBottom);
    if (d.status === "td" && !paused) this.finishDrilling();
  }

  private drillEvent(ev: DrillEvent, d: Drill): void {
    switch (ev.kind) {
      case "top":
        this.sound.formation();
        this.toast(ev.text);
        this.dh.flash(ev.formation ?? 0);
        break;
      case "incident":
        this.sound.alarm();
        this.toast(ev.text, "bad");
        break;
      case "kick-warn":
        this.sound.alarm();
        this.toast(ev.text, "warn");
        break;
      case "bit-dead":
        this.sound.bad();
        this.toast(ev.text, "bad");
        break;
      case "trip-done":
        this.sound.clunk();
        this.toast(ev.text, "good");
        break;
      case "landed":
        this.sound.good();
        this.toast(ev.text, d.inPay ? "good" : "warn");
        break;
      case "pay-in":
        this.sound.formation();
        this.toast(ev.text, "good");
        break;
      case "pay-out":
        this.sound.bad();
        this.toast(ev.text, "warn");
        break;
      case "setback":
        this.toast(ev.text);
        break;
      default:
        this.toast(ev.text);
    }
  }

  private finishDrilling(): void {
    const d = this.drill!;
    this.mode = "result";
    this.sound.rig(false, 0, 0, 0, false, false);
    post(this.book, this.hours, "casing", "Casing and cement", -COSTS.casing);
    this.refreshStats();
    this.dh.stop();
    this.world.setShake(0);
    // What the hole logged, the company now knows.
    for (const l of d.logged) this.k.controls.push({ x: l.x, y: l.y, top: l.top });
    this.world.closeSection(() => {
      this.ui.classList.remove("drilling");
      const p = this.world.pads.get(d.plan.pad.id)!;
      this.world.focus(p.x, p.z, 13, 9, 1.2);
      this.showResult(d);
    });
  }

  private showResult(d: Drill): void {
    const ip = initialRate(d.effFt);
    const price = oilPrice(this.seed, monthOf(this.hours));
    const wellCost = COSTS.moveIn + totalCost(d) + COSTS.casing;
    const pct = Math.round((100 * d.payFt) / Math.max(1, d.lateralFt));
    const firstYear = barrelsBetween(ip, 0, 8760) * netback(price);
    const value = pv10(ip, price);
    const dry = ip < 25;
    const verdict = dry ? "A dry hole" : ip < 120 ? "A marginal well" : ip < 300 ? "A good well" : "A gusher, by Wolfcamp standards";
    const rows = [
      ["Move-in, road and pad", COSTS.moveIn],
      ["Rig time", d.costs.spread],
      [`Bits (${d.bits})`, d.costs.bits],
      ["Mud", d.costs.mud],
      ["Trouble", d.costs.trouble],
      ["Casing and cement", COSTS.casing],
    ] as const;
    const table = `<table class="costs">${rows.map(([k, v]) => `<tr${k === "Trouble" && v > 0 ? ' class="bad"' : ""}><td>${k}</td><td>${money(v)}</td></tr>`).join("")}<tr class="total"><td>The well so far</td><td>${money(wellCost)}</td></tr></table>`;
    const body = `
      <p class="lede">${d.tdReason} TD at ${ft(d.md)} measured depth, ${(d.hours / 24).toFixed(1)} days on the well.</p>
      <dl class="facts">
        <div><dt>Lateral</dt><dd>${ft(d.lateralFt)}</dd></div>
        <div><dt>In the pay</dt><dd>${ft(d.payFt)} <small>${pct}%</small></dd></div>
        <div><dt>Initial rate</dt><dd class="big">${ip} <small>BOPD</small></dd></div>
      </dl>
      ${table}
      <p class="hint">${dry ? "No oil worth the pipe. Plugging it is the only sensible thing." : `Completing costs ${money(COSTS.completion)}. At $${price.toFixed(2)} a barrel this well would net about <strong>${moneyK(firstYear)}</strong> in its first year, and is worth about <strong>${moneyK(value)}</strong> over ten (PV10).`}</p>`;
    this.wellCost = wellCost;
    this.card(verdict, body, dry
      ? [{ label: "Plug and abandon", note: money(COSTS.plugAndAbandon), primary: true, onClick: () => this.complete(false) }]
      : [
          { label: "Complete and put on pump", note: money(COSTS.completion), primary: true, onClick: () => this.complete(true) },
          { label: "Plug and abandon", note: money(COSTS.plugAndAbandon), onClick: () => this.complete(false) },
        ]);
    if (dry) this.sound.bad();
    else this.sound.good();
  }

  private wellCost = 0;

  private complete(producing: boolean): void {
    const d = this.drill!;
    this.mode = "production";
    const name = WELL_NAMES[this.wells.length] ?? `Caprock Draw No. ${this.wells.length + 1}H`;
    const ip = producing ? initialRate(d.effFt) : 0;
    const cost = this.wellCost + (producing ? COSTS.completion : COSTS.plugAndAbandon);
    post(this.book, this.hours, producing ? "completion" : "abandonment", `${name}: ${producing ? "completion" : "plug and abandon"}`, -(producing ? COSTS.completion : COSTS.plugAndAbandon));
    this.hours += 24 * (producing ? 10 : 3);
    this.wells.push({ pad: d.plan.pad.id, name, azi: d.plan.azi, ip, onlineHour: this.hours, status: producing ? "producing" : "plugged", cost, payFt: d.payFt, lateralFt: d.lateralFt });
    this.drill = null;
    this.refreshStats();
    this.hideCard();
    this.world.finishWell(d.plan.pad.id, producing, () => {
      if (!producing) {
        this.card("Plugged", `${name} is cemented and capped. ${money(cost)} spent. What it logged stays with the company: the next prognosis near ${d.plan.pad.label} is better for it.`, [
          { label: "Back to the lease", primary: true, onClick: () => { this.world.overview(); this.enterExplore(); } },
        ]);
        return;
      }
      this.sound.good();
      this.world.showField(d.plan.pad.id);
      this.card("First oil", `${name} is on pump at <strong>${ip} barrels a day</strong>. The pumper's truck makes its rounds; the tankers start calling at the battery.`);
      this.world.tankerRun();
      this.wait(24 * 61, () => {
        this.card("Two months on", `${name} has made ${Math.round(barrelsBetween(ip, 0, this.hours - this.wells[this.wells.length - 1]!.onlineHour)).toLocaleString("en-US")} barrels. The field's revenue goes into the account as it comes.`, [
          { label: "Back to the lease", primary: true, onClick: () => { this.world.overview(); this.enterExplore(); } },
        ]);
      });
    });
  }

  /** Let time pass on the lease (pumps pumping, cash coming in), quickly. */
  private wait(hours: number, done?: () => void): void {
    this.mode = "production";
    if (!done) this.card("Pumping", "The wells pump. The tankers come and go.", []);
    this.ffwd = { left: hours, total: hours, done: done ?? (() => this.enterExplore()) };
  }

  private advanceClock(dh: number): void {
    const h0 = this.hours, h1 = h0 + dh;
    let income = 0;
    for (const w of this.wells) {
      if (w.status !== "producing") continue;
      income += barrelsBetween(w.ip, h0 - w.onlineHour, h1 - w.onlineHour) * netback(oilPrice(this.seed, monthOf(h0)));
    }
    if (income) post(this.book, h0, "oil sales", "Oil sales", income);
    this.hours = h1;
  }

  // ── Ends

  private value(): number {
    const price = oilPrice(this.seed, monthOf(this.hours));
    return cash(this.book) + this.wells.reduce((s, w) => s + (w.status === "producing" ? pv10(w.ip, price, this.hours - w.onlineHour) : 0), 0);
  }

  private summary(): string {
    const prod = this.wells.filter((w) => w.status === "producing").length;
    return `${this.wells.length} well${this.wells.length === 1 ? "" : "s"} drilled, ${prod} producing at ${Math.round(this.production())} barrels a day. Cash ${money(cash(this.book))}; company value <strong>${moneyK(this.value())}</strong> (cash plus ten years of production at today's price, discounted). Started with $2.40M.`;
  }

  private endOfLease(): void {
    this.mode = "over";
    this.world.overview();
    this.card("The lease is drilled up", this.summary(), [
      { label: "Start a new company", primary: true, onClick: () => location.reload() },
    ]);
  }

  private gameOver(): void {
    this.mode = "over";
    this.world.overview();
    this.sound.bad();
    this.card("The bank takes the lease", `${money(cash(this.book))} in the account and nothing pumping. ${this.summary()}<br><br>Contract work (hauling, surveying, well servicing) is how a busted company climbs back. It is the next experiment.`, [
      { label: "Start a new company", primary: true, onClick: () => location.reload() },
    ]);
  }

  // ── Frame and input

  update(dt: number): void {
    let rotary = 0, block: number | undefined, shake = 0, padId: string | undefined;
    if (this.mode === "drill" && this.drill) {
      this.drillFrame(dt);
      const d = this.drill;
      if (d) {
        padId = d.plan.pad.id;
        rotary = d.status === "drilling" && d.wob > 0.03 ? (d.slide ? 0 : 0.3 + d.rpm) : 0;
        block = 1 - (d.md % 93) / 93;
        shake = d.stress;
      }
    } else {
      this.sound.ambient(this.mode === "title" ? 0.04 : 0.06);
    }
    if (this.ffwd) {
      const f = this.ffwd;
      const step = Math.min(f.left, (f.total / 4.5) * dt);
      this.advanceClock(step);
      f.left -= step;
      if (f.left <= 0) {
        this.ffwd = null;
        this.sound.cash();
        f.done();
      }
    }
    // The field's life: tankers to the battery, the odd pickup on the county road.
    const now = performance.now() / 1000;
    const prod = this.production();
    if (prod > 0 && now - this.lastTanker > Math.max(7, 40 - prod / 25) && this.mode !== "drill") {
      this.lastTanker = now;
      this.world.tankerRun();
    }
    if (now - this.lastCounty > 22 && this.mode !== "drill") {
      this.lastCounty = now;
      this.world.countyTraffic();
    }
    if (this.mode === "title") {
      const c = this.world.controls;
      c.autoRotate = true;
      c.autoRotateSpeed = 0.35;
    } else this.world.controls.autoRotate = false;
    // The chrome's edges are measured a few times a second (enough to follow the sheet's 0.35 s
    // slide), not every frame: each read after a DOM write forces a layout.
    this.frameT += dt;
    if (this.frameT > 0.2) {
      this.frameT = 0;
      const sheetOn = this.sheet.classList.contains("show");
      this.topBottom = this.top.getBoundingClientRect().bottom;
      this.world.frame = {
        top: this.mode === "title" ? 0 : this.topBottom,
        bottom: sheetOn ? Math.max(0, innerHeight - this.sheet.getBoundingClientRect().top) * (innerWidth < 700 ? 1 : 0) : 0,
      };
    }
    this.world.update(dt, { rotary, ...(block !== undefined ? { block } : {}), shake, ...(padId ? { padId } : {}) });
    this.hudT += dt;
    if (this.hudT > 0.12) {
      this.hudT = 0;
      this.refreshStats();
    }
    this.placeLabels();
  }

  private placeLabels(): void {
    const show = this.mode === "explore" || this.mode === "plan" || this.mode === "production" || this.mode === "over";
    for (const [id, l] of this.labels) {
      const p = this.world.pads.get(id)!;
      const s = show ? this.world.project(this.labelPos.set(p.x, p.y + 3.2, p.z)) : null;
      const topLimit = this.topBottom + 40;
      if (!s || s.y < topLimit || s.x < 20 || s.x > innerWidth - 20) {
        if (l.style.display !== "none") l.style.display = "none";
        continue;
      }
      if (l.style.display) l.style.display = "";
      const tf = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) translate(-50%, -100%)`;
      if (l.style.transform !== tf) l.style.transform = tf;
      const w = this.wells.find((x) => x.pad === id);
      const span = l.querySelector("span")!;
      const txt = w ? (w.status === "producing" ? `${Math.round(rateAt(w.ip, this.hours - w.onlineHour))} BOPD` : "P&A") : "Staked";
      if (span.textContent !== txt) span.textContent = txt;
      l.classList.toggle("sel", id === this.selected);
      l.classList.toggle("done", !!w);
      l.classList.toggle("dry", w?.status === "plugged");
    }
  }

  private key(e: KeyboardEvent): void {
    if (this.mode === "drill" && this.drill) this.dh.key(e);
  }
}

function qualityWord(v: number): string {
  return v > 0.72 ? "Excellent" : v > 0.55 ? "Good" : v > 0.4 ? "Fair" : v > 0.28 ? "Poor" : "Lean";
}

function rampCss(v: number): string {
  const stops: [number, [number, number, number]][] = [[0, [96, 104, 104]], [0.35, [150, 140, 110]], [0.55, [226, 186, 104]], [0.75, [222, 120, 48]], [1, [164, 36, 22]]];
  v = Math.min(1, Math.max(0, v * 1.05));
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i]!, [t0, c0] = stops[i - 1]!;
    if (v <= t1) {
      const f = (v - t0) / (t1 - t0);
      return `rgb(${c0.map((c, j) => Math.round(c + (c1[j]! - c) * f)).join(",")})`;
    }
  }
  return "rgb(158,40,26)";
}

// ── The drilling HUD

interface DrillActions {
  trip: () => void;
  td: () => void;
}

class DrillHud {
  readonly root = el("div", "drillhud");
  paused = false;
  surface = false;
  private d: Drill | null = null;
  private wob: Lever;
  private rpm: Lever;
  private dial: Dial;
  private gamma = new GammaStrip();
  private planView = new PlanView();
  private head = el("div", "dtop");
  private coach = el("div", "coach");
  private gauges = el("div", "gauges");
  private mudBar = el("div", "mud");
  private gaugeEls: Record<string, { bar: HTMLElement; val: HTMLElement; cell: HTMLElement }> = {};
  private flabels = el("div", "flabels");
  private anchors: { name: string; y: number; formation: number }[] = [];
  private flEls: HTMLElement[] = [];
  private btnTrip: HTMLButtonElement;
  private btnTD: HTMLButtonElement;
  private btnSurface: HTMLButtonElement;
  private mudVal = el("b");
  private actions: DrillActions | null = null;
  private slideBtn: HTMLButtonElement;
  private introEl: HTMLElement | null = null;
  private flashF = -1;
  private flashT = 0;
  private headEls!: Record<"name" | "phase" | "md" | "tvd" | "inc" | "day" | "well" | "cash", HTMLElement> & { cashCell: HTMLElement };
  private coachText = "";
  private layoutDirty = true;
  private cachedInsets = { top: 0, bottom: 0 };
  private mudEls!: { win: HTMLElement; next: HTMLElement; mw: HTMLElement; tgt: HTMLElement };

  constructor(private sound: Sound, private world: World) {
    this.wob = new Lever("Weight on bit", (v) => `${Math.round(v * 60)} klb`, 0.35, ["0", "60"]);
    this.rpm = new Lever("Rotary", (v) => `${Math.round(v * 180)} rpm`, 0.5, ["0", "180"]);
    this.dial = new Dial(["HS", "R", "LS", "L"], 0, 5, "ROTATE");
    this.slideBtn = this.dial.hub;
    for (const l of [this.wob, this.rpm]) l.onDetent = () => this.sound.click();
    this.dial.onDetent = () => this.sound.click();
    this.wob.onChange = (v) => { if (this.d) this.d.wob = v; };
    this.rpm.onChange = (v) => { if (this.d) this.d.rpm = v; };
    this.dial.onChange = (a) => { if (this.d) this.d.toolface = a; };
    this.slideBtn.onclick = () => this.toggleSlide();

    const g = (key: string, label: string) => {
      const cell = el("div", `gauge g-${key}`);
      const val = el("b");
      const bar = el("i");
      const track = el("div", "gtrack");
      track.appendChild(bar);
      cell.append(el("span", "", label), val, track);
      cell.title = label;
      this.gauges.appendChild(cell);
      this.gaugeEls[key] = { bar, val, cell };
    };
    g("rop", "ROP");
    g("vib", "Vibration");
    g("bit", "Bit wear");
    g("hole", "Cuttings");

    const mudMinus = el("button", "mudbtn", "−");
    const mudPlus = el("button", "mudbtn", "+");
    mudMinus.type = mudPlus.type = "button";
    mudMinus.setAttribute("aria-label", "Cut mud weight");
    mudPlus.setAttribute("aria-label", "Weight up mud");
    mudMinus.onclick = () => this.mud(-0.1);
    mudPlus.onclick = () => this.mud(0.1);
    const mudScale = el("div", "mudscale", `<div class="win"></div><div class="win next"></div><div class="mw"></div><div class="tgt"></div>`);
    const mudHead = el("div", "mudhead");
    mudHead.append(el("span", "", "Mud weight"), this.mudVal);
    this.mudBar.append(mudHead, el("div", "mudrow"));
    this.mudBar.querySelector(".mudrow")!.append(mudMinus, mudScale, mudPlus);
    this.mudEls = {
      win: mudScale.querySelector(".win:not(.next)")!,
      next: mudScale.querySelector(".win.next")!,
      mw: mudScale.querySelector(".mw")!,
      tgt: mudScale.querySelector(".tgt")!,
    };
    addEventListener("resize", () => {
      this.layoutDirty = true;
      this.gamma.invalidate();
      this.planView.invalidate();
    });

    this.btnTrip = el("button", "btn small", "Trip for bit");
    this.btnTD = el("button", "btn small primary", "Call TD");
    this.btnSurface = el("button", "btn small ghost", "Surface");
    for (const b of [this.btnTrip, this.btnTD, this.btnSurface]) b.type = "button";
    this.btnTrip.onclick = () => this.actions?.trip();
    this.btnTD.onclick = () => this.actions?.td();
    this.btnSurface.onclick = () => {
      this.surface = !this.surface;
      this.btnSurface.textContent = this.surface ? "Bit" : "Surface";
    };

    const side = el("div", "side");
    side.append(el("div", "fig", "<span>Plan view</span>"), this.planView.canvas, el("div", "fig", "<span>Gamma ray</span><em>API</em>"), this.gamma.canvas);
    const console = el("div", "console");
    const mid = el("div", "mid");
    mid.append(this.dial.root, el("div", "ctl-label", "Toolface · tap hub to slide"));
    const right = el("div", "btns");
    right.append(this.btnTrip, this.btnTD, this.btnSurface);
    console.append(this.wob.root, mid, this.rpm.root);
    const deck = el("div", "deck");
    deck.append(this.gauges, this.mudBar, console, right);
    this.root.append(this.head, this.coach, side, this.flabels, deck);
  }

  start(d: Drill, name: string, actions: DrillActions): void {
    this.d = d;
    this.actions = actions;
    this.paused = false;
    this.surface = false;
    this.btnSurface.textContent = "Surface";
    this.wob.set(d.wob);
    this.rpm.set(d.rpm);
    this.dial.set(d.toolface);
    this.setSlide(false);
    this.head.innerHTML = `
      <div class="well"><b></b><span></span></div>
      <div class="nums">
        <div><span>MD</span><b></b></div>
        <div><span>TVD</span><b></b></div>
        <div><span>Inc</span><b></b></div>
        <div class="wide"><span>Day</span><b></b></div>
        <div class="wide"><span>Well</span><b></b></div>
        <div class="cashcell"><span>Cash</span><b></b></div>
      </div>`;
    const bs = this.head.querySelectorAll("b");
    this.headEls = { name: bs[0]!, phase: this.head.querySelector(".well span")!, md: bs[1]!, tvd: bs[2]!, inc: bs[3]!, day: bs[4]!, well: bs[5]!, cash: bs[6]!, cashCell: this.head.querySelector(".cashcell")! };
    this.headEls.name.textContent = name;
    this.coachText = "";
    this.layoutDirty = true;
    this.gamma.invalidate();
    this.planView.invalidate();
  }

  setSection(anchors: { name: string; y: number; formation: number }[]): void {
    this.anchors = anchors;
    this.flabels.innerHTML = "";
    this.flEls = anchors.map((a) => {
      const e = el("div", "flabel", a.name);
      this.flabels.appendChild(e);
      return e;
    });
  }

  intro(done: () => void): void {
    this.paused = true;
    const box = el("div", "intro", `
      <h3>Spud</h3>
      <ol>
        <li><b>Make hole.</b> Lean on the weight and spin the table until the ROP stops climbing. If the rig shakes, you're past the rock's sweet spot: ease off.</li>
        <li><b>Mind the mud.</b> Keep the needle inside the pale window. Too light and the well kicks; too heavy and the rock drinks it. It takes time to change, so look ahead.</li>
        <li><b>Steer.</b> Near the kick-off point, set the toolface and tap the hub to <em>slide</em>: the motor bends the hole that way. Rotate to hold. Land in the gold band and stay in it: the gamma log reads cool in the pay.</li>
      </ol>
      <button class="btn primary" type="button">Make hole</button>`);
    box.querySelector("button")!.addEventListener("click", () => {
      this.sound.click();
      box.remove();
      this.introEl = null;
      this.paused = false;
      done();
    });
    this.introEl = box;
    this.root.appendChild(box);
  }

  /** How much of the screen the HUD covers above and below the section. */
  insets(): { top: number; bottom: number } {
    // Measured only when the layout can have changed (new coach line, resize): a layout read after
    // the frame's DOM writes would force the browser to lay the page out again, every frame.
    if (this.layoutDirty) {
      this.layoutDirty = false;
      const deck = this.root.querySelector(".deck")!.getBoundingClientRect();
      const coach = this.coach.getBoundingClientRect();
      const landscape = innerWidth > innerHeight && innerHeight < 520;
      this.cachedInsets = { top: coach.bottom + 6, bottom: landscape ? 0 : Math.max(0, innerHeight - deck.top + 6) };
    }
    return this.cachedInsets;
  }

  stop(): void {
    this.introEl?.remove();
    this.d = null;
  }

  flash(f: number): void {
    this.flashF = f;
    this.flashT = 2.5;
  }

  private toggleSlide(): void {
    if (!this.d) return;
    this.setSlide(!this.d.slide);
    this.sound.clunk();
  }

  private setSlide(on: boolean): void {
    if (this.d) this.d.slide = on;
    this.slideBtn.textContent = on ? "SLIDING" : "ROTATE";
    this.slideBtn.classList.toggle("on", on);
    this.rpm.setDisabled(on);
  }

  private mud(dv: number): void {
    if (!this.d) return;
    this.d.mwTarget = Math.round(Math.min(14, Math.max(8.4, this.d.mwTarget + dv)) * 10) / 10;
    this.sound.click();
  }

  key(e: KeyboardEvent): void {
    const k = e.key;
    if (k === "ArrowUp" || k === "w") this.wob.nudge(0.05);
    else if (k === "ArrowDown" || k === "s") this.wob.nudge(-0.05);
    else if (k === "ArrowRight" || k === "d") this.rpm.nudge(0.05);
    else if (k === "ArrowLeft" || k === "a") this.rpm.nudge(-0.05);
    else if (k === "q") this.dial.set(this.dial.angle - 15, true);
    else if (k === "e") this.dial.set(this.dial.angle + 15, true);
    else if (k === " ") this.toggleSlide();
    else if (k === "=" || k === "+") this.mud(0.1);
    else if (k === "-") this.mud(-0.1);
    else return;
    e.preventDefault();
  }

  frame(d: Drill, dt: number, hours: number, cashNow: number): void {
    // Keep the controls honest if the sim changed them (a trip ends a slide; the autodriller drives).
    if (d.slide !== this.slideBtn.classList.contains("on")) this.setSlide(d.slide);
    this.wob.set(d.wob);
    this.rpm.set(d.rpm);
    this.dial.set(d.toolface);
    const f = FORMATIONS[d.formation]!;
    const phase = phaseOf(d);
    const busy = d.status !== "drilling";
    this.btnTrip.disabled = busy || d.status === "td";
    this.btnTD.disabled = !d.landed || d.status === "td";
    this.btnTD.classList.toggle("ready", d.landed && d.lateralFt > 400);
    this.root.classList.toggle("busy", busy);
    this.root.dataset.phase = phase;

    // Header: fixed nodes, text written only when it changes.
    const cost = totalCost(d) + COSTS.moveIn;
    const h = this.headEls;
    text(h.phase, `${busy ? d.busyLabel : phaseName(phase, d)} · ${f.name}`);
    text(h.md, Math.round(d.md).toLocaleString("en-US"));
    text(h.tvd, Math.round(d.tvd).toLocaleString("en-US"));
    text(h.inc, `${d.inc.toFixed(1)}°`);
    text(h.day, (d.hours / 24).toFixed(1));
    text(h.well, moneyK(cost));
    text(h.cash, moneyK(cashNow));
    h.cashCell.classList.toggle("neg", cashNow < 0);
    void hours;

    const coach = coachLine(d);
    if (coach !== this.coachText) {
      this.coachText = coach;
      this.coach.innerHTML = coach;
      this.layoutDirty = true;
    }

    // Gauges.
    const set = (key: string, v: number, text: string, bad: boolean, warn = false) => {
      const g = this.gaugeEls[key]!;
      const w = `scaleX(${Math.min(1, Math.max(0, Math.round(v * 200) / 200))})`;
      if (g.bar.style.transform !== w) g.bar.style.transform = w;
      if (g.val.textContent !== text) g.val.textContent = text;
      g.cell.classList.toggle("bad", bad);
      g.cell.classList.toggle("warn", warn && !bad);
    };
    set("rop", d.rop / 260, `${Math.round(d.rop)} ft/hr`, false);
    set("vib", d.stress / 1.2, d.stress < 0.15 ? "Smooth" : d.stress < 0.5 ? "Chatter" : d.stress < 0.9 ? "Shaking" : "Bouncing", d.stress >= 0.6, d.stress >= 0.25);
    set("bit", d.wear, `${Math.round(d.wear * 100)}%`, d.wear >= 0.9, d.wear >= 0.7);
    set("hole", d.cuttings, d.cuttings < 0.4 ? "Clean" : d.cuttings < 0.7 ? "Loading" : "Packing off", d.cuttings >= 0.8, d.cuttings >= 0.6);

    // Mud window: this rock's, and the next one's when it is close.
    const lo = 8, hi = 14;
    const pct = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
    const { win, next: nextWin } = this.mudEls;
    win.style.left = pct(f.pore);
    win.style.width = `calc(${pct(f.frac)} - ${pct(f.pore)})`;
    const nf = FORMATIONS[d.formation + 1];
    const ahead = nf && d.formation + 1 <= PAY ? nf.top - d.tvd : Infinity;
    if (nf && ahead < 900 && ahead > 0) {
      nextWin.style.display = "";
      nextWin.style.left = pct(nf.pore);
      nextWin.style.width = `calc(${pct(nf.frac)} - ${pct(nf.pore)})`;
    } else nextWin.style.display = "none";
    this.mudEls.mw.style.left = pct(d.mw);
    this.mudEls.tgt.style.left = pct(d.mwTarget);
    const outside = d.mw < f.pore || d.mw > f.frac;
    this.mudBar.classList.toggle("bad", outside);
    text(this.mudVal, Math.abs(d.mw - d.mwTarget) > 0.05 ? `${d.mw.toFixed(1)} → ${d.mwTarget.toFixed(1)} ppg` : `${d.mw.toFixed(1)} ppg`);

    // Instruments.
    this.gamma.draw(d.log, d.md);
    this.planView.draw(d.path, d.plan.reach, CORRIDOR_FT, { h: d.h, off: d.off });

    // Formation labels beside the section, at their prognosed depths.
    this.flashT = Math.max(0, this.flashT - dt);
    const w = this.world;
    this.anchors.forEach((a, i) => {
      const e = this.flEls[i]!;
      const s = w.sectionToScreen(d.h / 100, a.y);
      if (!s || s.y < this.cachedInsets.top + 12 || s.y > innerHeight * 0.62 || this.surface) {
        if (e.style.display !== "none") e.style.display = "none";
        return;
      }
      if (e.style.display) e.style.display = "";
      const tf = `translateY(${Math.round(s.y)}px)`;
      if (e.style.transform !== tf) e.style.transform = tf;
      e.classList.toggle("here", a.formation === d.formation || (a.formation === PAY && d.inPay));
      e.classList.toggle("flash", this.flashT > 0 && a.formation === this.flashF);
    });
    void bitXY;
  }
}

/** Write text only when it differs: an unchanged write still invalidates layout. */
function text(e: HTMLElement, t: string): void {
  if (e.textContent !== t) e.textContent = t;
}

function phaseName(p: string, d: Drill): string {
  if (p === "vertical") return d.md < d.plan.kop - 300 ? "Vertical" : "Approaching kick-off";
  if (p === "curve") return "Building the curve";
  return "Lateral";
}

/** One line of advice from the driller's chair, the most urgent first. */
function coachLine(d: Drill): string {
  const f = FORMATIONS[d.formation]!;
  if (d.status === "tripping") return "Pulling the string. New bit going in.";
  if (d.status === "incident") return `${d.busyLabel}. The clock is running.`;
  if (d.status === "td") return "TD.";
  if (d.wear >= 1) return "<b>The bit is finished.</b> Trip for a new one.";
  if (d.kick > 0.25) return `<b>${d.formation === 1 ? "The salt is washing out." : "The well is flowing."}</b> Weight up the mud past ${f.pore.toFixed(1)}.`;
  if (d.losses) return `<b>Losing mud to the formation.</b> Cut back below ${f.frac.toFixed(1)}.`;
  const nf = FORMATIONS[d.formation + 1];
  if (nf && d.formation + 1 <= PAY && nf.top - d.tvd < 700 && nf.top - d.tvd > 0 && (d.mwTarget < nf.pore || d.mwTarget > nf.frac)) {
    return `${nf.name} in about ${Math.round((nf.top - d.tvd) / 10) * 10} ft wants ${nf.pore.toFixed(1)}–${nf.frac.toFixed(1)} ppg. <b>Set the mud now</b>; it takes time.`;
  }
  if (d.cuttings > 0.72) return "<b>The hole is loading up.</b> Rotate faster, or ease the weight off bottom to circulate it clean.";
  if (d.stress > 0.5) return d.wob > f.wob && (d.slide || d.rpm <= f.rpm || d.wob - f.wob > d.rpm - f.rpm) ? "<b>Bit's bouncing.</b> Too much weight for this rock: ease off." : "<b>String's whipping.</b> Slow the table.";
  if (d.wear > 0.82) return "The bit is going dull. Trip soon, or nurse it.";
  if (d.wob < 0.03) return "Off bottom, circulating. Lower the weight to drill.";
  const phase = phaseOf(d);
  if (phase === "vertical") {
    if (d.md > d.plan.kop - 250) return `Kick-off at ${d.plan.kop.toLocaleString("en-US")} ft. <b>Toolface to HS, tap the hub to slide.</b>`;
    if (!d.slide && d.wob < f.wob * 0.75 && d.stress < 0.1) return `${f.note.split(".")[0]}. There's room: <b>more weight</b>.`;
    if (!d.slide && d.rpm < f.rpm * 0.7 && d.stress < 0.1) return `${f.note.split(".")[0]}. <b>Speed up the table.</b>`;
    return f.note;
  }
  if (phase === "curve") {
    const planInc = Math.min(90, Math.max(0, ((d.md - d.plan.kop) / PLAN_RADIUS) * (180 / Math.PI)));
    if (d.inc < planInc - 3) return `Behind the curve (${d.inc.toFixed(0)}° against ${planInc.toFixed(0)}° planned). <b>Slide, toolface high side.</b>`;
    if (d.inc > planInc + 3) return `Ahead of the curve. <b>Rotate</b> to hold, or you'll land high.`;
    if (Math.abs(d.off) > 120) return `Drifting ${d.off > 0 ? "right" : "left"} of the line. Slide with the toolface ${d.off > 0 ? "left" : "right"}.`;
    return "On the curve. Mix slides and rotation to ride the dashed plan into the gold band.";
  }
  if (Math.abs(d.off) > CORRIDOR_FT * 0.7) return `<b>Near the edge of the corridor.</b> Slide with the toolface ${d.off > 0 ? "left" : "right"}.`;
  if (!d.inPay) return `<b>Out of the pay</b> (gamma ${Math.round(d.gamma)}). Find the gold band behind the bit and steer back: toolface HS to climb, LS to drop.`;
  if (d.gamma > 70) return "Gamma is warming: you're near a bed edge. Nudge back toward the middle.";
  if (d.inc < 86) return "In the pay, dropping. A short slide high side will flatten you out.";
  if (d.inc > 94) return "In the pay, climbing. Slide low side to level off.";
  return "In the pay. Rotate to hold, keep the gamma cool. Call TD when you've run far enough.";
}
