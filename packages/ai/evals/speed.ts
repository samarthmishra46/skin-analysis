/**
 * Speed benchmark: the same uploads through several model/effort setups, live.
 *
 *   pnpm --filter @repo/ai eval:speed -- --image a.jpg --image b.jpg \
 *     --setup grok-4.7:medium --setup grok-4.3:low --setup grok-4.3:low:nooverlay
 *
 * Each image may have a sibling `<name>.meta.json` (the widget's upload meta: `landmarks`), so the
 * zone overlay is drawn exactly as in production. The first setup is the baseline; the others are
 * compared with it (overall score, parameter scores, concern set, severities).
 * Costs money: every (image × setup) is one live analysis.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Point, SkinAnalysis } from "@repo/core";
import { config as loadEnv } from "dotenv";
import { analyzeSkin, type AnalyzeOutput } from "../src/analyze";
import { getAiConfig, type Effort } from "../src/config";

loadEnv({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

const { values } = parseArgs({
  options: {
    image: { type: "string", multiple: true },
    setup: { type: "string", multiple: true },
    concurrency: { type: "string", default: "4" },
  },
});
const images = values.image ?? [];
const setups = (values.setup ?? []).map((s) => {
  const [model, effort = "medium", flag] = s.split(":");
  return { label: s, model: model!, effort: effort as Effort, overlay: flag !== "nooverlay" };
});
if (!images.length || !setups.length) {
  console.error("usage: --image <file> [--image …] --setup model:effort[:nooverlay] [--setup …]");
  process.exit(1);
}
const base = getAiConfig();
if (base.mock) throw new Error("Mock mode is on (no real key / AI_MOCK=1): nothing to measure.");

interface Run {
  image: string;
  setup: string;
  ok: boolean;
  error?: string;
  latencyMs: number;
  outputTokens: number;
  costUsd: number;
  analysis?: SkinAnalysis;
}

function loadImage(file: string) {
  const metaFile = file.replace(/\.[a-z]+$/i, ".meta.json");
  const landmarks = existsSync(metaFile)
    ? ((JSON.parse(readFileSync(metaFile, "utf8")) as { landmarks?: Point[] }).landmarks ?? null)
    : null;
  return { bytes: readFileSync(file), landmarks };
}

async function runOne(file: string, s: (typeof setups)[number]): Promise<Run> {
  const img = loadImage(file);
  const started = Date.now();
  try {
    const out: AnalyzeOutput = await analyzeSkin({
      image: img.bytes,
      landmarks: s.overlay ? img.landmarks : null,
      config: { ...base, model: s.model, analysisEffort: s.effort },
    });
    return {
      image: path.basename(file),
      setup: s.label,
      ok: true,
      latencyMs: out.latencyMs,
      outputTokens: out.usage.outputTokens,
      costUsd: out.costUsd,
      analysis: out.analysis,
    };
  } catch (err) {
    return {
      image: path.basename(file),
      setup: s.label,
      ok: false,
      error: (err as Error).message,
      latencyMs: Date.now() - started,
      outputTokens: 0,
      costUsd: 0,
    };
  }
}

// Bounded parallelism (xAI handles concurrent requests; latency per request is what we measure).
const jobs = images.flatMap((img) => setups.map((s) => () => runOne(img, s)));
const runs: Run[] = [];
const limit = Math.max(1, Number(values.concurrency));
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(limit, jobs.length) }, async () => {
    while (next < jobs.length) {
      const r = await jobs[next++]!();
      runs.push(r);
      console.log(
        `${r.ok ? "✓" : "✗"} ${r.image} ${r.setup} ${(r.latencyMs / 1000).toFixed(1)}s ` +
          `${r.outputTokens} out $${r.costUsd.toFixed(4)}${r.error ? ` ${r.error}` : ""}`,
      );
    }
  }),
);

const concernSet = (a: SkinAnalysis) => new Set(a.concerns.map((c) => c.concernId));
function compare(a: SkinAnalysis, b: SkinAnalysis) {
  const pa = new Map(a.parameters.map((p) => [p.id, p.score]));
  const diffs = b.parameters.map((p) => Math.abs(p.score - (pa.get(p.id) ?? p.score)));
  const ca = concernSet(a);
  const cb = concernSet(b);
  const shared = [...ca].filter((c) => cb.has(c));
  const union = new Set([...ca, ...cb]).size;
  const sev = new Map(a.concerns.map((c) => [c.concernId, c.severity]));
  return {
    scoreDiff: b.profile.overallScore - a.profile.overallScore,
    paramMad: diffs.reduce((s, d) => s + d, 0) / Math.max(1, diffs.length),
    concernJaccard: union ? shared.length / union : 1,
    severityMatch: shared.length
      ? shared.filter((c) => b.concerns.find((x) => x.concernId === c)!.severity === sev.get(c))
          .length / shared.length
      : 1,
    missing: [...ca].filter((c) => !cb.has(c)),
    extra: [...cb].filter((c) => !ca.has(c)),
  };
}

console.log("\nper setup (mean over images):");
for (const s of setups) {
  const rs = runs.filter((r) => r.setup === s.label && r.ok);
  const mean = (f: (r: Run) => number) => rs.reduce((t, r) => t + f(r), 0) / Math.max(1, rs.length);
  const line = [
    s.label.padEnd(26),
    `${(mean((r) => r.latencyMs) / 1000).toFixed(1)}s`.padStart(7),
    `max ${(Math.max(0, ...rs.map((r) => r.latencyMs)) / 1000).toFixed(1)}s`,
    `${Math.round(mean((r) => r.outputTokens))} out`.padStart(10),
    `$${mean((r) => r.costUsd).toFixed(4)}`,
    `ok ${rs.length}/${images.length}`,
  ];
  console.log(line.join("  "));
}

console.log(`\nvs baseline ${setups[0]!.label}:`);
for (const img of images.map((i) => path.basename(i))) {
  const baseRun = runs.find((r) => r.image === img && r.setup === setups[0]!.label);
  if (!baseRun?.analysis) continue;
  const a = baseRun.analysis;
  console.log(
    `${img}: baseline score ${a.profile.overallScore}, concerns ${[...concernSet(a)]
      .map((c) => `${c}(${a.concerns.find((x) => x.concernId === c)!.severity})`)
      .join(", ")}`,
  );
  for (const s of setups.slice(1)) {
    const r = runs.find((x) => x.image === img && x.setup === s.label);
    if (!r?.analysis) continue;
    const c = compare(a, r.analysis);
    console.log(
      `  ${s.label.padEnd(26)} score ${r.analysis.profile.overallScore} (${c.scoreDiff >= 0 ? "+" : ""}${c.scoreDiff})` +
        `  params ±${c.paramMad.toFixed(1)}  concerns J=${c.concernJaccard.toFixed(2)}` +
        `  severity ${(c.severityMatch * 100).toFixed(0)}%` +
        (c.missing.length ? `  missing ${c.missing.join(",")}` : "") +
        (c.extra.length ? `  extra ${c.extra.join(",")}` : ""),
    );
  }
}

const outDir = path.join(import.meta.dirname, "results");
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `speed-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(outFile, JSON.stringify({ setups, runs }, null, 2));
console.log(`\nraw results: ${outFile}`);
