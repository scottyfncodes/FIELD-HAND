/**
 * Field notes: the discovery well's training. Short, one at a time, each shown once at the moment
 * it matters, and the clock stops while one is open. "Skip training" turns them off for good (it is
 * remembered on this device), and the menu turns them back on.
 */
import { el } from "./controls";

const KEY = "fh-tips-off";

export class Tutor {
  readonly root = el("div", "tip");
  private seen = new Set<string>();
  /** The note on screen: seen for offering, but not yet for the save (a resume shows it again). */
  private openId: string | null = null;
  private body = el("div", "tip-body");
  private kicker = el("div", "tip-kicker");
  private done: (() => void) | null = null;
  enabled: boolean;
  onClick: () => void = () => {};

  constructor(private total: number) {
    this.enabled = !read();
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-live", "polite");
    const got = el("button", "btn small primary", "Got it");
    const skip = el("button", "btn small ghost", "Skip training");
    got.type = skip.type = "button";
    got.onclick = () => { this.onClick(); this.close(); };
    skip.onclick = () => {
      this.onClick();
      this.setEnabled(false);
      this.close();
    };
    const row = el("div", "tip-actions");
    row.append(got, skip);
    this.root.append(this.kicker, this.body, row);
    this.root.hidden = true;
  }

  /** Whether a note has been shown (or would never show, with training off). */
  isDone(id: string): boolean {
    return !this.enabled || this.seen.has(id);
  }

  /** The notes already shown, for the save; and restoring them. */
  seenIds(): string[] {
    return [...this.seen].filter((id) => id !== this.openId);
  }

  markSeen(ids: string[]): void {
    for (const id of ids) this.seen.add(id);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  /** Show a note once. Does nothing if training is off, the note was seen, or another is open. */
  offer(id: string, html: string, onClose?: () => void): boolean {
    if (!this.enabled || this.seen.has(id) || this.open) return false;
    this.seen.add(id);
    this.openId = id;
    this.kicker.textContent = `Field note ${this.seen.size} of ${this.total}`;
    this.body.innerHTML = html;
    this.done = onClose ?? null;
    this.root.hidden = false;
    (this.root.querySelector(".btn.primary") as HTMLButtonElement).focus({ preventScroll: true });
    return true;
  }

  close(): void {
    if (!this.open) return;
    this.root.hidden = true;
    this.openId = null;
    const d = this.done;
    this.done = null;
    d?.();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    try {
      if (on) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, "1");
    } catch {
      /* private mode: the choice lasts the session */
    }
  }
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
