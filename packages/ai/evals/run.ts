/**
 * Eval runner (plan §4.5). Run on every prompt or model change:
 *   pnpm --filter @repo/ai eval                       # evals/dataset/labels.json, 3 runs per image
 *   pnpm --filter @repo/ai eval -- --runs 1 --limit 5
 *   pnpm --filter @repo/ai eval -- --self-test        # synthetic images, checks the harness only
 *
 * Writes evals/results/<timestamp>_<promptVersion>_<model>.json. Each run calls the real model
 * (costs money) unless mock mode is on.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Point } from "@repo/core";
import { canonicalLandmarksFor } from "@repo/core/testing";
import { config as loadEnv } from "dotenv";
import sharp from "sharp";
import { z } from "zod";
import { analyzeSkin } from "../src/analyze";
import { getAiConfig } from "../src/config";
import { ANALYSIS_PROMPT_VERSION } from "../src/prompts/analysis";
import { concernGuidanceFromKb, type KbEntry } from "../src/knowledge/guidance";
import { computeReport, type EvalItem, type ItemPrediction } from "./metrics";

loadEnv({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

const { values: args } = parseArgs({
  options: {
    dataset: { type: "string", default: path.join(import.meta.dirname, "dataset") },
    runs: { type: "string", default: "3" },
    limit: { type: "string" },
    "self-test": { type: "boolean", default: false },
    /** Knowledge-base snapshot (pnpm --filter @repo/db kb:export > file). Omit = static taxonomy. */
    kb: { type: "string" },
  },
});

const LabelsSchema = z.object({
  version: z.number(),
  items: z.array(
    z.object({
      id: z.string(),
      file: z.string(),
      landmarksFile: z.string().optional(),
      subjectId: z.string().optional(),
      fitzpatrick: z.enum(["I", "II", "III", "IV", "V", "VI"]).optional(),
      lighting: z.string().optional(),
      makeup: z.boolean().optional(),
      concerns: z.array(
        z.object({
          concernId: z.string(),
          zones: z.array(z.string()),
          severity: z.string().optional(),
        }),
      ),
    }),
  ),
});

const config = args["self-test"] ? { ...getAiConfig(), mock: true } : getAiConfig();
const runs = Math.max(1, Number(args.runs));
const kbSnapshot = args.kb
  ? (JSON.parse(readFileSync(args.kb, "utf8")) as { kbVersion: string; entries: KbEntry[] })
  : null;
const guidance = kbSnapshot ? concernGuidanceFromKb(kbSnapshot.entries) : undefined;
const kbVersion = kbSnapshot?.kbVersion ?? "static";

async function loadItems(): Promise<
  { item: EvalItem; image: Buffer; landmarks: Point[] | null }[]
> {
  if (args["self-test"]) {
    return Promise.all(
      ["III", "IV", "V"].map(async (fitz, i) => ({
        item: {
          id: `synthetic-${i}`,
          file: "(generated)",
          subjectId: "synthetic",
          fitzpatrick: fitz as EvalItem["fitzpatrick"],
          concerns: [{ concernId: "blackheads", zones: ["nose_tip"] }],
        } as EvalItem,
        image: await sharp({
          create: {
            width: 900,
            height: 1200,
            channels: 3,
            background: { r: 120 + i * 30, g: 100, b: 80 },
          },
        })
          .jpeg()
          .toBuffer(),
        landmarks: canonicalLandmarksFor(900, 1200),
      })),
    );
  }
  const labelsPath = path.join(args.dataset!, "labels.json");
  if (!existsSync(labelsPath)) {
    console.error(
      `No dataset at ${labelsPath}.\nAdd consented, labelled photos (see evals/README.md), or run with --self-test to check the harness.`,
    );
    process.exit(2);
  }
  const labels = LabelsSchema.parse(JSON.parse(readFileSync(labelsPath, "utf8")));
  const items = labels.items.slice(0, args.limit ? Number(args.limit) : undefined);
  return items.map((it) => ({
    item: it as EvalItem,
    image: readFileSync(path.join(args.dataset!, it.file)),
    landmarks: it.landmarksFile
      ? (JSON.parse(readFileSync(path.join(args.dataset!, it.landmarksFile), "utf8")) as Point[])
      : null,
  }));
}

const items = await loadItems();
console.log(
  `Eval: ${items.length} image(s) × ${runs} run(s) · model ${config.mock ? "MOCK" : `${config.provider}/${config.model}`} · effort ${config.analysisEffort} · ${ANALYSIS_PROMPT_VERSION} · KB ${kbVersion}`,
);
if (config.mock && !args["self-test"])
  console.warn("⚠ Mock mode (no real API key): metrics are meaningless.");

const preds: ItemPrediction[] = [];
let cost = 0;
let latency = 0;
let failures = 0;
for (const { item, image, landmarks } of items) {
  const out: ItemPrediction = { item, runs: [] };
  for (let r = 0; r < runs; r++) {
    try {
      const res = await analyzeSkin({
        image,
        landmarks,
        config,
        market: "IN",
        showSkinAge: false,
        guidance,
      });
      out.runs.push(res.analysis);
      cost += res.costUsd;
      latency += res.latencyMs;
    } catch (err) {
      failures++;
      console.error(
        `  ${item.id} run ${r + 1} failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
  process.stdout.write(
    `  ${item.id}: ${out.runs.map((a) => a.concerns.map((c) => c.concernId).join(",")).join(" | ")}\n`,
  );
  preds.push(out);
}

const report = computeReport(preds);
const pct = (x: number | null) => (x === null ? "  n/a" : `${(x * 100).toFixed(0).padStart(4)}%`);
console.log("\nconcern                                   P      R     F1   tp fp fn");
for (const [id, m] of Object.entries(report.perConcern)) {
  console.log(
    `${id.padEnd(38)} ${pct(m.precision)} ${pct(m.recall)} ${pct(m.f1)}  ${m.tp}  ${m.fp}  ${m.fn}`,
  );
}
console.log(
  `${"MICRO".padEnd(38)} ${pct(report.micro.precision)} ${pct(report.micro.recall)} ${pct(report.micro.f1)}`,
);
console.log(`\nzone accuracy (TP zone Jaccard): ${pct(report.zoneAccuracy)}`);
console.log(`run consistency (concern-set Jaccard): ${pct(report.runConsistency)}`);
console.log(`overall score std across runs: ${report.overallScoreStd?.toFixed(1) ?? "n/a"}`);
console.log(`same-subject consistency: ${pct(report.subjectConsistency)}`);
console.log(
  `by Fitzpatrick: ${Object.entries(report.byFitzpatrick)
    .map(([k, m]) => `${k} F1 ${pct(m.f1).trim()}`)
    .join(" · ")}`,
);
const calls = items.length * runs - failures;
console.log(
  `\n${failures} failure(s) · total cost $${cost.toFixed(4)} · mean latency ${calls ? (latency / calls / 1000).toFixed(1) : "n/a"}s`,
);

const outDir = path.join(import.meta.dirname, "results");
mkdirSync(outDir, { recursive: true });
const name = `${new Date().toISOString().replace(/[:.]/g, "-")}_${ANALYSIS_PROMPT_VERSION}_${kbVersion}_${config.mock ? "mock" : config.model}.json`;
writeFileSync(
  path.join(outDir, name),
  JSON.stringify(
    {
      promptVersion: ANALYSIS_PROMPT_VERSION,
      model: config.mock ? "mock" : config.model,
      effort: config.analysisEffort,
      runs,
      costUsd: cost,
      failures,
      report,
    },
    null,
    2,
  ),
);
console.log(`saved evals/results/${name}`);
