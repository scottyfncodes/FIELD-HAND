/**
 * The game: one company, one lease, a well at a time. Explore, plan, rig up, drill, decide,
 * produce, and go again while the money lasts. The company's money rules live in sim/company.ts;
 * this file shows them and asks the player.
 */
import * as THREE from "three";
import { World } from "./world/world";
import { Sound } from "./audio/sound";
import { Dial, GammaStrip, Lever, PlanView, el } from "./ui/controls";
import { Tutor } from "./ui/tutor";
import {
  FORMATIONS, PADS, PAY, ground, prognosedQuality, prognosedThickness, prognosedTop, type PadSite,
} from "./sim/geology";
import {
  CORRIDOR_FT, MAX_LATERAL_FT, PLAN_RADIUS, callTD, makePlan, phaseOf, planXY, startDrill, step, timeScale, totalCost, tripForBit,
  type Drill, type DrillEvent, type Plan,
} from "./sim/drill";
import { COSTS, START_CASH, barrelsBetween, cash, categoryTotal, dateOf, netback, post, pv10, rateAt } from "./sim/economy";
import {
  CONTRACTOR, CURE_DAYS, DISCOVERY_MIN_LATERAL, DISCOVERY_NTE, DISCOVERY_TEST_IP, SALE_FRACTION, advance, afe, bankRoom, bestAzimuth,
  canComplete, canFund, caseWell, chargeDrilling, companyValue, creditLine, debt, drilledIp, finishWell, freePads, headroom,
  monthlyCashFlow, nearestOffset, newCompany, onDiscovery, overCap, potentialIp, price, producing, production, salePrice, sellWell,
  spud, standing, summarize, wellBarrels, wellIp, type Company, type Operation, type Standing, type WellRecord,
} from "./sim/company";
import { toWorldX, toWorldZ } from "./world/coords";
import {
  SAVE_KEY, clearSave, packCompany, packDrill, packOp, readRaw, readSave, summarizeSave, unpackCompany, unpackDrill, unpackOp, writeSave,
  type After, type LoadResult, type Phase, type SaveData,
} from "./save";
import { autoDrive } from "./sim/autodriller";

type Mode = "title" | "explore" | "plan" | "rigup" | "drill" | "result" | "production" | "over";
type EndKind = "drilled-up" | "broke" | "closed" | "stranded";

interface Action {
  label: string;
  primary?: boolean;
  disabled?: boolean;
  note?: string;
  onClick: () => void;
}

