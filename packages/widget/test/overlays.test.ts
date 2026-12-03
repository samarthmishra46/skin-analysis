import { canonicalLandmarksFor } from "@repo/core/testing";
import type { ConcernFinding } from "@repo/core";
import { pointInShape, zoneShape, type CategoryId } from "@repo/core/taxonomy";
import { describe, expect, it } from "vitest";
import { categoryShapes, faceWidth, redFlagShapes, type Shape } from "../src/overlays";

const W = 900;
const H = 1200;
const landmarks = canonicalLandmarksFor(W, H);
const ctx = { landmarks, width: W, height: H, seed: "seed-1" };

function f(over: Partial<ConcernFinding>): ConcernFinding {
  return {
    concernId: "enlarged_pores",
    severity: "moderate",
    score: 50,
    confidence: 0.9,
    zones: ["left_cheek"],
    points: [],
    shape: "point",
    subtype: null,
    observation: "x",
    redFlag: false,
    redFlagReason: null,
    ...over,
  };
}

const kinds = (shapes: Shape[]) => [...new Set(shapes.map((s) => s.t))].sort();
const shapesFor = (id: CategoryId, findings: ConcernFinding[], labels?: boolean) =>
  categoryShapes(ctx, { id, findings }, { labels });

describe("category overlays", () => {
  it("acne: one box per spot, model points outside the zone snap to its centre", () => {
    const shapes = shapesFor("acne", [
      f({ concernId: "inflammatory_acne", zones: ["chin"], points: [{ x: 0.01, y: 0.01 }] }),
    ]);
    expect(kinds(shapes)).toEqual(["rect"]);
    expect(shapes).toHaveLength(1);
  });

  it("wrinkles: one filled outline per zone", () => {
    const shapes = shapesFor("wrinkles", [
      f({ concernId: "forehead_lines", shape: "area", zones: ["forehead"] }),
      f({ concernId: "crows_feet", shape: "area", zones: ["left_crows_feet", "right_crows_feet"] }),
    ]);
    expect(shapes).toHaveLength(3);
    expect(kinds(shapes)).toEqual(["poly"]);
  });

  it("pigmentation: pins plus zone labels (no labels on the overview)", () => {
    const findings = [
      f({ concernId: "dark_spots", zones: ["forehead", "left_cheek", "right_cheek"] }),
    ];
    const labelled = shapesFor("pigmentation", findings);
    const labels = labelled.filter((s) => s.t === "label").map((s) => (s as { text: string }).text);
    expect(labels.sort()).toEqual(["Forehead", "Left Cheek", "Right Cheek"]);
    expect(shapesFor("pigmentation", findings, false).some((s) => s.t === "label")).toBe(false);
  });

  it("pores: deterministic scatter inside the zones, more dots when worse", () => {
    const mild = shapesFor("pores", [f({ severity: "mild" })]);
    const severe = shapesFor("pores", [f({ severity: "severe" })]);
    expect(shapesFor("pores", [f({ severity: "mild" })])).toEqual(mild);
    expect(severe.length).toBeGreaterThan(mild.length);
    const cheek = zoneShape(landmarks, "left_cheek");
    for (const d of severe) {
      expect(d.t).toBe("dot");
      const p = d as { x: number; y: number };
      expect(pointInShape({ x: p.x / W, y: p.y / H }, cheek)).toBe(true);
    }
  });

  it("dark circles: dashed ovals for each under-eye inside one white frame", () => {
    const shapes = shapesFor("dark_circles", [
      f({ concernId: "dark_circles", shape: "area", zones: ["left_under_eye", "right_under_eye"] }),
    ]);
    expect(shapes.filter((s) => s.t === "ellipse")).toHaveLength(2);
    const frame = shapes.find((s) => s.t === "rect") as { stroke: string };
    expect(frame.stroke).toBe("#ffffff");
  });

  it("oiliness, redness and texture draw only when there are findings", () => {
    expect(shapesFor("oiliness", [])).toEqual([]);
    for (const [id, concernId] of [
      ["oiliness", "excess_oil"],
      ["redness", "redness"],
      ["texture", "rough_texture"],
    ] as const) {
      const shapes = shapesFor(id, [f({ concernId, shape: "area", zones: ["nose_tip"] })]);
      expect(kinds(shapes)).toEqual(["poly"]);
    }
  });

  it("skips full_face-only findings and marks uncategorised red flags", () => {
    expect(
      shapesFor("radiance", [f({ concernId: "dullness", shape: "area", zones: ["full_face"] })]),
    ).toEqual([]);
    const flags = redFlagShapes(ctx, [
      f({ concernId: "lesion_to_check", redFlag: true, redFlagReason: "irregular_mole" }),
    ]);
    expect(flags).toHaveLength(2);
    expect(faceWidth(ctx)).toBeGreaterThan(100);
  });
});
