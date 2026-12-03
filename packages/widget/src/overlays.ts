/**
 * Per-category photo overlays (results carousel + PDF). Pure: findings + landmarks → a list of
 * shapes in image pixels. `svg.ts` and `canvas.ts` draw the same shapes, so the PDF matches
 * the screen.
 *
 * Styles (see CategoryDef.overlay): acne boxes, wrinkle outlines, pigmentation pins with zone
 * labels, pore scatter, dark-circle dashed ovals in a box, oiliness sheen, redness tint,
 * texture dotted outlines.
 */

import type { ConcernFinding } from "@repo/core";
import {
  boundsOf,
  CATEGORIES,
  FACE_ZONES,
  labelPoint,
  pointInShape,
  ringArea,
  samplePointsInShape,
  seededRandom,
  zoneShape,
  type CategoryId,
  type CategoryView,
  type Point,
  type ZoneId,
  type ZoneShape,
} from "@repo/core/taxonomy";

export type Shape =
  | {
      t: "poly";
      rings: Point[][];
      stroke?: string;
      width?: number;
      fill?: string;
      fillOpacity?: number;
      dash?: number[];
    }
  | {
      t: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      stroke: string;
      width: number;
      fill?: string;
      fillOpacity?: number;
    }
  | {
      t: "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      stroke: string;
      width: number;
      dash?: number[];
    }
  | { t: "dot"; x: number; y: number; r: number; fill: string; stroke?: string; width?: number }
  | { t: "label"; x: number; y: number; text: string; size: number };

export interface Layer {
  /** Category the shapes belong to (null = red-flag-only finding). */
  category: CategoryId | null;
  shapes: Shape[];
}

export interface OverlayContext {
  landmarks: readonly Point[];
  width: number;
  height: number;
  /** Stable per scan, so scatter patterns don't change between renders. */
  seed: string;
}

export const RED_FLAG_COLOUR = "#f97316";

/** Face width in pixels (cheekbone to cheekbone), the unit for all overlay sizes. */
export function faceWidth(ctx: OverlayContext): number {
  const l = ctx.landmarks[234];
  const r = ctx.landmarks[454];
  if (!l || !r) return ctx.width * 0.5;
  return Math.max(40, Math.abs(r.x - l.x) * ctx.width);
}

/**
 * Drawing unit for stroke widths and marker sizes. Tied to the image width (≈ the displayed
 * width) rather than the face, so lines stay ~2 CSS px however much of the frame the face fills.
 */
export function unit(ctx: OverlayContext): number {
  return ctx.width;
}

function titleCase(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

const toPx = (ctx: OverlayContext) => (p: Point) => ({ x: p.x * ctx.width, y: p.y * ctx.height });

function zonesOf(findings: readonly ConcernFinding[]): ZoneId[] {
  return [...new Set(findings.flatMap((f) => f.zones).filter((z) => z !== "full_face"))];
}

function shapeOf(ctx: OverlayContext, z: ZoneId): ZoneShape {
  return zoneShape(ctx.landmarks, z);
}

/** Model points that fall inside one of the finding's zones (normalised). */
function insidePoints(ctx: OverlayContext, f: ConcernFinding): Point[] {
  const shapes = f.zones.filter((z) => z !== "full_face").map((z) => shapeOf(ctx, z));
  return f.points.filter((p) => shapes.some((s) => pointInShape(p, s)));
}

/** Spot positions for a point finding: model points inside its zones, else zone centres. */
function spotPoints(ctx: OverlayContext, f: ConcernFinding): Point[] {
  const inside = insidePoints(ctx, f);
  if (inside.length) return inside;
  return f.zones.filter((z) => z !== "full_face").map((z) => labelPoint(shapeOf(ctx, z)));
}

function dedupe(points: Point[], minDist: number): Point[] {
  const out: Point[] = [];
  for (const p of points)
    if (!out.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < minDist)) out.push(p);
  return out;
}

function zoneRings(ctx: OverlayContext, z: ZoneId): Point[][] {
  const s = shapeOf(ctx, z);
  const px = toPx(ctx);
  return [s.outer.map(px), ...s.holes.map((h) => h.map(px))];
}

// ------------------------------------------------------------------ styles

function boxes(ctx: OverlayContext, findings: readonly ConcernFinding[], colour: string): Shape[] {
  const fw = unit(ctx);
  const size = Math.max(faceWidth(ctx) * 0.07, fw * 0.05);
  const out: Shape[] = [];
  const spots = dedupe(
    findings
      .filter((f) => f.shape === "point")
      .flatMap((f) => spotPoints(ctx, f))
      .map(toPx(ctx)),
    size * 0.6,
  );
  for (const p of spots)
    out.push({
      t: "rect",
      x: p.x - size / 2,
      y: p.y - size / 2,
      w: size,
      h: size,
      stroke: colour,
      width: fw * 0.006,
    });
  for (const z of zonesOf(findings.filter((f) => f.shape === "area")))
    out.push({
      t: "poly",
      rings: zoneRings(ctx, z),
      stroke: colour,
      width: fw * 0.005,
      dash: [fw * 0.004, fw * 0.014],
    });
  return out;
}