const money = (n: number) => (n < 0 ? "−$" : "$") + Math.round(Math.abs(n)).toLocaleString("en-US");
const moneyK = (n: number) => (Math.abs(n) >= 1e6 ? `${n < 0 ? "−" : ""}$${(Math.abs(n) / 1e6).toFixed(2)}M` : `${n < 0 ? "−" : ""}$${Math.round(Math.abs(n) / 1000).toLocaleString("en-US")}k`);
const ft = (n: number) => `${Math.round(n).toLocaleString("en-US")} ft`;
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const months = (m: number) => (m === Infinity ? "never, at today's price" : m < 1 ? "under a month" : m < 24 ? `about ${Math.ceil(m)} month${Math.ceil(m) === 1 ? "" : "s"}` : `about ${(m / 12).toFixed(1)} years`);
const TIPS = 9;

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
  private c: Company;
  private selected: string | null = null;
  private azi = 90;
  private plan: Plan | null = null;
  private drill: Drill | null = null;
  private op: Operation | null = null;
  private surveyOn = false;
  private lastTanker = 0;
  private lastCounty = 0;
  private hudT = 0;
  private toastBox!: HTMLElement;
  private sheet!: HTMLElement;
  private scrim!: HTMLElement;
  private top!: HTMLElement;
  private menuBtn!: HTMLButtonElement;
  private stats!: Record<"cash" | "credit" | "prod" | "price" | "date", HTMLElement>;
  private labels = new Map<string, HTMLElement>();
  private dh!: DrillHud;
  private tutor = new Tutor(TIPS);
  private titleEl!: HTMLElement;
  private ffwd: { left: number; total: number; after: After } | null = null;
  /** A finished well's first months, still to come or under way, and the card that ends them (cleared on leaving that card). */
  private after: After | null = null;
  private afterHours = 0;
  /** How the campaign ended, once it has. */
  private endState: { kind: EndKind; reason: string } | null = null;
  private saveState: LoadResult = { kind: "none" };
  /** No autosave: the player is leaving, or a save from a newer version is being kept. */
  private saveOff = false;
  private saveT = 0;
  private saveWarned = false;
  /**
   * The save exactly as this tab last read or wrote it. Before writing, the tab checks it is still
   * there: if anything else (another tab, a newer version) has written since, this tab stops saving
   * rather than overwrite it. Undefined until the tab has taken charge of a company.
   */
  private owned: string | null | undefined = undefined;
  private frameT = 1;
  private topBottom = 0;
  private topVar = -1;
  /** Where the open sheet is, for the labels to keep clear of. */
  private sheetBox: DOMRect | null = null;
  private labelPos = new THREE.Vector3();
  /** The card the menu or the books were opened over, to put back when they close. */
  private underlay: (() => void) | null = null;
  private current: (() => void) | null = null;
  private overlay = false;
  private warnedRoom = false;
  /** The section is still sweeping open: the rig waits for the camera. */
  private sectionOpening = false;
  /** For automated checks: let the autodriller take the chair, and run time faster. */
  autopilot = false;
  speed = 1;

  constructor(world: World, ui: HTMLElement, seed = newSeed(), opts: { skipTitle?: boolean } = {}) {
    this.world = world;
    this.ui = ui;
    this.seed = seed;
    this.c = newCompany(seed);
    this.buildChrome();
    world.paintSurvey(seed, this.c.k);
    if (opts.skipTitle) {
      this.owned = readRaw();
      this.leaveTitle(true);
    }
    else this.showTitle();
    addEventListener("keydown", (e) => this.key(e));
    // iOS gives no warning before it suspends a page: save whenever it is hidden or left.
    addEventListener("pagehide", () => this.persist());
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.persist(); });
    // Another tab saved over this company: stop, rather than fight over it.
    addEventListener("storage", (e) => {
      if (e.key !== SAVE_KEY) return;
      if (this.mode === "title") {
        this.saveState = readSave();
        this.titleChoices();
      } else this.disown();
    });
    // A page brought back from the back-forward cache is stale: start it fresh from the save.
    addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });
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

  /** For automated checks and the test hook. */
  get company(): Company {
    return this.c;
  }

  // ── Chrome

  private buildChrome(): void {
    this.top = el("header", "topbar");
    const brand = el("div", "brand", `<span class="mark">BLACK GOLD</span><span class="sub">Field Hand</span>`);
    const stats = el("div", "stats");
    const stat = (label: string, cls = "") => {
      const s = el("div", `stat ${cls}`);
      const v = el("b");
      s.append(el("span", "", label), v);
      stats.appendChild(s);
      return v;
    };
    this.stats = { cash: stat("Cash", "cash"), credit: stat("Credit", "credit"), prod: stat("Oil"), price: stat("WTI"), date: stat("Date", "date") };
    const cashCell = this.stats.cash.parentElement!;
    cashCell.setAttribute("role", "button");
    cashCell.tabIndex = 0;
    cashCell.title = "The books";
    cashCell.addEventListener("click", () => this.openBooks());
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
    this.menuBtn = el("button", "mute menu", "Menu");
    this.menuBtn.type = "button";
    this.menuBtn.onclick = () => this.openMenu();
    const tools = el("div", "tools");
    tools.append(mute, this.menuBtn);
    this.top.append(brand, tools, stats);
    this.sheet = el("section", "sheet");
    this.sheet.setAttribute("aria-live", "polite");
    // Behind the menu and the books: dims the game and keeps taps from reaching it.
    this.scrim = el("div", "scrim");
    this.scrim.addEventListener("click", () => this.closeOverlay());
    this.toastBox = el("div", "toasts");
    const labelBox = el("div", "padlabels");
    for (const p of PADS) {
      const l = el("button", "padlabel", `<b>${p.id}</b><span></span>`);
      l.type = "button";
      l.onclick = () => { this.sound.unlock(); this.selectPad(p.id); };
      labelBox.appendChild(l);
      this.labels.set(p.id, l);
    }
    this.dh = new DrillHud(this.sound, this.world, () => this.openMenu());
    this.tutor.onClick = () => this.sound.click();
    this.dh.root.appendChild(this.tutor.root);
    this.ui.append(this.top, labelBox, this.dh.root, this.scrim, this.sheet, this.toastBox);
    this.refreshStats();
  }

  private refreshStats(): void {
    const c = cash(this.c.book);
    const line = creditLine(this.c);
    const s = this.stats;
    setText(s.cash, money(c));
    s.cash.parentElement!.classList.toggle("neg", c < 0);
    // Credit left to draw: the line less what is already owed.
    const left = line - debt(this.c);
    setText(s.credit, line === 0 ? "None" : moneyK(left));
    s.credit.parentElement!.classList.toggle("neg", line > 0 && left < 0);
    setText(s.prod, `${num(production(this.c))} BOPD`);
    setText(s.price, `$${price(this.c).toFixed(2)}`);
    setText(s.date, dateOf(this.c.hours));
  }

  toast(text: string, kind: "info" | "good" | "bad" | "warn" = "info"): void {
    const t = el("div", `toast ${kind}`, text);
    this.toastBox.appendChild(t);
    while (this.toastBox.children.length > 3) this.toastBox.firstElementChild!.remove();
    setTimeout(() => t.classList.add("out"), 3200);
    setTimeout(() => t.remove(), 3700);
  }

  /**
   * The bottom sheet. Its body scrolls; its actions stay pinned at the bottom, always reachable.
   * `tall` cards (decisions, results, the books, endings) may use the whole height under the top bar.
   */
  private card(title: string, body: string, actions: Action[] = [], extra?: HTMLElement, opts: { tall?: boolean; stack?: boolean } = {}): void {
    this.sheet.innerHTML = "";
    this.sheet.className = `sheet show${opts.tall ? " tall" : ""}`;
    const scroll = el("div", "scroll");
    scroll.append(el("h2", "", title), el("div", "body", body));
    if (extra) scroll.appendChild(extra);
    this.sheet.appendChild(scroll);
    if (actions.length) {
      const row = el("div", `actions${opts.stack ? " stack" : ""}`);
      for (const a of actions) {
        const btn = el("button", a.primary ? "btn primary" : "btn", a.label + (a.note ? `<small>${a.note}</small>` : ""));
        btn.type = "button";
        btn.disabled = !!a.disabled;
        btn.onclick = () => { this.sound.unlock(); this.sound.click(); a.onClick(); };
        row.appendChild(btn);
      }
      this.sheet.appendChild(row);
    }
    // A fade at the foot of the body says there is more to read.
    const more = () => scroll.classList.toggle("more", scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight > 6);
    scroll.addEventListener("scroll", more, { passive: true });
    requestAnimationFrame(more);
    scroll.scrollTop = 0;
    this.measureChrome();
  }

  /** Show a card and remember how to show it again (for the menu and the books to return to). */
  private screen(render: () => void): void {
    this.current = render;
    this.setOverlay(false);
    render();
    this.persist();
  }

  private setOverlay(on: boolean): void {
    this.overlay = on;
    this.ui.classList.toggle("overlaid", on);
  }

  private hideCard(): void {
    this.sheet.className = "sheet";
    this.current = null;
  }

  // ── Title

  private showTitle(): void {
    this.mode = "title";
    this.ui.classList.add("titling");
    this.saveState = readSave();
    const sv = this.saveState;
    this.saveOff = sv.kind === "newer";
    this.titleEl = el("div", "title", `
      <div class="title-inner">
        <div class="title-head">
          <div class="kicker">Ector County, Texas · 1988</div>
          <h1><span>BLACK</span> <span>GOLD</span></h1>
          <div class="subtitle">Field Hand</div>
        </div>
        <div class="title-foot">
          <p>Oil is at sixteen dollars. The bank is nervous.</p>
          <div class="title-actions"></div>
        </div>
      </div>`);
    this.world.showTitle();
    this.ui.appendChild(this.titleEl);
    this.titleChoices();
  }

  /** The title's buttons: resume the saved company, or take a new lease (confirming before a save is lost). */
  private titleChoices(confirming = false): void {
    const box = this.titleEl.querySelector(".title-actions")!;
    const sv = this.saveState;
    const btn = (label: string, cls: string, onClick: () => void, note = "") => {
      const b = el("button", `btn ${cls}`, label + (note ? `<small>${note}</small>` : ""));
      b.type = "button";
      b.onclick = () => { this.sound.unlock(); this.sound.click(); onClick(); };
      return b;
    };
    box.innerHTML = "";
    const fresh = () => { clearSave(); this.saveOff = false; this.owned = null; this.leaveTitle(false); };
    // Read the save again at the moment of resuming: another tab may have moved on since this page loaded.
    const resumeLatest = () => {
      const now = readSave();
      if (now.kind !== "ok") {
        this.saveState = now;
        return this.titleChoices();
      }
      this.owned = readRaw();
      this.resume(now.data);
    };
    if (confirming) {
      box.append(
        el("p", "title-note", sv.kind === "newer" ? "The company saved by the newer version will be replaced." : "Start over? The saved company, its wells and its books will be lost."),
        btn("Start a new company", "primary big", fresh),
        btn("Keep it", "", () => this.titleChoices()),
      );
      return;
    }
    if (sv.kind === "ok" && sv.data.phase.at !== "over") {
      const m = summarizeSave(sv.data);
      const where = m.phase === "drill" ? `drilling ${m.wellName!.replace("Caprock Draw 14 ", "")} at ${num(m.md!)} ft` : m.phase === "result" ? `${m.wellName!.replace("Caprock Draw 14 ", "")} at TD` : m.phase === "rigup" ? "rigging up" : `${m.wells} well${m.wells === 1 ? "" : "s"}`;
      box.append(
        btn("Resume company", "primary big", resumeLatest, `${dateOf(m.hours)} · ${where} · cash ${moneyK(m.cents / 100)}`),
        btn("New company", "", () => this.titleChoices(true)),
      );
      if (sv.recovered) box.append(el("p", "title-note", "The last save was damaged; this is the backup from the last time you were back on the lease."));
    } else if (sv.kind === "ok") {
      box.append(
        btn("Take a new lease", "primary big", fresh),
        btn("The last company's results", "", resumeLatest),
      );
    } else if (sv.kind === "newer") {
      box.append(el("p", "title-note", "There is a company saved by a newer version of Field Hand. It is kept as it was: reload to get the newer version."), btn("Take a new lease anyway", "", () => this.titleChoices(true)));
    } else {
      if (sv.kind === "corrupt") box.append(el("p", "title-note", "The saved company could not be read, and neither could its backup."));
      box.append(btn("Take the lease", "primary big", fresh));
    }
  }

  /** Cut from the title to the lease: dark for a beat, then up on the diorama. */
  private strikeTitle(instant = false): void {
    this.ui.classList.remove("titling");
    this.world.hideTitle();
    if (!this.titleEl) return;
    this.titleEl.remove();
    if (instant) return;
    const curtain = el("div", "curtain");
    curtain.onanimationend = () => curtain.remove();
    this.ui.prepend(curtain);
  }

  private leaveTitle(instant: boolean): void {
    this.strikeTitle(instant);
    this.enterExplore(true);
  }

  // ── Saving and resuming

  /** Where the game stands, for the save; null before a company exists. */
  private phase(): Phase | null {
    if (this.mode === "title") return null;
    if (this.endState) return { at: "over", ...this.endState };
    if ((this.mode === "drill" || this.mode === "result") && this.drill && this.op) return { at: this.mode, op: packOp(this.op), drill: packDrill(this.drill) };
    if (this.mode === "rigup" && this.op) return { at: "rigup", op: packOp(this.op) };
    if (this.ffwd) return { at: "wait", left: this.ffwd.left, after: this.ffwd.after };
    if (this.after) return { at: "wait", left: this.afterHours, after: this.after };
    return { at: "lease" };
  }

  /** Save the company. Back on the lease and at the end, the backup copy is refreshed too. */
  private persist(milestone = false): void {
    if (this.saveOff) return;
    const phase = this.phase();
    if (!phase || this.owned === undefined) return;
    if (readRaw() !== this.owned) return this.disown();
    const data: SaveData = { seed: this.seed, company: packCompany(this.c), phase, tips: this.tutor.seenIds() };
    const raw = writeSave(data, milestone || phase.at === "lease" || phase.at === "over");
    if (raw !== null) this.owned = raw;
    else if (!this.saveWarned) {
      this.saveWarned = true;
      this.toast("This browser won't keep the save (storage full, or private browsing). Progress will be lost on reload.", "warn");
    }
  }

  /** Something else wrote the save: stop saving here, and say so once. */
  private disown(): void {
    if (this.saveOff) return;
    this.saveOff = true;
    this.toast("This company was saved from another tab. This tab has stopped saving; reload to continue from there.", "warn");
  }

  /** Leave for the title screen (the company stays saved) or start a new company (the save is cleared). */
  private restart(toTitle: boolean): void {
    // A tab that no longer owns the save must not wipe someone else's company: it goes to the title.
    if (this.saveOff && this.owned !== undefined) toTitle = true;
    if (toTitle) this.persist(true);
    else clearSave();
    this.saveOff = true;
    location.href = location.pathname + (toTitle ? "" : "?new=1");
  }

  /** Put a saved company back exactly where it was. */
  private resume(data: SaveData): void {
    this.seed = data.seed;
    this.c = unpackCompany(data.seed, data.company);
    this.tutor.markSeen(data.tips);
    this.world.paintSurvey(this.seed, this.c.k);
    for (const w of this.c.wells) this.world.restorePad(w.pad, w.status === "plugged" ? "plugged" : "producing");
    const p = data.phase;
    if (p.at === "rigup" || p.at === "drill" || p.at === "result") this.world.restorePad(p.op.plan.pad, "rig");
    this.strikeTitle();
    this.refreshStats();
    const focusPad = (id: string) => {
      const pv = this.world.pads.get(id)!;
      this.world.focus(pv.x, pv.z, 13, 9, 1.2);
    };
    switch (p.at) {
      case "lease":
        this.world.overview();
        return this.enterExplore();
      case "rigup":
      case "drill": {
        this.op = unpackOp(p.op);
        this.plan = this.op.plan;
        this.mode = "rigup";
        return this.startDrilling(p.at === "drill" ? unpackDrill(p.drill) : undefined);
      }
      case "result": {
        this.op = unpackOp(p.op);
        this.plan = this.op.plan;
        this.drill = unpackDrill(p.drill);
        this.mode = "result";
        focusPad(this.plan.pad.id);
        const d = this.drill, op = this.op;
        return this.screen(() => this.showResult(d, op));
      }
      case "wait": {
        this.after = p.after.then === "explore" ? null : p.after;
        this.afterHours = p.left;
        if (p.after.then !== "explore") focusPad(this.c.wells[p.after.well]!.pad);
        else this.world.overview();
        return this.wait(p.left, p.after, true);
      }
      case "over":
        return this.ending(p.kind, p.reason);
    }
  }

  // ── Explore

  private enterExplore(first = false): void {
    this.mode = "explore";
    this.world.setMood("afternoon");
    this.after = null;
    this.afterHours = 0;
    this.world.showPlan(null);
    this.world.select(null);
    this.selected = null;
    this.ui.classList.remove("drilling");
    if (onDiscovery(this.c)) {
      this.screen(() => this.discoveryCard());
      if (first) {
        this.world.focus(0, 6, 50, 26, 1.8);
        setTimeout(() => { if (!this.surveyOn && this.mode === "explore") this.toggleSurvey(); }, 1400);
      }
      return;
    }
    const s = standing(this.c);
    this.refreshStats();
    switch (s.kind) {
      case "drilled-up":
        return this.ending("drilled-up");
      case "broke":
        return this.ending("broke", s.reason);
      case "stranded":
        return this.strandedEnd(s);
      case "deficient":
        return this.screen(() => this.deficientCard(s));
      case "thin":
        return this.screen(() => this.thinCard(s));
    }
    const free = freePads(this.c);
    this.screen(() => {
      const surveyBtn = { label: this.surveyOn ? "Hide survey map" : "Show survey map", onClick: () => this.toggleSurvey() };
      const seismic = this.c.k.seismic ? [] : [{ label: "Shoot 3D seismic", note: money(COSTS.seismic), onClick: () => this.shootSeismic() }];
      const body = `${free.length} staked pad${free.length > 1 ? "s" : ""} left. ${this.c.k.seismic ? "The seismic map shows where the rock is thick and rich." : "Off the discovery line, three old wells are all the company has to go on. Seismic would show more."} <strong>Tap a pad.</strong>
        <p class="money-line">${fundsLine(this.c)}</p>`;
      this.card("Back on the lease", body, [...seismic, surveyBtn]);
    });
  }

  /** The opening card: the deal the company starts with. */
  private discoveryCard(): void {
    const p = this.c.prospect;
    this.card("Caprock Draw Unit", `
      Four pads are staked. Under all of them, at about 8,250 feet, lies the <em>Wolfcamp A</em>: forty-odd feet of oil-bearing rock.
      <p>The lease came with a prospect. The last operator shot a <strong>2D seismic line</strong> from <strong>${p.pad.label}</strong> and never drilled it. That is your first well: the <strong>discovery well</strong>.</p>
      <p class="hint">${CONTRACTOR} bid it day work, <strong>not to exceed ${moneyK(DISCOVERY_NTE)}</strong> to casing point. The bank lends nothing until oil is flowing.</p>`, [
      { label: `Go to ${p.pad.label}`, primary: true, onClick: () => this.selectPad(p.pad.id) },
    ]);
  }

  private toggleSurvey(): void {
    this.surveyOn = !this.surveyOn;
    this.world.showSurvey(this.surveyOn);
    for (const b of this.sheet.querySelectorAll<HTMLButtonElement>(".btn")) {
      if (/survey map/i.test(b.textContent ?? "")) b.textContent = this.surveyOn ? "Hide survey map" : "Show survey map";
    }
  }

  private shootSeismic(): void {
    if (this.c.k.seismic || this.mode !== "explore" || !this.sheet.classList.contains("show")) return;
    if (headroom(this.c) < COSTS.seismic) {
      this.toast("The bank won't pay for seismic. Not enough cash and credit.", "bad");
      return;
    }
    post(this.c.book, this.c.hours, "seismic", "3D seismic survey", -COSTS.seismic);
    // Paid for is processed, as far as the save is concerned: the crew's sweep is only the show.
    this.c.k.seismic = true;
    this.refreshStats();
    this.hideCard();
    this.toast("The seismic crew is on the lease.");
    this.surveyOn = false;
    this.world.showSurvey(false);
    this.world.overview(1.2);
    advance(this.c, 24 * 6);
    this.persist();
    this.world.shootSeismic(() => {
      this.c.k.seismic = true;
      this.world.paintSurvey(this.seed, this.c.k);
      this.surveyOn = true;
      this.world.showSurvey(true);
      this.sound.good();
      this.toast("Seismic processed: the sweet spots and a fault, in colour.", "good");
      if (this.selected) this.selectPad(this.selected);
      else this.enterExplore();
    });
  }

  private tapWorld(x: number, y: number): void {
    if (this.mode !== "explore" && this.mode !== "plan") return;
    if (this.overlay) return;
    const id = this.world.pickPad(x, y);
    if (id) this.selectPad(id);
  }

  private selectPad(id: string): void {
    if (this.mode !== "explore" && this.mode !== "plan") return;
    if (this.overlay) return;
    this.mode = "explore";
    this.selected = id;
    this.world.select(id);
    this.world.showPlan(null);
    const pad = PADS.find((p) => p.id === id)!;
    this.world.focus(toWorldX(pad.x), toWorldZ(pad.y), 16, 10);
    const well = this.c.wells.find((w) => w.pad === id);
    if (well) return this.screen(() => this.wellCard(well));
    const disc = onDiscovery(this.c);
    const back = { label: "Back", onClick: () => { this.world.overview(); this.enterExplore(); } };
    if (disc && id !== this.c.prospect.pad.id) {
      const p = this.c.prospect.pad;
      return this.screen(() => this.card(pad.label, `Staked for later. The bank won't lend a dime until something is pumping, so the discovery well on <strong>${p.label}</strong> comes first.`, [
        { label: `Go to ${p.label}`, primary: true, onClick: () => this.selectPad(p.id) },
        back,
      ]));
    }
    const g = ground(this.seed);
    const top = prognosedTop(g, this.c.k, pad.x, pad.y);
    const q = prognosedQuality(g, this.c.k, pad.x, pad.y);
    const near = nearestOffset(pad.x, pad.y);
    const unc = disc ? "± 5 ft" : this.c.k.seismic ? "± 15 ft" : "± 45 ft";
    this.screen(() => this.card(pad.label, `
      <dl class="facts">
        <div><dt>Wolfcamp A</dt><dd>${ft(top)} <small>${unc}</small></dd></div>
        <div><dt>Rock under the pad</dt><dd>${this.c.k.seismic ? qualityWord(q) : disc ? "Promising" : "Unknown"}</dd></div>
        <div><dt>Nearest offset</dt><dd>${near.name} <small>${near.operator}, ${near.year}</small></dd></div>
      </dl>
      <p class="hint">${disc ? "The 2D line ties the top of the pay to within a few feet along the prospect. Off the line, the map is a guess drawn between three old wells." : this.c.k.seismic ? "Steer the lateral through the warm colours on the survey map." : "Without seismic the map is a guess drawn between three old wells."}</p>`, [
      { label: disc ? "Plan the discovery well" : "Plan a well here", primary: true, onClick: () => this.enterPlan(pad) },
      back,
    ]));
  }

  private wellCard(w: WellRecord): void {
    const back = { label: "Back to the lease", onClick: () => { this.world.overview(); this.enterExplore(); } };
    if (w.status === "plugged") {
      return this.card(w.name, `Plugged and abandoned. ${money(w.cost)} in the ground and nothing to show for it but a marker post. Its logs still tell the company where the pay lies nearby.`, [back]);
    }
    if (w.status === "sold") {
      return this.card(w.name, `Sold for ${money(w.soldFor ?? 0)}. It pumps for someone else now.`, [back]);
    }
    const q = rateAt(w.ip, this.c.hours - w.onlineHour);
    const cum = wellBarrels(this.c, w);
    this.card(w.name, `
      <dl class="facts">
        <div><dt>Now</dt><dd>${num(q)} <small>BOPD</small></dd></div>
        <div><dt>Started at</dt><dd>${w.ip} <small>BOPD</small></dd></div>
        <div><dt>Made so far</dt><dd>${num(cum)} <small>bbl</small></dd></div>
      </dl>
      <p class="hint">${ft(w.lateralFt)} of lateral, ${Math.round((100 * w.payFt) / Math.max(1, w.lateralFt))}% of it in the pay. Cost ${money(w.cost)}. Worth about ${moneyK(pv10(w.ip, price(this.c), this.c.hours - w.onlineHour))} today (PV10).</p>`, [back]);
  }

  // ── Plan

  private enterPlan(pad: PadSite): void {
    this.mode = "plan";
    this.selected = pad.id;
    this.azi = bestAzimuth(this.c, pad);
    if (!this.surveyOn) this.toggleSurvey();
    this.screen(() => this.renderPlanCard());
    const a = (this.azi * Math.PI) / 180, mid = (PLAN_RADIUS + (this.plan?.reach ?? 3000)) / 2;
    const span = (PLAN_RADIUS + (this.plan?.reach ?? 3000)) / 100;
    this.world.focus(toWorldX(pad.x + Math.sin(a) * mid), toWorldZ(pad.y + Math.cos(a) * mid), span / 2 + 6, span / 3 + 6);
  }

  private renderPlanCard(): void {
    const pad = PADS.find((p) => p.id === this.selected)!;
    const g = ground(this.seed);
    const disc = onDiscovery(this.c);
    this.plan = makePlan(g, this.c.k, pad, this.azi);
    this.world.showPlan(this.plan);
    const extra = el("div", "planner");
    const dial = new Dial(["N", "E", "S", "W"], this.azi, 15, `${this.azi}°`);
    dial.hub.disabled = true;
    if (disc) dial.root.classList.add("locked");
    dial.onDetent = () => this.sound.click();
    dial.onChange = (a) => {
      this.azi = a;
      dial.hub.textContent = `${a}°`;
      this.plan = makePlan(g, this.c.k, pad, a);
      this.world.showPlan(this.plan);
      paint();
    };
    const info = el("div", "planinfo");
    const strip = el("div", "qstrip");
    const budget = el("div", "afe");
    const top = el("div", "plantop");
    top.append(dial.root, info);
    extra.append(top, budget);
    const paint = () => {
      const p = this.plan!;
      const cells: number[] = [];
      for (let i = 0; i < 16; i++) {
        const h = PLAN_RADIUS + (p.reach * (i + 0.5)) / 16;
        const [x, y] = planXY(p, h, 0);
        cells.push(prognosedQuality(g, this.c.k, x, y) * (prognosedThickness(g, this.c.k, x, y) / 44));
      }
      const known = this.c.k.seismic || disc;
      strip.innerHTML = cells.map((v) => `<i style="background:${known ? rampCss(v) : "rgba(243,233,214,0.14)"}"></i>`).join("");
      const avg = cells.reduce((a, b) => a + b, 0) / cells.length;
      const word = this.c.k.seismic ? qualityWord(avg) : disc ? "Promising (2D line)" : "No seismic";
      info.innerHTML = `
        <dl class="facts tight">
          <div><dt>Lateral</dt><dd>${ft(p.reach)}${p.reach >= MAX_LATERAL_FT - 1 ? "" : ` <small>to setback</small>`}</dd></div>
          <div><dt>Land at</dt><dd>${ft(p.landTvd)} <small>TVD</small></dd></div>
          <div><dt>Kick off</dt><dd>${ft(p.kop)}</dd></div>
          <div><dt>Azimuth</dt><dd>${String(this.azi).padStart(3, "0")}°</dd></div>
        </dl>
        <div class="qlabel"><span>Rock along the lateral</span><b>${word}</b></div>`;
      info.appendChild(strip);
      if (p.reach < 1600) info.insertAdjacentHTML("beforeend", `<p class="warn">Short lateral: the lease line is close this way.</p>`);
      const a = afe(this.c, p);
      const have = headroom(this.c);
      const ok = canFund(this.c, a) && p.reach >= 600;
      budget.innerHTML = disc
        ? `<table class="costs compact">
            <tr><td>Dry hole, estimated <small>move-in, ~${a.days.toFixed(0)} days of drilling, casing</small></td><td>${moneyK(a.moveIn + a.drilling + a.casing)}</td></tr>
            <tr class="good"><td>The most you pay <small>${CONTRACTOR} carries anything over</small></td><td>${moneyK(DISCOVERY_NTE)}</td></tr>
            <tr><td>Completion <small>if it finds oil</small></td><td>${moneyK(a.completion)}</td></tr>
            <tr class="total"><td>Cash on hand</td><td>${moneyK(cash(this.c.book))}</td></tr>
          </table>`
        : `<table class="costs compact">
            <tr><td>Dry hole <small>move-in, ~${a.days.toFixed(1)} days${a.basis === "track record" ? " at your pace" : ""}, casing</small></td><td>${moneyK(a.dryHole)}</td></tr>
            <tr><td>Completion <small>if it finds oil; the bank lends against it</small></td><td>${moneyK(a.completion)}</td></tr>
            <tr class="total${ok ? "" : " bad"}"><td>Cash + credit</td><td>${moneyK(have)}</td></tr>
          </table>
          <p class="${ok ? "hint small" : "warn"}">${ok ? `The bank funds the dry hole. Every extra day on the well costs about ${moneyK(COSTS.spreadPerHour * 24)}; run past the line and it calls the note.` : `The bank won't fund it: ${moneyK(a.dryHole - have)} short.`}</p>`;
      const go = this.sheet.querySelector<HTMLButtonElement>(".btn.primary");
      if (go) go.disabled = !ok;
    };
    const lede = disc
      ? `The 2D line sets the azimuth. It kicks off near ${ft(this.plan.kop)}, curves through ninety degrees and lands in the pay.`
      : `Turn the dial to aim the lateral. It kicks off near ${ft(this.plan.kop)}, curves through ninety degrees and runs out along the line.`;
    this.card(`Plan · ${pad.label}`, lede, [
      { label: "Rig up and spud", note: money(COSTS.moveIn), primary: true, onClick: () => this.rigUp() },
      { label: "Back", onClick: () => this.selectPad(pad.id) },
    ], extra, { tall: true });
    paint();
  }

  // ── Rig up

  private rigUp(): void {
    if (!this.plan) return;
    this.mode = "rigup";
    const plan = this.plan;
    this.op = spud(this.c, plan);
    advance(this.c, 24 * 4);
    this.refreshStats();
    this.persist();
    this.world.showPlan(null);
    this.world.showSurvey(false);
    this.surveyOn = false;
    this.world.select(null);
    this.screen(() => this.card("Moving in", "Dozers are cutting the lease road and building the pad. The rig follows on three trucks.", []));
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

  private startDrilling(resumed?: Drill): void {
    if (!this.plan || !this.op) return;
    this.mode = "drill";
    this.hideCard();
    this.ui.classList.add("drilling");
    this.drill = resumed ?? startDrill(this.seed, this.plan);
    this.warnedRoom = !!resumed && bankRoom(this.c, this.op) < 250_000;
    chargeDrilling(this.c, this.op, this.drill);
    this.persist();
    const op = this.op;
    this.dh.start(this.drill, op.name, op.discovery ? DISCOVERY_MIN_LATERAL : 0, {
      trip: () => { if (this.drill) { tripForBit(this.drill); this.sound.clunk(); this.toast("Tripping out for a new bit."); } },
      td: () => {
        const d = this.drill;
        if (!d || !d.landed) return;
        if (op.discovery && d.lateralFt < DISCOVERY_MIN_LATERAL) return;
        callTD(d, "You called TD.");
      },
    });
    const training = op.discovery && !this.autopilot;
    this.sectionOpening = true;
    const cut = this.world.openSection(this.seed, this.c.k, this.plan, () => {
      this.sectionOpening = false;
      if (resumed) return this.backOnRig(resumed);
      if (training) this.note("spud", `<b>Make hole.</b> Every rock has a sweet spot for weight on bit and rotary. Raise both until the ROP stops climbing; if <b>Vibration</b> rises, back off a notch.`);
    });
    this.dh.setSection(cut.labelAnchors);
  }

  /** A resumed well waits for the driller: where things stand, and one button to carry on. */
  private backOnRig(d: Drill): void {
    const op = this.op!;
    const state = d.status === "tripping" ? `${d.busyLabel.toLowerCase()}, ${Math.max(1, Math.ceil(d.busyLeft))} hours to go` : d.status === "incident" ? `${d.busyLabel.toLowerCase()}, ${Math.max(1, Math.ceil(d.busyLeft))} hours to go` : d.landed ? `${num(d.lateralFt)} ft of lateral, ${Math.round((100 * d.payFt) / Math.max(1, d.lateralFt))}% in the pay` : phaseOf(d) === "curve" ? `building the curve at ${d.inc.toFixed(1)}°` : "drilling the vertical";
    this.underlay = null;
    this.setOverlay(true);
    this.card("Back on the rig", `<strong>${op.name}</strong>: ${num(d.md)} ft measured depth, day ${(d.hours / 24).toFixed(1)}, ${state}. The levers, the toolface and the mud are where you left them.`, [
      { label: "Make hole", primary: true, onClick: () => this.closeOverlay() },
    ]);
  }

  /** Offer a field note on the discovery well (pauses the clock while it is open). */
  private note(id: string, html: string): void {
    if (!this.op?.discovery || this.autopilot) return;
    this.tutor.offer(id, html);
  }

  private drillFrame(dt: number): void {
    const d = this.drill!;
    const op = this.op!;
    const paused = this.tutor.open || this.dh.paused || this.overlay || this.sectionOpening;
    this.ui.classList.toggle("noting", this.tutor.open);
    if (!paused && this.world.section) {
      const gameDt = dt * timeScale(d) * this.speed;
      const n = Math.ceil(gameDt / 0.08);
      for (let i = 0; i < n && d.status !== "td"; i++) {
        if (this.autopilot) autoDrive(d, this.c.k, { tdAt: Math.max(2400, op.discovery ? DISCOVERY_MIN_LATERAL : 0) });
        step(d, this.c.k, gameDt / n);
      }
      advance(this.c, gameDt);
      chargeDrilling(this.c, op, d);
      const room = bankRoom(this.c, op);
      if (room < 0 && d.status !== "td") {
        op.calledByBank = true;
        callTD(d, "The bank called the note: the money ran past the line.");
        this.toast("The bank has called the note. TD.", "bad");
        this.sound.alarm();
      } else if (room < 250_000 && !this.warnedRoom && d.status !== "td") {
        this.warnedRoom = true;
        this.toast(`The bank's line is nearly drawn: ${moneyK(room)} left before it calls the note.`, "warn");
        this.sound.alarm();
      }
      for (const ev of d.events) this.drillEvent(ev, d);
      d.events.length = 0;
      this.trainingNotes(d);
    }
    this.dh.frame(d, dt, cash(this.c.book), COSTS.moveIn + op.charged, overCap(op, d), bankRoom(this.c, op));
    this.world.insets = this.dh.insets();
    const phase = phaseOf(d);
    this.world.followBit(d, phase, dt, this.dh.surface);
    this.world.setShake(d.status === "drilling" && d.wob > 0.03 ? d.stress : 0);
    const onBottom = d.status === "drilling" && d.wob >= 0.03 && d.wear < 1;
    this.sound.rig(true, d.status === "drilling" ? (d.slide ? 0.15 : d.rpm) : 0.3, d.wob, d.stress, d.slide, onBottom);
    if (d.status === "td" && !paused) this.finishDrilling();
  }

  /** The discovery well's field notes, each at the moment it matters. */
  private trainingNotes(d: Drill): void {
    if (!this.op?.discovery || this.tutor.open) return;
    const f = FORMATIONS[d.formation]!;
    const nf = FORMATIONS[d.formation + 1];
    // Every note that applies right now, most urgent first; the first one not yet shown is offered.
    const notes: [boolean, string, string][] = [
      [!!nf && d.formation + 1 <= PAY && nf.top - d.tvd < 650 && nf.top - d.tvd > 0 && (d.mwTarget < nf.pore || d.mwTarget > nf.frac), "mud",
        `<b>Mud weight.</b> Keep the white needle inside the green window. The gold bar under the scale is the <em>next</em> rock's window: the ${nf?.name} wants ${nf?.pore.toFixed(1)}–${nf?.frac.toFixed(1)} ppg. Mud takes time to change, so set it now with <b>+</b>.`],
      [d.kick > 0.3, "kick", `<b>The well is flowing.</b> The mud is lighter than the rock's pore pressure. Weight up with <b>+</b> past ${f.pore.toFixed(1)} ppg, fast, or it becomes a kick: days and six figures.`],
      [d.wear >= 0.62, "wear", `<b>Bit wear.</b> A dull bit drills slowly. A trip for a new one costs hours of rig time at ${money(COSTS.spreadPerHour)} an hour, so run it to about 90% and then <b>Trip for bit</b>.`],
      [phaseOf(d) !== "lateral" && d.md > d.plan.kop - 320 && d.inc < 3, "kop", `<b>Kick-off.</b> The mud motor has a bend in it. It steers only while <em>sliding</em>: the string stops turning and the bit drills toward the toolface. Set the dial to <b>HS</b> (high side) and tap the hub to slide. Rotate to hold the angle.`],
      [!d.landed && d.inc > 18, "curve", `<b>Surveys.</b> The MWD tool behind the bit reads <b>Inc</b>, the angle from vertical (90° is flat), and <b>Azi</b>, the compass heading. Ride the dashed plan: behind it, slide high side; ahead of it, rotate.`],
      [d.landed && d.inPay && d.lateralFt > 40, "land", `<b>Landed.</b> Now geosteer. The gamma strip reads cool (left) in clean pay and hot in shale. A slide <b>HS</b> climbs, <b>LS</b> drops; make small corrections, then rotate. The program wants ${ft(DISCOVERY_MIN_LATERAL)} of lateral.`],
      [d.landed && !d.inPay && d.lateralFt > 60, "out", `<b>Out of the pay.</b> The call says which way: out the top, slide <b>LS</b> to drop; out the bottom, slide <b>HS</b> to climb. The solid gold band behind the bit is the pay as the hole logged it.`],
      [d.lateralFt >= DISCOVERY_MIN_LATERAL, "td", `<b>The program's footage is in.</b> Every foot more adds oil; every hour more costs rig time. Run on to the setback, or <b>Call TD</b>.`],
    ];
    const next = notes.find(([applies, id]) => applies && !this.tutor.isDone(id));
    if (next) this.note(next[1], next[2]);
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
      default:
        this.toast(ev.text);
    }
  }

  private finishDrilling(): void {
    const d = this.drill!;
    const op = this.op!;
    this.mode = "result";
    this.tutor.close();
    this.sound.rig(false, 0, 0, 0, false, false);
    chargeDrilling(this.c, op, d);
    caseWell(this.c, op, d);
    this.refreshStats();
    this.persist();
    this.dh.stop();
    this.world.setShake(0);
    this.world.closeSection(() => {
      this.ui.classList.remove("drilling");
      const p = this.world.pads.get(d.plan.pad.id)!;
      this.world.focus(p.x, p.z, 13, 9, 1.2);
      this.screen(() => this.showResult(d, op));
      if (wellIp(op, d) < 25) this.sound.bad();
      else this.sound.good();
    });
  }

  private showResult(d: Drill, op: Operation): void {
    const ip = wellIp(op, d);
    const earned = drilledIp(d);
    const p = price(this.c);
    const gross = COSTS.moveIn + totalCost(d) + COSTS.casing;
    const paid = COSTS.moveIn + op.charged + COSTS.casing;
    const pct = Math.round((100 * d.payFt) / Math.max(1, d.lateralFt));
    const firstYear = barrelsBetween(ip, 0, 8760) * netback(p);
    const value = pv10(ip, p);
    const dry = ip < 25;
    this.world.setMood("dawn", 0.5);
    if (!dry) this.world.flareTest(d.plan.pad.id, Math.min(1, 0.5 + ip / 600));
    const verdict = op.discovery ? "A discovery" : dry ? "A dry hole" : ip < 120 ? "A marginal well" : ip < 300 ? "A good well" : "A gusher, by Wolfcamp standards";
    const rows: [string, number, string?][] = [
      ["Move-in, road and pad", COSTS.moveIn],
      ["Rig time", d.costs.spread, `${(d.hours / 24).toFixed(1)} days`],
      [`Bits (${d.bits})`, d.costs.bits],
      ["Mud", d.costs.mud],
      ["Trouble", d.costs.trouble],
      ["Casing and cement", COSTS.casing],
    ];
    if (gross > paid) rows.push([`${CONTRACTOR} carries`, -(gross - paid), "contract cap"]);
    const table = `<table class="costs">${rows.map(([k, v, s]) => `<tr${k === "Trouble" && v > 0 ? ' class="bad"' : v < 0 ? ' class="good"' : ""}><td>${k}${s ? ` <small>${s}</small>` : ""}</td><td>${money(v)}</td></tr>`).join("")}<tr class="total"><td>The well so far</td><td>${money(paid)}</td></tr></table>`;
    const fundable = canComplete(this.c, op, d);
    // Months for the completion to pay for itself out of the oil.
    let payback = Infinity;
    for (let m = 1; m <= 120; m++) if (barrelsBetween(ip, 0, m * 730) * netback(p) >= COSTS.completion) { payback = m; break; }
    const lesson = op.discovery
      ? earned < DISCOVERY_TEST_IP
        ? `<p class="note">The acid job broke into the fractures the 2D line showed, and the well tests at <strong>${ip} BOPD</strong>. The lateral itself earned about ${earned}. All of it in the heart of the pay, it would have made about <strong>${potentialIp(d)}</strong>. On your own wells there is no acid-job floor: the oil comes from the footage in the pay.</p>`
        : `<p class="note">Rate comes from feet in the pay. ${pct}% of this lateral was in it${pct < 90 ? `; all of it, and this well would have made about <strong>${potentialIp(d)}</strong>` : ": that is how it's done"}.</p>`
      : "";
    const decide = dry
      ? `<p class="hint">No oil worth the pipe. Plugging it is the only sensible thing.</p>`
      : `<div class="decide">
          <div><b>Complete</b><span>−${moneyK(COSTS.completion)} now. About <strong>${moneyK(firstYear)}</strong> net in the first year, worth <strong>${moneyK(value)}</strong> over ten (PV10) at $${p.toFixed(2)} oil. ${payback === Infinity ? "It never pays the completion back." : `Pays the completion back in ${months(payback).replace("about ", "~")}.`}</span></div>
          ${op.discovery ? "" : `<div><b>Plug</b><span>−${moneyK(COSTS.plugAndAbandon)}, and nothing back but the logs.</span></div>`}
        </div>
        ${op.discovery ? "" : `<p class="money-line">${fundsLine(this.c)}${fundable ? "" : ` <b class="neg">The bank won't fund the completion.</b>`}</p>`}`;
    const body = `
      <p class="lede">${d.tdReason} TD at ${ft(d.md)} measured depth, ${(d.hours / 24).toFixed(1)} days on the well.</p>
      <dl class="facts">
        <div><dt>Lateral</dt><dd>${ft(d.lateralFt)}</dd></div>
        <div><dt>In the pay</dt><dd>${ft(d.payFt)} <small>${pct}%</small></dd></div>
        <div><dt>Initial rate</dt><dd class="big">${ip} <small>BOPD</small></dd></div>
      </dl>
      ${lesson}
      ${decide}
      ${table}`;
    this.card(verdict, body, dry
      ? [{ label: "Plug and abandon", note: money(COSTS.plugAndAbandon), primary: true, onClick: () => this.complete(false) }]
      : [
          { label: "Complete and put on pump", note: money(COSTS.completion), primary: true, disabled: !fundable, onClick: () => this.complete(true) },
          ...(op.discovery ? [] : [{ label: "Plug and abandon", note: money(COSTS.plugAndAbandon), onClick: () => this.complete(false) }]),
        ], undefined, { tall: true });
  }

  private complete(producing: boolean): void {
    if (!this.drill || !this.op || this.mode !== "result") return;
    const d = this.drill;
    const op = this.op;
    this.mode = "production";
    const w = finishWell(this.c, op, d, producing);
    this.drill = null;
    this.op = null;
    const after: After | null = producing ? { then: w.discovery ? "graduation" : "two-months", well: this.c.wells.indexOf(w) } : null;
    this.after = after;
    this.afterHours = producing ? 24 * 61 : 0;
    this.refreshStats();
    this.hideCard();
    this.persist();
    this.world.flareTest(d.plan.pad.id, 0);
    this.world.setMood("afternoon", 5);
    this.world.finishWell(d.plan.pad.id, producing, () => {
      if (!producing) {
        this.screen(() => this.card("Plugged", `${w.name} is cemented and capped. ${money(w.cost)} spent. What it logged stays with the company: the next prognosis near ${d.plan.pad.label} is better for it.`, [
          { label: "Back to the lease", primary: true, onClick: () => { this.world.overview(); this.enterExplore(); } },
        ]));
        return;
      }
      this.sound.good();
      this.world.showField(d.plan.pad.id);
      this.world.tankerRun();
      this.wait(24 * 61, after!);
    });
  }

  private twoMonthsCard(w: WellRecord): void {
    this.card("Two months on", `${w.name} has made ${num(wellBarrels(this.c, w))} barrels. The oil money goes into the account as it is sold, and the bank's line grows with the reserves.
      <p class="money-line">${fundsLine(this.c)}</p>`, [
      { label: "Back to the lease", primary: true, onClick: () => { this.world.overview(); this.enterExplore(); } },
    ]);
  }

  /** The end of the discovery well: what the company has now, and what changes. */
  private graduationCard(w: WellRecord): void {
    const line = creditLine(this.c);
    this.card("The discovery is paying", `
      ${w.name} has made ${num(wellBarrels(this.c, w))} barrels in two months, and the bank has seen it.
      <dl class="facts">
        <div><dt>Cash</dt><dd>${moneyK(cash(this.c.book))}</dd></div>
        <div><dt>Credit line</dt><dd>${moneyK(line)}</dd></div>
        <div><dt>Oil a month</dt><dd>${moneyK(monthlyCashFlow(this.c))} <small>net</small></dd></div>
      </dl>
      <p>The bank lends against producing reserves: a <strong>borrowing base</strong> of half the well's PV10. It grows with every good well, and shrinks as wells decline or the price falls.</p>
      <p class="hint">From here the wells are yours. No contract cap, no acid-job floor. The bank funds a well only when cash and credit cover its dry-hole cost, charges ${(11.5).toFixed(1)}% on what you draw, and calls the note if a well runs past the line.</p>`, [
      { label: "Back to the lease", primary: true, onClick: () => { this.world.overview(); this.enterExplore(); } },
    ], undefined, { tall: true });
  }

  /** Let time pass on the lease (pumps pumping, cash coming in), quickly. */
  private wait(hours: number, after: After = { then: "explore" }, resumed = false): void {
    this.mode = "production";
    // The fast-forward runs a spell in about 4.5 s; a resumed remainder is not stretched to fill it.
    this.ffwd = { left: hours, total: resumed ? Math.max(hours, 24 * 61) : hours, after };
    if (after.then === "explore") this.screen(() => this.card("Pumping", "The wells pump. The tankers come and go.", []));
    else {
      const w = this.c.wells[after.well]!;
      this.screen(() => this.card("First oil", `${w.name} is on pump at <strong>${w.ip} barrels a day</strong>. The pumper's truck makes its rounds; the tankers start calling at the battery.`));
    }
  }

  /** What comes after a spell of pumping. */
  private continueAfter(after: After): void {
    if (after.then === "explore") return this.enterExplore();
    const w = this.c.wells[after.well]!;
    this.afterHours = 0;
    this.screen(() => (after.then === "graduation" ? this.graduationCard(w) : this.twoMonthsCard(w)));
  }

  // ── The bank

  private thinCard(s: Extract<Standing, { kind: "thin" }>): void {
    this.card("The account is thin", `
      The bank wants the next well's dry-hole cost covered before it will fund a spud.
      <dl class="facts">
        <div><dt>Cash + credit</dt><dd>${moneyK(s.have)}</dd></div>
        <div><dt>Next well needs</dt><dd>${moneyK(s.need)}</dd></div>
        <div><dt>Oil a month</dt><dd>${moneyK(s.monthly)} <small>net</small></dd></div>
      </dl>
      <p class="hint">At today's price the wells get you there in <strong>${months(s.months)}</strong>.${s.months > 36 ? " Selling a well raises cash now, at seventy cents on the dollar." : ""}</p>`,
      [
        { label: "Let the wells pump", note: "three months", primary: s.months <= 60, onClick: () => this.wait(24 * 91) },
        ...(producing(this.c).length ? [{ label: "Sell a well", onClick: () => this.saleCard(() => this.enterExplore()) }] : []),
        { label: "Close the company", primary: s.months > 60, onClick: () => this.confirmClose() },
      ], undefined, { tall: true });
  }

  private deficientCard(s: Extract<Standing, { kind: "deficient" }>): void {
    const left = Math.max(0, (s.cureBy - this.c.hours) / 24);
    this.card("The bank wants its money", `
      The loan is past the borrowing base: the bank lends ${moneyK(s.line)} against your reserves, and you owe ${moneyK(s.owe)}.
      <dl class="facts">
        <div><dt>Over the line</dt><dd class="neg">${moneyK(s.owe - s.line)}</dd></div>
        <div><dt>Days to cure</dt><dd>${Math.ceil(left)}</dd></div>
        <div><dt>Oil a month</dt><dd>${moneyK(s.monthly)} <small>net</small></dd></div>
      </dl>
      <p class="hint">Bring it inside the line by ${dateOf(s.cureBy)}, by pumping it down or selling a well, or the bank forecloses on the lease. No new wells until then.</p>`,
      [
        { label: "Pump it down", note: `${Math.ceil(left)} days`, primary: true, onClick: () => this.wait(Math.max(24, s.cureBy - this.c.hours)) },
        ...(producing(this.c).length ? [{ label: "Sell a well", onClick: () => this.saleCard(() => this.enterExplore()) }] : []),
        { label: "Close the company", onClick: () => this.confirmClose() },
      ], undefined, { tall: true });
  }

  private saleCard(back: () => void): void {
    const ws = producing(this.c);
    this.screen(() => this.card("Sell a well", `In the bust a buyer pays about ${Math.round(SALE_FRACTION * 100)} cents on the PV10 dollar. The sale ends the well's oil money and takes its reserves out of the borrowing base.
      <p class="money-line">${fundsLine(this.c)}</p>`, [
      ...ws.map((w) => ({
        label: `Sell ${w.name.replace("Caprock Draw 14 ", "")}`,
        note: `${num(rateAt(w.ip, this.c.hours - w.onlineHour))} BOPD · ${moneyK(salePrice(this.c, w))}`,
        onClick: () => {
          const v = sellWell(this.c, w);
          this.sound.cash();
          this.toast(`${w.name} sold for ${moneyK(v)}.`, "good");
          this.refreshStats();
          back();
        },
      })),
      { label: "Keep them", onClick: back },
    ], undefined, { tall: true, stack: true }));
  }

  private confirmClose(): void {
    const sale = producing(this.c).reduce((t, w) => t + salePrice(this.c, w), 0);
    const net = cash(this.c.book) + sale;
    const back = this.current;
    this.screen(() => this.card("Close the company?", `Sell the wells for about ${moneyK(sale)}, pay off the bank and close the books. ${net >= 0 ? `About <strong>${moneyK(net)}</strong> would be left of the ${moneyK(START_CASH)} you started with.` : `The wells won't cover the loan: <strong>${moneyK(-net)}</strong> short. That is bankruptcy.`}`, [
      { label: "Close the company", primary: true, onClick: () => this.closeCompany() },
      { label: "Not yet", onClick: () => (back ? this.screen(back) : this.enterExplore()) },
    ]));
  }

  /** The wells can never pay for another well: sell out, settle with the bank, and close the books. */
  private strandedEnd(s: Extract<Standing, { kind: "stranded" }>): void {
    for (const w of producing(this.c)) sellWell(this.c, w);
    this.refreshStats();
    const left = cash(this.c.book);
    this.ending(left < 0 ? "broke" : "stranded", left < 0
      ? `The wells can never pay for another well (it needs about ${moneyK(s.need)}; there is ${moneyK(s.have)}), and selling them doesn't cover the loan.`
      : `The wells can never pay for another well, even at sixteen-dollar oil: it needs about ${moneyK(s.need)}, and there is ${moneyK(s.have)}.`);
  }

  private closeCompany(): void {
    for (const w of producing(this.c)) sellWell(this.c, w);
    this.refreshStats();
    this.ending(cash(this.c.book) < 0 ? "broke" : "closed", cash(this.c.book) < 0 ? "The wells sold for less than the company owed." : "");
  }

  // ── Ends

  private ending(kind: EndKind, reason = ""): void {
    this.mode = "over";
    this.ffwd = null;
    this.after = null;
    this.endState = { kind, reason };
    this.world.overview();
    const s = summarize(this.c);
    const gain = s.value - s.start;
    const title = kind === "broke" ? "Bankrupt" : kind === "closed" ? "The company is closed" : kind === "stranded" ? "Out of the drilling business" : gain >= 0 ? "The lease is drilled up" : "Drilled up, and short";
    const lede = kind === "broke"
      ? `${reason} The bank takes the lease and the pumpjacks with it. ${dateOf(this.c.hours)}.`
      : kind === "stranded"
        ? `${reason} The wells are sold and the bank is paid: <strong>${moneyK(s.cash)}</strong> is left of the ${moneyK(s.start)} you started with.`
        : kind === "closed"
        ? `The wells are sold and the bank is paid. You walk away with <strong>${moneyK(s.cash)}</strong> of the ${moneyK(s.start)} you started with.`
        : `Every pad is drilled. The company is worth <strong>${moneyK(s.value)}</strong> (cash plus ten years of production at today's price, discounted), against the ${moneyK(s.start)} it started with.`;
    if (kind === "broke") this.sound.bad();
    else this.sound.good();
    const verdict = kind === "broke" ? "" : `<p class="verdict ${gain >= 0 ? "good" : "bad"}">${gain >= 0 ? `Up ${moneyK(gain)}: ${(s.value / s.start).toFixed(1)}× the opening capital.` : `Down ${moneyK(-gain)}.`}</p>`;
    const factors = s.factors.length ? `<h3>What cost the company most</h3><ul class="factors">${s.factors.map((f) => `<li>${f}</li>`).join("")}</ul>` : "";
    const wells = this.c.wells.length
      ? `<h3>The wells</h3><table class="costs wells"><tr class="head"><td>Well</td><td>Days</td><td>In pay</td><td>IP</td><td>Cost</td></tr>${this.c.wells.map((w) => `<tr${w.status === "plugged" ? ' class="bad"' : ""}><td>${w.name.replace("Caprock Draw 14 ", "")}${w === s.best ? " <small>best</small>" : ""}<small>${w.status === "plugged" ? "plugged" : w.status === "sold" ? "sold" : w.discovery ? "discovery" : ""}</small></td><td>${w.days.toFixed(1)}</td><td>${Math.round((100 * w.payFt) / Math.max(1, w.lateralFt))}%</td><td>${w.ip}</td><td>${moneyK(w.cost)}</td></tr>`).join("")}</table>`
      : "";
    const body = `
      <p class="lede">${lede}</p>
      ${verdict}
      <dl class="facts grid">
        <div><dt>Time in business</dt><dd>${s.months < 1 ? "Under a month" : `${Math.round(s.months)} months`}</dd></div>
        <div><dt>Wells drilled</dt><dd>${s.wells} <small>${s.good} good · ${s.marginal} marginal · ${s.plugged} plugged</small></dd></div>
        <div><dt>Footage</dt><dd>${num(s.footage)} <small>ft</small></dd></div>
        <div><dt>Oil produced</dt><dd>${num(s.barrels)} <small>bbl</small></dd></div>
        <div><dt>Oil revenue</dt><dd>${moneyK(s.revenue)} <small>net</small></dd></div>
        <div><dt>Spent</dt><dd>${moneyK(s.spent)}</dd></div>
        <div><dt>In the pay</dt><dd>${s.lateral > 0 ? `${Math.round((100 * s.pay) / s.lateral)}%` : "—"} <small>of ${num(s.lateral)} ft</small></dd></div>
        <div><dt>Interest paid</dt><dd>${moneyK(s.interest)}</dd></div>
        <div><dt>${s.debt > 0 ? "Owed the bank" : "Cash"}</dt><dd${s.debt > 0 ? ' class="neg"' : ""}>${moneyK(s.debt > 0 ? s.debt : s.cash)}</dd></div>
      </dl>
      ${s.best ? `<p class="hint">Best well: <strong>${s.best.name}</strong>, ${num(wellBarrels(this.c, s.best))} barrels from a ${s.best.ip} BOPD start.</p>` : ""}
      ${factors}
      ${wells}`;
    this.screen(() => this.card(title, body, [
      { label: "Start a new company", primary: true, onClick: () => this.restart(false) },
      { label: "Title screen", onClick: () => this.restart(true) },
    ], undefined, { tall: true }));
  }

  // ── Menu and books

  private openMenu(): void {
    if (this.mode === "title" || this.mode === "rigup" || this.ffwd) return;
    if (this.overlay) return this.closeOverlay();
    this.underlay = this.current;
    this.setOverlay(true);
    this.renderMenu();
  }

  private renderMenu(): void {
    const drilling = this.mode === "drill";
    const over = this.mode === "over";
    this.card("Menu", `${dateOf(this.c.hours)} · ${this.c.wells.length} well${this.c.wells.length === 1 ? "" : "s"} · company worth about ${moneyK(companyValue(this.c))}.`, [
      { label: drilling ? "Back to the rig" : "Back", primary: true, onClick: () => this.closeOverlay() },
      { label: "The books", onClick: () => this.renderBooks(true) },
      { label: `Training notes: ${this.tutor.enabled ? "on" : "off"}`, onClick: () => { this.tutor.setEnabled(!this.tutor.enabled); this.renderMenu(); } },
      ...(over ? [] : [{ label: "Start a new company", onClick: () => this.confirmRestart() }]),
      { label: "Title screen", note: "company saved", onClick: () => this.restart(true) },
    ], undefined, { stack: true });
  }

  private confirmRestart(): void {
    if (this.mode === "over") return this.restart(false);
    this.card("Leave this company?", "The saved company, its lease, its wells and its books, is replaced by a new one on a new lease.", [
      { label: "Start a new company", primary: true, onClick: () => this.restart(false) },
      { label: "Keep playing", onClick: () => this.renderMenu() },
    ]);
  }

  private openBooks(): void {
    if (this.mode === "title" || this.mode === "rigup" || this.ffwd || this.mode === "drill") return;
    if (!this.overlay) {
      this.underlay = this.current;
      this.setOverlay(true);
    }
    this.renderBooks(false);
  }

  private renderBooks(fromMenu: boolean): void {
    const c = this.c;
    const b = c.book;
    const line = creditLine(c);
    const row = (k: string, v: number) => (v ? `<tr${v < 0 ? "" : ' class="good"'}><td>${k}</td><td>${money(v)}</td></tr>` : "");
    const flows = [
      row("Opening capital", categoryTotal(b, "capital")),
      row("Oil sales (net)", categoryTotal(b, "oil sales")),
      row("Wells sold", categoryTotal(b, "well sale")),
      row("Move-in, roads and pads", categoryTotal(b, "move-in")),
      row("Drilling", categoryTotal(b, "drilling")),
      row("Casing and cement", categoryTotal(b, "casing")),
      row("Completions", categoryTotal(b, "completion")),
      row("Plugging", categoryTotal(b, "abandonment")),
      row("Seismic", categoryTotal(b, "seismic")),
      row("Interest", categoryTotal(b, "interest")),
    ].join("");
    const ws = c.wells.map((w) => `<tr${w.status === "plugged" ? ' class="bad"' : ""}><td>${w.name.replace("Caprock Draw 14 ", "")} <small>${w.status}</small></td><td>${w.status === "producing" ? `${num(rateAt(w.ip, c.hours - w.onlineHour))} BOPD` : "—"}</td></tr>`).join("");
    const need = freePads(c).length && !onDiscovery(c) ? Math.min(...freePads(c).map((p) => afe(c, makePlan(ground(c.seed), c.k, p, bestAzimuth(c, p))).dryHole)) : 0;
    this.card("The books", `
      <dl class="facts grid">
        <div><dt>Cash</dt><dd${cash(b) < 0 ? ' class="neg"' : ""}>${money(cash(b))}</dd></div>
        <div><dt>Borrowing base</dt><dd>${moneyK(line)}</dd></div>
        <div><dt>Cash + credit</dt><dd>${moneyK(headroom(c))}</dd></div>
        <div><dt>Production</dt><dd>${num(production(c))} <small>BOPD</small></dd></div>
        <div><dt>Net a month</dt><dd>${moneyK(monthlyCashFlow(c))} <small>after interest</small></dd></div>
        <div><dt>Company value</dt><dd>${moneyK(companyValue(c))}</dd></div>
      </dl>
      <p class="hint">${onDiscovery(c) ? `The discovery well is drilled under ${CONTRACTOR}'s cap: at most ${moneyK(DISCOVERY_NTE)} to casing point.` : need ? `The cheapest well left needs about ${moneyK(need)} for the dry hole. ${headroom(c) >= need ? "The bank will fund it." : "The bank won't fund it yet."}` : "Every pad is drilled."} Debt costs 11.5% a year; past the line, the bank gives ${CURE_DAYS} days to cure.</p>
      ${ws ? `<h3>Wells</h3><table class="costs">${ws}</table>` : ""}
      <h3>Where the money went</h3><table class="costs">${flows}<tr class="total"><td>Cash now</td><td>${money(cash(b))}</td></tr></table>`, [
      { label: "Back", primary: true, onClick: () => (fromMenu ? this.renderMenu() : this.closeOverlay()) },
    ], undefined, { tall: true });
  }

  private closeOverlay(): void {
    if (!this.overlay) return;
    this.setOverlay(false);
    const u = this.underlay;
    this.underlay = null;
    if (this.mode === "drill") this.hideCard();
    else if (u) this.screen(u);
    else this.hideCard();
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
      advance(this.c, step);
      f.left -= step;
      if (this.after) this.afterHours = f.left;
      if (f.left <= 0) {
        this.ffwd = null;
        this.sound.cash();
        this.continueAfter(f.after);
      }
    }
    // The field's life: tankers to the battery, the odd pickup on the county road.
    const now = performance.now() / 1000;
    const prod = production(this.c);
    if (prod > 0 && now - this.lastTanker > Math.max(7, 40 - prod / 25) && this.mode !== "drill") {
      this.lastTanker = now;
      this.world.tankerRun();
    }
    if (now - this.lastCounty > 22 && this.mode !== "drill") {
      this.lastCounty = now;
      this.world.countyTraffic();
    }
    this.menuBtn.disabled = this.mode === "rigup" || !!this.ffwd;
    // The chrome's edges are measured a few times a second (enough to follow the sheet's 0.35 s
    // slide), not every frame: each read after a DOM write forces a layout.
    this.frameT += dt;
    if (this.frameT > 0.2) {
      this.frameT = 0;
      this.measureChrome();
    }
    this.world.update(dt, { rotary, ...(block !== undefined ? { block } : {}), shake, ...(padId ? { padId } : {}) });
    this.saveT += dt;
    if (this.saveT > 3 && (this.mode === "drill" || this.ffwd)) {
      this.saveT = 0;
      this.persist();
    }
    this.hudT += dt;
    if (this.hudT > 0.12) {
      this.hudT = 0;
      this.refreshStats();
    }
    this.placeLabels();
  }

  /** Where the top bar and the sheet are, for the camera and the labels to keep clear of. */
  private measureChrome(): void {
    const sheetOn = this.sheet.classList.contains("show");
    this.topBottom = this.top.getBoundingClientRect().bottom;
    const tb = Math.round(this.topBottom);
    if (tb !== this.topVar && this.mode !== "title" && this.mode !== "drill") {
      this.topVar = tb;
      this.ui.style.setProperty("--top", `${tb}px`);
    }
    this.sheetBox = sheetOn ? this.sheet.getBoundingClientRect() : null;
    this.world.frame = {
      top: this.mode === "title" ? 0 : this.topBottom,
      bottom: this.sheetBox ? Math.max(0, innerHeight - this.sheetBox.top) * (innerWidth < 700 ? 1 : 0) : 0,
      left: this.sheetBox && innerWidth >= 700 ? this.sheetBox.right : 0,
    };
  }

  private placeLabels(): void {
    const show = this.mode === "explore" || this.mode === "plan" || this.mode === "production" || this.mode === "over";
    const disc = onDiscovery(this.c);
    for (const [id, l] of this.labels) {
      const p = this.world.pads.get(id)!;
      const s = show ? this.world.project(this.labelPos.set(p.x, p.y + 3.2, p.z)) : null;
      const topLimit = this.topBottom + 40;
      // Gone when its pad is off the screen or behind the sheet; near the edge it slides in to stay whole.
      const b = this.sheetBox;
      if (!s || s.y < topLimit || s.x < 8 || s.x > innerWidth - 8 || (b && s.y > b.top && s.y - 44 < b.bottom && s.x > b.left - 40 && s.x < b.right + 40)) {
        if (l.style.display !== "none") l.style.display = "none";
        continue;
      }
      if (l.style.display) l.style.display = "";
      const tf = `translate(${Math.round(Math.min(innerWidth - 66, Math.max(66, s.x)))}px, ${Math.round(s.y)}px) translate(-50%, -100%)`;
      if (l.style.transform !== tf) l.style.transform = tf;
      const w = this.c.wells.find((x) => x.pad === id);
      const span = l.querySelector("span")!;
      const prospectPad = disc && id === this.c.prospect.pad.id;
      const txt = w ? (w.status === "producing" ? `${num(rateAt(w.ip, this.c.hours - w.onlineHour))} BOPD` : w.status === "sold" ? "Sold" : "P&A") : prospectPad ? "Prospect" : "Staked";
      if (span.textContent !== txt) span.textContent = txt;
      l.classList.toggle("sel", id === this.selected);
      l.classList.toggle("done", !!w);
      l.classList.toggle("dry", w?.status === "plugged" || w?.status === "sold");
      l.classList.toggle("prospect", prospectPad);
    }
  }

  private key(e: KeyboardEvent): void {
    if (e.key === "Escape" && this.mode !== "title") {
      if (this.tutor.open) this.tutor.close();
      else this.openMenu();
      return;
    }
    if (this.mode === "drill" && this.drill && !this.overlay && !this.tutor.open) this.dh.key(e);
  }
}

/** One line on the company's money: what it has, what the bank will lend, and what it owes. */
function fundsLine(c: Company): string {
  const cs = cash(c.book), line = creditLine(c);
  return `Cash <b${cs < 0 ? ' class="neg"' : ""}>${moneyK(cs)}</b> · borrowing base <b>${moneyK(line)}</b> · available <b>${moneyK(headroom(c))}</b>`;
}

function setText(e: HTMLElement, t: string): void {
  if (e.textContent !== t) e.textContent = t;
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
  private minLateral = 0;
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
  private slideSw: { root: HTMLElement; rotate: HTMLButtonElement; slide: HTMLButtonElement };
  private mudVal = el("b");
  private actions: DrillActions | null = null;
  /** The dial's hub: the toolface in a directional driller's words (HS, 30R, LS, 60L). */
  private tfHub: HTMLButtonElement;
  private tfLeft!: HTMLButtonElement;
  private tfRight!: HTMLButtonElement;
  private tfPresets!: HTMLElement;
  private flashF = -1;
  private flashT = 0;
  private headEls!: Record<"name" | "phase" | "md" | "tvd" | "inc" | "azi" | "day" | "well" | "cash", HTMLElement> & { cashCell: HTMLElement; wellCell: HTMLElement };
  private coachText = "";
  private layoutDirty = true;
  private cachedInsets = { top: 0, bottom: 0 };
  private mudEls!: { win: HTMLElement; next: HTMLElement; mw: HTMLElement; tgt: HTMLElement };

  constructor(private sound: Sound, private world: World, private onMenu: () => void) {
    this.wob = new Lever("Weight on bit", (v) => `${Math.round(v * 60)} klb`, 0.35, ["0", "60"], "WOB");
    this.rpm = new Lever("Rotary", (v) => `${Math.round(v * 180)} rpm`, 0.5, ["0", "180"]);
    this.dial = new Dial(["HS", "R", "LS", "L"], 0, 5, "HS");
    this.tfHub = this.dial.hub;
    this.tfHub.disabled = true;
    this.tfHub.setAttribute("aria-label", "Toolface");
    for (const l of [this.wob, this.rpm]) l.onDetent = () => this.sound.click();
    this.dial.onDetent = () => this.sound.click();
    this.wob.onChange = (v) => { if (this.d) this.d.wob = v; };
    this.rpm.onChange = (v) => { if (this.d) this.d.rpm = v; };
    this.dial.onChange = (a) => {
      if (this.d) this.d.toolface = a;
      setText(this.tfHub, toolfaceName(a));
    };
    // Rotate or slide: the console's most important switch, big, and where the thumb is.
    const sw = el("div", "slideswitch");
    sw.setAttribute("role", "group");
    sw.setAttribute("aria-label", "Rotate or slide");
    const rotate = el("button", "sw-rotate", "Rotate");
    const slide = el("button", "sw-slide", "Slide");
    rotate.type = slide.type = "button";
    rotate.onclick = () => { if (this.d?.slide) this.toggleSlide(); };
    slide.onclick = () => { if (this.d && !this.d.slide) this.toggleSlide(); };
    sw.append(rotate, slide);
    this.slideSw = { root: sw, rotate, slide };
    // Fifteen degrees either way, for a toolface set without dragging the ring.
    const nudge = (dir: -1 | 1) => {
      const b = el("button", `tfnudge ${dir < 0 ? "left" : "right"}`, `<span>${dir < 0 ? "‹" : "›"}</span><small>15°</small>`);
      b.type = "button";
      b.setAttribute("aria-label", `Toolface 15 degrees ${dir < 0 ? "left" : "right"}`);
      b.onclick = () => this.dial.set(this.dial.angle + dir * 15, true);
      return b;
    };
    this.tfLeft = nudge(-1);
    this.tfRight = nudge(1);
    // One tap to the four quarters, the way they are called on the floor.
    this.tfPresets = el("div", "tfpresets");
    for (const [label, a] of [["HS", 0], ["90R", 90], ["LS", 180], ["90L", 270]] as const) {
      const b = el("button", "tfpreset", label);
      b.type = "button";
      b.setAttribute("aria-label", `Toolface ${label}`);
      b.onclick = () => this.dial.set(a, true);
      this.tfPresets.appendChild(b);
    }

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
    this.btnSurface = el("button", "hudmenu hudview", "Surface");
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
    const tfRow = el("div", "tfrow");
    tfRow.append(this.tfLeft, this.dial.root, this.tfRight);
    mid.append(el("div", "ctl-label", "Toolface"), tfRow, this.tfPresets);
    const right = el("div", "btns");
    right.append(this.btnTrip, this.slideSw.root, this.btnTD);
    console.append(this.wob.root, mid, this.rpm.root);
    const deck = el("div", "deck");
    deck.append(this.gauges, this.mudBar, console, right);
    this.root.append(this.head, this.coach, side, this.flabels, deck);
  }

  start(d: Drill, name: string, minLateral: number, actions: DrillActions): void {
    this.d = d;
    this.minLateral = minLateral;
    this.actions = actions;
    this.paused = false;
    this.surface = false;
    this.btnSurface.textContent = "Surface";
    this.wob.set(d.wob);
    this.rpm.set(d.rpm);
    this.dial.set(d.toolface);
    setText(this.tfHub, toolfaceName(d.toolface));
    this.setSlide(d.slide);
    this.head.innerHTML = `
      <div class="well"><b></b><span></span></div>
      <span class="hudtools"><button class="hudmenu" type="button" aria-label="Menu">Menu</button></span>
      <div class="nums">
        <div><span>MD</span><b></b></div>
        <div><span>TVD</span><b></b></div>
        <div><span>Inc</span><b></b></div>
        <div><span>Azi</span><b></b></div>
        <div class="wide"><span>Day</span><b></b></div>
        <div class="wide wellcell"><span>Well</span><b></b></div>
        <div class="cashcell"><span>Cash</span><b></b></div>
      </div>`;
    (this.head.querySelector(".hudmenu") as HTMLButtonElement).onclick = () => this.onMenu();
    this.head.querySelector(".hudtools")!.prepend(this.btnSurface);
    const bs = this.head.querySelectorAll("b");
    this.headEls = {
      name: bs[0]!, phase: this.head.querySelector(".well span")!, md: bs[1]!, tvd: bs[2]!, inc: bs[3]!, azi: bs[4]!, day: bs[5]!, well: bs[6]!, cash: bs[7]!,
      cashCell: this.head.querySelector(".cashcell")!, wellCell: this.head.querySelector(".wellcell")!,
    };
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
      this.root.style.setProperty("--coach-bottom", `${Math.round(coach.bottom)}px`);
    }
    return this.cachedInsets;
  }

  stop(): void {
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
    const { root, rotate, slide } = this.slideSw;
    root.classList.toggle("sliding", on);
    rotate.setAttribute("aria-pressed", String(!on));
    slide.setAttribute("aria-pressed", String(on));
    slide.textContent = on ? "Sliding" : "Slide";
    this.tfHub.classList.toggle("on", on);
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

  frame(d: Drill, dt: number, cashNow: number, wellCost: number, capped: boolean, room: number): void {
    // Keep the controls honest if the sim changed them (a trip ends a slide; the autodriller drives).
    if (d.slide !== this.slideSw.root.classList.contains("sliding")) this.setSlide(d.slide);
    this.wob.set(d.wob);
    this.rpm.set(d.rpm);
    this.dial.set(d.toolface);
    setText(this.tfHub, toolfaceName(d.toolface));
    const busyNow = d.status !== "drilling";
    this.slideSw.rotate.disabled = this.slideSw.slide.disabled = busyNow;
    const f = FORMATIONS[d.formation]!;
    const phase = phaseOf(d);
    const busy = d.status !== "drilling";
    this.btnTrip.disabled = busy || d.status === "td";
    const owed = this.minLateral > 0 && d.lateralFt < this.minLateral;
    this.btnTD.disabled = !d.landed || d.status === "td" || owed;
    setText(this.btnTD, owed && d.landed ? `TD at ${num(this.minLateral)}` : "Call TD");
    this.btnTD.classList.toggle("ready", d.landed && !owed && d.lateralFt > 400);
    this.root.classList.toggle("busy", busy);
    this.root.dataset.phase = phase;

    // Header: fixed nodes, text written only when it changes.
    const h = this.headEls;
    setText(h.phase, `${busy ? d.busyLabel : phaseName(phase, d)} · ${f.name}`);
    setText(h.md, num(d.md));
    setText(h.tvd, num(d.tvd));
    setText(h.inc, `${d.inc.toFixed(1)}°`);
    setText(h.azi, `${String(Math.round((((d.plan.azi + d.azi) % 360) + 360) % 360)).padStart(3, "0")}°`);
    setText(h.day, (d.hours / 24).toFixed(1));
    setText(h.well, `${moneyK(wellCost)}${capped ? " cap" : ""}`);
    h.wellCell.classList.toggle("capped", capped);
    setText(h.cash, moneyK(cashNow));
    h.cashCell.classList.toggle("neg", cashNow < 0);

    const coach = coachLine(d, room, this.minLateral);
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
    setText(this.mudVal, Math.abs(d.mw - d.mwTarget) > 0.05 ? `${d.mw.toFixed(1)} → ${d.mwTarget.toFixed(1)} ppg` : `${d.mw.toFixed(1)} ppg`);

    // Instruments.
    this.gamma.draw(d.log, d.md);
    this.planView.draw(d.path, d.plan.reach, CORRIDOR_FT, { h: d.h, off: d.off });

    // Formation labels beside the section, at their prognosed depths.
    this.flashT = Math.max(0, this.flashT - dt);
    const w = this.world;
    this.anchors.forEach((a, i) => {
      const e = this.flEls[i]!;
      const s = w.sectionToScreen(d.h / 100, a.y);
      // In the lateral the labels would sit on the wellbore; the header names the rock instead.
      if (!s || s.y < this.cachedInsets.top + 12 || s.y > innerHeight * 0.62 || this.surface || phase === "lateral") {
        if (e.style.display !== "none") e.style.display = "none";
        return;
      }
      if (e.style.display) e.style.display = "";
      const tf = `translateY(${Math.round(s.y)}px)`;
      if (e.style.transform !== tf) e.style.transform = tf;
      e.classList.toggle("here", a.formation === d.formation || (a.formation === PAY && d.inPay));
      e.classList.toggle("flash", this.flashT > 0 && a.formation === this.flashF);
    });
  }
}

/** A toolface the way a directional driller says it: HS, 30R, LS, 60L. */
function toolfaceName(a: number): string {
  a = ((Math.round(a) % 360) + 360) % 360;
  if (a === 0) return "HS";
  if (a === 180) return "LS";
  return a < 180 ? `${a}R` : `${360 - a}L`;
}

function phaseName(p: string, d: Drill): string {
  if (p === "vertical") return d.md < d.plan.kop - 300 ? "Vertical" : "Approaching kick-off";
  if (p === "curve") return "Building the curve";
  return "Lateral";
}

/** One line of advice from the driller's chair, the most urgent first. */
function coachLine(d: Drill, room: number, minLateral: number): string {
  const f = FORMATIONS[d.formation]!;
  if (d.status === "tripping") return "Pulling the string. New bit going in.";
  if (d.status === "incident") return `${d.busyLabel}. The clock is running.`;
  if (d.status === "td") return "TD.";
  if (d.wear >= 1) return "<b>The bit is finished.</b> Trip for a new one.";
  if (d.kick > 0.25) return `<b>${d.formation === 1 ? "The salt is washing out." : "The well is flowing."}</b> Weight up the mud past ${f.pore.toFixed(1)}.`;
  if (d.losses) return `<b>Losing mud to the formation.</b> Cut back below ${f.frac.toFixed(1)}.`;
  if (room < 200_000) return `<b>The bank's line is nearly drawn:</b> ${moneyK(Math.max(0, room))} before it calls the note.`;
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
    if (d.md > d.plan.kop - 250) return `Kick-off at ${num(d.plan.kop)} ft. <b>Toolface to HS, tap the hub to slide.</b>`;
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
  if (minLateral > 0 && d.lateralFt < minLateral) return `In the pay. Rotate to hold, keep the gamma cool. <b>${num(minLateral - d.lateralFt)} ft</b> to go on the program.`;
  return "In the pay. Rotate to hold, keep the gamma cool. Call TD when you've run far enough.";
}
