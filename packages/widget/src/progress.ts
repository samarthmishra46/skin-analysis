/**
 * Scan progress bar width (pure). Real stages from the server set a floor; between stages the
 * bar keeps easing forward on a time curve so a ~30 s analysis never looks frozen. It never
 * reaches 100% before the result arrives and never moves backwards.
 */

export const SCAN_STAGES = [
  "mapping_zones",
  "analysing_texture",
  "checking_pigmentation",
  "evaluating_lines",
  "building_profile",
] as const;

/** Floor for a stage index (-1 = nothing reported yet). */
export function stageFloor(index: number): number {
  return index < 0 ? 8 : 15 + index * 17;
}

/** Time curve: ~40% at 10 s, ~68% at 25 s, ~82% at 40 s, capped at 92%. */
export function timeCurve(elapsedMs: number, tauMs = 22_000): number {
  return Math.min(92, 8 + 88 * (1 - Math.exp(-Math.max(0, elapsedMs) / tauMs)));
}

export function progressWidth(stageIndex: number, elapsedMs: number, previous = 0): number {
  return Math.max(previous, stageFloor(stageIndex), timeCurve(elapsedMs));
}