function outlines(
  ctx: OverlayContext,
  findings: readonly ConcernFinding[],
  colour: string,
): Shape[] {
  const fw = unit(ctx);
  return zonesOf(findings).map((z) => ({
    t: "poly" as const,
    rings: zoneRings(ctx, z),
    stroke: colour,
    width: fw * 0.006,
    fill: "#ffffff",
    fillOpacity: 0.22,
  }));
}

function pins(
  ctx: OverlayContext,
  findings: readonly ConcernFinding[],
  colour: string,
  labels: boolean,
): Shape[] {
  const fw = unit(ctx);
  const px = toPx(ctx);
  const out: Shape[] = [];
  const small = dedupe(
    findings
      .filter((f) => f.shape === "point")
      .flatMap((f) => insidePoints(ctx, f))
      .map(px),
    fw * 0.02,
  );
  for (const p of small) out.push({ t: "dot", x: p.x, y: p.y, r: fw * 0.008, fill: colour });
  for (const z of zonesOf(findings.filter((f) => f.shape === "area")))
    out.push({
      t: "poly",
      rings: zoneRings(ctx, z),
      stroke: colour,
      width: fw * 0.005,
      fill: colour,
      fillOpacity: 0.12,
      dash: [fw * 0.004, fw * 0.012],
    });

  const size = Math.max(11, fw * 0.036);
  const placed: { x: number; y: number; w: number }[] = [];
  for (const z of zonesOf(findings)) {
    const c = px(labelPoint(shapeOf(ctx, z)));
    out.push({
      t: "dot",
      x: c.x,
      y: c.y,
      r: fw * 0.016,
      fill: colour,
      stroke: "#fde68a",
      width: fw * 0.005,
    });
    if (!labels) continue;
    const text = titleCase(FACE_ZONES[z].label);
    const w = text.length * size * 0.62 + size * 1.4;
    const h = size * 1.7;
    let y = c.y - fw * 0.025 - h / 2;
    // Nudge down until it doesn't overlap an earlier label.
    for (
      let i = 0;
      i < 6 && placed.some((p) => Math.abs(p.x - c.x) < (p.w + w) / 2 && Math.abs(p.y - y) < h);
      i++
    )
      y += h * 1.1;
    const x = Math.min(ctx.width - w / 2 - 4, Math.max(w / 2 + 4, c.x));
    y = Math.min(ctx.height - h / 2 - 4, Math.max(h / 2 + 4, y));
    placed.push({ x, y, w });
    out.push({ t: "label", x, y, text, size });
  }
  return out;
}

const SCATTER_COUNT = { mild: 9, moderate: 15, severe: 22 } as const;

function scatter(
  ctx: OverlayContext,
  findings: readonly ConcernFinding[],
  colour: string,
): Shape[] {
  const fw = unit(ctx);
  const px = toPx(ctx);
  const rand = seededRandom(`${ctx.seed}:scatter`);
  const cheekArea = Math.abs(ringArea(shapeOf(ctx, "left_cheek").outer)) || 0.01;
  const spacing = (faceWidth(ctx) * 0.03) / ctx.width;
  const out: Shape[] = [];
  const seen: Point[] = [];
  for (const f of findings) {
    const model = insidePoints(ctx, f);
    for (const z of f.zones.filter((zz) => zz !== "full_face")) {
      const s = shapeOf(ctx, z);
      const factor = Math.min(1.5, Math.max(0.4, Math.abs(ringArea(s.outer)) / cheekArea));
      const want = Math.round(SCATTER_COUNT[f.severity] * factor);
      const own = model.filter((p) => pointInShape(p, s));
      const extra = samplePointsInShape(s, Math.max(0, want - own.length), rand, spacing);
      for (const p of [...own, ...extra]) {
        if (seen.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < spacing * 0.5)) continue;
        seen.push(p);
      }
    }
  }
  for (const p of seen.map(px))
    out.push({ t: "dot", x: p.x, y: p.y, r: fw * 0.0055, fill: colour });
  return out;
}

