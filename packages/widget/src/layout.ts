/**
 * Callout label layout for the annotated results (plan §3 Step D): labels sit in a column on the
 * side of the face nearest their marker, stacked so they never overlap, with a leader line back
 * to the marker. Pure function, coordinates in image pixels.
 */

export interface Anchor {
  id: string;
  x: number;
  y: number;
  /** Rendered label width in px (estimate from text length). */
  width: number;
}

export interface PlacedLabel {
  id: string;
  side: "left" | "right";
  /** Top-left of the label chip. */
  x: number;
  y: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
}

export interface LayoutOptions {
  imageWidth: number;
  imageHeight: number;
  labelHeight: number;
  gap: number;
  margin: number;
  /** x of the face centre (labels go left/right of it). */
  centerX?: number;
}

/** Spread items in a column: keep order by y, push down to avoid overlaps, then pull back up if
 * the stack overflows the bottom. */
function stack(ys: number[], h: number, gap: number, top: number, bottom: number): number[] {
  const out = [...ys];
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.max(out[i]!, top, i > 0 ? out[i - 1]! + h + gap : top);
  }
  const overflow = out.length ? out[out.length - 1]! + h - bottom : 0;
  if (overflow > 0) {
    for (let i = out.length - 1; i >= 0; i--) {
      const limit = i === out.length - 1 ? bottom - h : out[i + 1]! - h - gap;
      out[i] = Math.min(out[i]!, limit);
    }
    // If it still doesn't fit, compress evenly from the top.
    if (out[0]! < top) {
      const step = out.length > 1 ? (bottom - h - top) / (out.length - 1) : 0;
      for (let i = 0; i < out.length; i++) out[i] = top + i * step;
    }
  }
  return out;
}

export function layoutLabels(anchors: readonly Anchor[], o: LayoutOptions): PlacedLabel[] {
  const cx = o.centerX ?? o.imageWidth / 2;
  const sides: Record<"left" | "right", Anchor[]> = { left: [], right: [] };
  for (const a of anchors) sides[a.x < cx ? "left" : "right"].push(a);

  // Balance: if one side has far more labels than fit, move the ones nearest the centre over.
  const capacity = Math.floor((o.imageHeight - 2 * o.margin + o.gap) / (o.labelHeight + o.gap));
  for (const [from, to] of [
    ["left", "right"],
    ["right", "left"],
  ] as const) {
    while (sides[from].length > capacity && sides[to].length < capacity) {
      sides[from].sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx));
      sides[to].push(sides[from].shift()!);
    }
  }

  const placed: PlacedLabel[] = [];
  for (const side of ["left", "right"] as const) {
    const items = [...sides[side]].sort((a, b) => a.y - b.y);
    const ys = stack(
      items.map((a) => a.y - o.labelHeight / 2),
      o.labelHeight,
      o.gap,
      o.margin,
      o.imageHeight - o.margin,
    );
    items.forEach((a, i) => {
      const width = Math.min(a.width, o.imageWidth / 2 - o.margin);
      placed.push({
        id: a.id,
        side,
        x: side === "left" ? o.margin : o.imageWidth - o.margin - width,
        y: ys[i]!,
        width,
        height: o.labelHeight,
        anchorX: a.x,
        anchorY: a.y,
      });
    });
  }
  return placed;
}

/** True if any two labels overlap (used by tests and as a runtime assertion in dev). */
export function hasOverlap(labels: readonly PlacedLabel[]): boolean {
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i]!;
      const b = labels[j]!;
      if (
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height
      )
        return true;
    }
  }
  return false;
}
