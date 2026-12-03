import { describe, expect, it } from "vitest";
import { progressWidth, stageFloor, timeCurve } from "../src/progress";

describe("scan progress bar", () => {
  it("keeps moving with time but never completes on its own", () => {
    expect(timeCurve(0)).toBe(8);
    expect(timeCurve(10_000)).toBeGreaterThan(35);
    expect(timeCurve(30_000)).toBeGreaterThan(timeCurve(10_000));
    expect(timeCurve(10 * 60_000)).toBeLessThanOrEqual(92);
  });

  it("uses the reported stage as a floor and never goes backwards", () => {
    expect(progressWidth(4, 0)).toBe(stageFloor(4));
    expect(progressWidth(-1, 0, 60)).toBe(60);
    expect(progressWidth(0, 20_000)).toBe(timeCurve(20_000));
  });
});