function eyeOvals(
  ctx: OverlayContext,
  findings: readonly ConcernFinding[],
  colour: string,
): Shape[] {
  const fw = unit(ctx);
  const px = toPx(ctx);
  const zones = zonesOf(findings);
  const under: ZoneId[] = zones.filter((z) => z === "left_under_eye" || z === "right_under_eye");
  const out: Shape[] = [];
  const boxPts: Point[] = [];
  for (const z of under) {
    const ring = shapeOf(ctx, z).outer.map(px);
    const b = boundsOf(ring);
    boxPts.push(...ring);
    out.push({
      t: "ellipse",
      cx: b.x + b.w / 2,
      cy: b.y + b.h * 0.55,
      rx: b.w * 0.5,
      ry: Math.max(b.h * 0.42, faceWidth(ctx) * 0.03),
      stroke: colour,
      width: fw * 0.007,
      dash: [fw * 0.018, fw * 0.011],
    });
  }
  // Other zones (e.g. eyelids, crow's feet for puffiness): dashed outlines.
  for (const z of zones.filter((zz) => !under.includes(zz)))
    out.push({
      t: "poly",
      rings: zoneRings(ctx, z),
      stroke: colour,
      width: fw * 0.006,
      dash: [fw * 0.018, fw * 0.011],
    });
  if (boxPts.length) {
    // White frame around both eyes and the under-eye area.
    for (const z of ["left_upper_eyelid", "right_upper_eyelid"] as const)
      boxPts.push(...shapeOf(ctx, z).outer.map(px));
    const b = boundsOf(boxPts);
    const pad = faceWidth(ctx) * 0.03;
    out.unshift({
      t: "rect",
      x: b.x - pad,
      y: b.y - pad,
      w: b.w + pad * 2,
      h: b.h + pad * 2,
      stroke: "#ffffff",
      width: fw * 0.006,
      fill: "#ffffff",
      fillOpacity: 0.1,
    });
  }
  return out;
}

function wash(
  ctx: OverlayContext,
  findings: readonly ConcernFinding[],
  colour: string,
  opacity: number,
  outline: boolean,
): Shape[] {
  const fw = unit(ctx);
  return zonesOf(findings).map((z) => ({
    t: "poly" as const,
    rings: zoneRings(ctx, z),
    fill: colour,
    fillOpacity: opacity,
    ...(outline ? { stroke: colour, width: fw * 0.004, dash: [fw * 0.012, fw * 0.01] } : {}),
  }));
}

function dotted(ctx: OverlayContext, findings: readonly ConcernFinding[], colour: string): Shape[] {
  const fw = unit(ctx);
  return zonesOf(findings).map((z) => ({
    t: "poly" as const,
    rings: zoneRings(ctx, z),
    stroke: colour,
    width: fw * 0.007,
    dash: [0.1, fw * 0.016],
    fill: colour,
    fillOpacity: 0.1,
  }));
}

/** Shapes for one category's findings. `labels` adds zone-name pills (pigmentation slide). */
export function categoryShapes(
  ctx: OverlayContext,
  view: Pick<CategoryView, "id" | "findings">,
  opts: { labels?: boolean } = {},
): Shape[] {
  const findings = view.findings.filter((f) => f.zones.some((z) => z !== "full_face"));
  if (!findings.length || ctx.landmarks.length < 468) return [];
  const def = CATEGORIES[view.id];
  const shapes = (() => {
    switch (def.overlay) {
      case "boxes":
        return boxes(ctx, findings, def.colour);
      case "outline":
        return outlines(ctx, findings, def.colour);
      case "pins":
        return pins(ctx, findings, def.colour, opts.labels ?? true);
      case "scatter":
        return scatter(ctx, findings, def.colour);
      case "eye_ovals":
        return eyeOvals(ctx, findings, def.colour);
      case "sheen":
        return wash(ctx, findings, def.colour, 0.38, true);
      case "tint":
        return wash(ctx, findings, def.colour, 0.26, false);
      case "dotted":
        return dotted(ctx, findings, def.colour);
    }
  })();
  // Red-flag findings in this category get an orange ring on top.
  const fw = unit(ctx);
  for (const f of findings.filter((ff) => ff.redFlag))
    for (const p of spotPoints(ctx, f).map(toPx(ctx)))
      shapes.push({
        t: "dot",
        x: p.x,
        y: p.y,
        r: fw * 0.03,
        fill: "none",
        stroke: RED_FLAG_COLOUR,
        width: fw * 0.008,
      });
  return shapes;
}

/** Red-flag findings with no category (e.g. "spot worth checking"): orange rings. */
export function redFlagShapes(ctx: OverlayContext, findings: readonly ConcernFinding[]): Shape[] {
  if (ctx.landmarks.length < 468) return [];
  const fw = unit(ctx);
  return findings
    .filter((f) => f.redFlag && f.zones.some((z) => z !== "full_face"))
    .flatMap((f) => spotPoints(ctx, f))
    .map(toPx(ctx))
    .flatMap((p): Shape[] => [
      {
        t: "dot",
        x: p.x,
        y: p.y,
        r: fw * 0.03,
        fill: "none",
        stroke: RED_FLAG_COLOUR,
        width: fw * 0.008,
      },
      { t: "dot", x: p.x, y: p.y, r: fw * 0.008, fill: RED_FLAG_COLOUR },
    ]);
}

/** One layer per category plus uncategorised red flags: the Overview slide (no labels). */
export function overviewLayers(
  ctx: OverlayContext,
  views: readonly CategoryView[],
  uncategorised: readonly ConcernFinding[],
): Layer[] {
  const layers: Layer[] = views.map((v) => ({
    category: v.id,
    shapes: categoryShapes(ctx, v, { labels: false }),
  }));
  layers.push({ category: null, shapes: redFlagShapes(ctx, uncategorised) });
  return layers.filter((l) => l.shapes.length > 0);
}
