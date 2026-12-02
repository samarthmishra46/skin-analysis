/**
 * Compare two eval result files (e.g. static taxonomy vs knowledge base, or old vs new prompt):
 *   pnpm --filter @repo/ai eval:compare -- evals/results/A.json evals/results/B.json [--fail-on-regression 0.02]
 * Exit code 1 when B's micro-F1 is lower than A's by more than the threshold.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { EvalReport } from "./metrics";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "fail-on-regression": { type: "string" } },
});
if (positionals.length !== 2) {
  console.error("usage: compare.ts <baseline.json> <candidate.json> [--fail-on-regression 0.02]");
  process.exit(2);
}
type Result = { promptVersion: string; kbVersion?: string; model: string; report: EvalReport };
const [a, b] = positionals.map((p) => JSON.parse(readFileSync(p, "utf8")) as Result) as [
  Result,
  Result,
];
const f = (x: number | null) => (x === null ? "  n/a" : `${(x * 100).toFixed(0).padStart(4)}%`);
const d = (x: number | null, y: number | null) =>
  x === null || y === null
    ? "     "
    : `${y - x >= 0 ? "+" : ""}${((y - x) * 100).toFixed(0).padStart(3)}pp`;

console.log(
  `A: ${a.promptVersion} · KB ${a.kbVersion ?? "static"} · ${a.model} · ${a.report.images} images`,
);
console.log(
  `B: ${b.promptVersion} · KB ${b.kbVersion ?? "static"} · ${b.model} · ${b.report.images} images\n`,
);
console.log("concern                                  F1(A)  F1(B)   delta");
for (const id of [
  ...new Set([...Object.keys(a.report.perConcern), ...Object.keys(b.report.perConcern)]),
].sort()) {
  const x = a.report.perConcern[id]?.f1 ?? null;
  const y = b.report.perConcern[id]?.f1 ?? null;
  console.log(`${id.padEnd(38)} ${f(x)}  ${f(y)}  ${d(x, y)}`);
}
const rows: [string, number | null, number | null][] = [
  ["micro F1", a.report.micro.f1, b.report.micro.f1],
  ["micro precision", a.report.micro.precision, b.report.micro.precision],
  ["micro recall", a.report.micro.recall, b.report.micro.recall],
  ["zone accuracy", a.report.zoneAccuracy, b.report.zoneAccuracy],
  ["run consistency", a.report.runConsistency, b.report.runConsistency],
];
console.log("");
for (const [label, x, y] of rows) console.log(`${label.padEnd(38)} ${f(x)}  ${f(y)}  ${d(x, y)}`);
for (const fitz of [
  ...new Set([...Object.keys(a.report.byFitzpatrick), ...Object.keys(b.report.byFitzpatrick)]),
].sort()) {
  const x = a.report.byFitzpatrick[fitz]?.f1 ?? null;
  const y = b.report.byFitzpatrick[fitz]?.f1 ?? null;
  console.log(`${`F1 Fitzpatrick ${fitz}`.padEnd(38)} ${f(x)}  ${f(y)}  ${d(x, y)}`);
}

const threshold = values["fail-on-regression"] ? Number(values["fail-on-regression"]) : null;
if (
  threshold !== null &&
  a.report.micro.f1 !== null &&
  b.report.micro.f1 !== null &&
  a.report.micro.f1 - b.report.micro.f1 > threshold
) {
  console.error(
    `\n✗ micro-F1 regressed by ${((a.report.micro.f1 - b.report.micro.f1) * 100).toFixed(1)}pp (> ${threshold * 100}pp)`,
  );
  process.exit(1);
}
console.log("\n✓ no regression beyond threshold");
