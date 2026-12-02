/**
 * Pure eval metrics (unit-tested). Concern-level detection: a concern counts as detected for an
 * image if the model reports it at least once (any zone).
 */
import type { ConcernId, SkinAnalysis, ZoneId } from "@repo/core";

export interface LabelledConcern {
  concernId: ConcernId;
  zones: ZoneId[];
  severity?: "mild" | "moderate" | "severe";
}

export interface EvalItem {
  id: string;
  file: string;
  landmarksFile?: string;
  /** Same person across photos → used for cross-photo consistency. */
  subjectId?: string;
  fitzpatrick?: "I" | "II" | "III" | "IV" | "V" | "VI";
  lighting?: string;
  makeup?: boolean;
  concerns: LabelledConcern[];
}

export interface Prf {
  tp: number;
  fp: number;
  fn: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
}

export function jaccard<T>(a: Iterable<T>, b: Iterable<T>): number {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

function prf(tp: number, fp: number, fn: number): Prf {
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 =
    precision !== null && recall !== null && precision + recall
      ? (2 * precision * recall) / (precision + recall)
      : null;
  return { tp, fp, fn, precision, recall, f1 };
}

export function concernSet(a: SkinAnalysis): Set<ConcernId> {
  return new Set(a.concerns.map((c) => c.concernId));
}

function zonesFor(a: SkinAnalysis, id: ConcernId): Set<ZoneId> {
  return new Set(a.concerns.filter((c) => c.concernId === id).flatMap((c) => c.zones));
}

export interface ItemPrediction {
  item: EvalItem;
  /** One analysis per run of the same image. */
  runs: SkinAnalysis[];
}

export interface EvalReport {
  images: number;
  perConcern: Record<string, Prf>;
  micro: Prf;
  /** Mean zone Jaccard over true positives (first run). */
  zoneAccuracy: number | null;
  /** Mean pairwise Jaccard of concern sets across repeated runs of the same image. */
  runConsistency: number | null;
  /** Mean std-dev of overallScore across repeated runs. */
  overallScoreStd: number | null;
  /** Mean pairwise Jaccard of concern sets across different photos of the same subject. */
  subjectConsistency: number | null;
  byFitzpatrick: Record<string, Prf>;
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

function std(xs: number[]): number {
  const m = mean(xs) ?? 0;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length || 1));
}

export function computeReport(preds: ItemPrediction[]): EvalReport {
  const counts = new Map<string, { tp: number; fp: number; fn: number }>();
  const byFitz = new Map<string, { tp: number; fp: number; fn: number }>();
  const bump = (
    m: Map<string, { tp: number; fp: number; fn: number }>,
    k: string,
    f: "tp" | "fp" | "fn",
  ) => {
    const c = m.get(k) ?? { tp: 0, fp: 0, fn: 0 };
    c[f]++;
    m.set(k, c);
  };
  const zoneScores: number[] = [];
  const runCons: number[] = [];
  const scoreStds: number[] = [];

  for (const { item, runs } of preds) {
    const first = runs[0];
    if (!first) continue;
    const predicted = concernSet(first);
    const truth = new Set(item.concerns.map((c) => c.concernId));
    const fitz = item.fitzpatrick ?? "unknown";
    for (const id of new Set([...predicted, ...truth])) {
      const f = predicted.has(id) && truth.has(id) ? "tp" : predicted.has(id) ? "fp" : "fn";
      bump(counts, id, f);
      bump(byFitz, fitz, f);
      if (f === "tp") {
        const labelZones = item.concerns.filter((c) => c.concernId === id).flatMap((c) => c.zones);
        zoneScores.push(jaccard(zonesFor(first, id), labelZones));
      }
    }
    for (let i = 0; i < runs.length; i++)
      for (let j = i + 1; j < runs.length; j++)
        runCons.push(jaccard(concernSet(runs[i]!), concernSet(runs[j]!)));
    if (runs.length > 1) scoreStds.push(std(runs.map((r) => r.profile.overallScore)));
  }

  const bySubject = new Map<string, Set<ConcernId>[]>();
  for (const { item, runs } of preds) {
    if (item.subjectId && runs[0])
      bySubject.set(item.subjectId, [
        ...(bySubject.get(item.subjectId) ?? []),
        concernSet(runs[0]),
      ]);
  }
  const subjCons: number[] = [];
  for (const sets of bySubject.values())
    for (let i = 0; i < sets.length; i++)
      for (let j = i + 1; j < sets.length; j++) subjCons.push(jaccard(sets[i]!, sets[j]!));

  const total = [...counts.values()].reduce(
    (s, c) => ({ tp: s.tp + c.tp, fp: s.fp + c.fp, fn: s.fn + c.fn }),
    { tp: 0, fp: 0, fn: 0 },
  );
  return {
    images: preds.length,
    perConcern: Object.fromEntries([...counts].sort().map(([k, c]) => [k, prf(c.tp, c.fp, c.fn)])),
    micro: prf(total.tp, total.fp, total.fn),
    zoneAccuracy: mean(zoneScores),
    runConsistency: mean(runCons),
    overallScoreStd: mean(scoreStds),
    subjectConsistency: mean(subjCons),
    byFitzpatrick: Object.fromEntries(
      [...byFitz].sort().map(([k, c]) => [k, prf(c.tp, c.fp, c.fn)]),
    ),
  };
}
