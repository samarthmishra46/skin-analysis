import { describe, expect, it } from "vitest";
import { computeReport, jaccard, type EvalItem } from "../evals/metrics";
import { sampleAnalysis } from "./helpers";

const item = (concerns: EvalItem["concerns"], extra: Partial<EvalItem> = {}): EvalItem => ({
  id: "x",
  file: "x.jpg",
  concerns,
  ...extra,
});

describe("eval metrics", () => {
  it("jaccard", () => {
    expect(jaccard([1, 2], [2, 3])).toBeCloseTo(1 / 3);
    expect(jaccard([], [])).toBe(1);
  });

  it("computes per-concern precision/recall and zone accuracy", () => {
    const a = sampleAnalysis(); // blackheads@nose_tip, dark_circles@left_under_eye
    const r = computeReport([
      {
        item: item([
          { concernId: "blackheads", zones: ["nose_tip", "chin"] },
          { concernId: "enlarged_pores", zones: ["left_cheek"] },
        ]),
        runs: [a],
      },
    ]);
    expect(r.perConcern.blackheads).toMatchObject({ tp: 1, fp: 0, fn: 0 });
    expect(r.perConcern.dark_circles).toMatchObject({ tp: 0, fp: 1 });
    expect(r.perConcern.enlarged_pores).toMatchObject({ fn: 1 });
    expect(r.micro.precision).toBeCloseTo(0.5);
    expect(r.micro.recall).toBeCloseTo(0.5);
    expect(r.zoneAccuracy).toBeCloseTo(0.5);
  });

  it("measures run and subject consistency", () => {
    const a = sampleAnalysis();
    const b = sampleAnalysis();
    b.concerns = b.concerns.slice(0, 1);
    b.profile.overallScore = 81;
    const r = computeReport([
      { item: item([], { subjectId: "s1" }), runs: [a, b] },
      { item: item([], { id: "y", subjectId: "s1" }), runs: [a] },
    ]);
    expect(r.runConsistency).toBeCloseTo(0.5);
    expect(r.overallScoreStd).toBeCloseTo(5);
    expect(r.subjectConsistency).toBeCloseTo(1);
  });
});
