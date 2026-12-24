import { describe, expect, it } from "vitest";
import { Governor } from "../../src/world/governor";

/** Run `n` frames whose cost depends on the ratio in force, and return the ratios it moved through. */
function run(g: Governor, n: number, cost: (ratio: number) => number): number[] {
  const seen: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = g.frame(cost(g.ratio));
    if (r !== null) seen.push(r);
  }
  return seen;
}

describe("the resolution governor", () => {
  it("leaves a fast device alone", () => {
    expect(run(new Governor([1.6, 1.3, 1]), 1000, () => 16.7)).toEqual([]);
  });

  it("steps down until the frame rate holds, and stays there", () => {
    const g = new Governor([1.6, 1.3, 1]);
    expect(run(g, 1000, (r) => (r > 1.5 ? 34 : 18))).toEqual([1.3]);
    expect(g.ratio).toBe(1.3);
  });

  it("puts the pixels back when fewer of them don't help", () => {
    const g = new Governor([1.6, 1.3, 1]);
    expect(run(g, 1000, () => 33.3)).toEqual([1.3, 1.6]);
    expect(g.ratio).toBe(1.6);
  });

  it("keeps a step that helped even if the next one doesn't", () => {
    const g = new Governor([1.6, 1.3, 1]);
    expect(run(g, 1000, (r) => (r > 1.5 ? 50 : 33.3))).toEqual([1.3, 1, 1.3]);
  });

  it("ignores stalls", () => {
    expect(run(new Governor([2, 1]), 1000, () => 900)).toEqual([]);
  });
});
