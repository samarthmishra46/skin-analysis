/**
 * Scan job orchestration (plan §4.4): create → background analysis → progress in MongoDB → result.
 * MongoDB is the source of truth for progress, so SSE works across server instances.
 */

import { analyzeSkin, AnalysisError, ImageRejectedError, MOCK_MODEL, prepareImage } from "@repo/ai";
import {
  planFor,
  scanCeiling,
  SCAN_PROGRESS_COPY,
  type Point,
  type ScanProgressStage,
  type ScanStatus,
} from "@repo/core";
import { Scan, UsageRecord, type BrandDoc, type ScanDoc } from "@repo/db";
import type { HydratedDocument, Types } from "mongoose";
import { HttpError } from "./http";
import { loadKb } from "./knowledge";
import { deleteRetainedImage, retainImage } from "./storage";

export const CACHE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Public scan shape. Never includes model name, prompt version, cost or landmarks. */
export interface PublicScan {
  id: string;
  status: ScanStatus;
  progress: ScanProgressStage;
  progressMessage: string;
  result: unknown;
  error: string | null;
  demo: boolean;
  createdAt: string;
}

export function toPublicScan(
  scan: Pick<ScanDoc, "status" | "progress" | "result" | "error" | "model"> & {
    _id: Types.ObjectId;
    createdAt?: Date;
  },
): PublicScan {
  return {
    id: String(scan._id),
    status: scan.status as ScanStatus,
    progress: scan.progress as ScanProgressStage,
    progressMessage: SCAN_PROGRESS_COPY[scan.progress as ScanProgressStage] ?? "",
    result: scan.result ?? null,
    error: scan.error ?? null,
    demo: scan.model === MOCK_MODEL,
    createdAt: (scan.createdAt ?? new Date()).toISOString(),
  };
}

export function currentPeriod(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

/**
 * Atomically count one scan against the brand's monthly quota. The conditional upsert fails with
 * a duplicate-key error when this period's record already reached the quota.
 */
export async function consumeQuota(brand: HydratedDocument<BrandDoc>): Promise<void> {
  const period = currentPeriod();
  // Paid plans continue into metered overage up to a cap; free stops at the quota.
  const ceiling = scanCeiling(planFor(brand.plan), brand.scanQuota);
  try {
    await UsageRecord.findOneAndUpdate(
      { brandId: brand._id, period, scans: { $lt: ceiling } },
      { $inc: { scans: 1 } },
      { upsert: true },
    );
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new HttpError(402, "quota_exceeded", "This store has reached its monthly scan limit.");
    }
    throw err;
  }
}

/** Give a quota unit back (scan rejected before any model call). */
export async function refundQuota(brandId: Types.ObjectId): Promise<void> {
  await UsageRecord.updateOne(
    { brandId, period: currentPeriod(), scans: { $gt: 0 } },
    { $inc: { scans: -1 } },
  );
}

interface RunScanInput {
  scanId: Types.ObjectId;
  brand: HydratedDocument<BrandDoc>;
  image: Buffer;
  landmarks: Point[] | null;
  /** Shopper opted in to keeping the photo (stored only if object storage is configured). */
  retain?: boolean;
}

/** Runs in the background (next/server `after`). Never throws. */
export async function runScan({
  scanId,
  brand,
  image,
  landmarks,
  retain,
}: RunScanInput): Promise<void> {
  const widget = (brand.widgetConfig ?? {}) as { showSkinAge?: boolean };
  try {
    const kb = await loadKb();
    const out = await analyzeSkin({
      guidance: kb.guidance,
      image,
      landmarks,
      market: brand.market,
      showSkinAge: widget.showSkinAge ?? false,
      onProgress: async (stage) => {
        if (stage === "done") return; // set together with the result below
        await Scan.updateOne({ _id: scanId, status: "PROCESSING" }, { $set: { progress: stage } });
      },
    });
    const usable = out.analysis.imageQuality.usable;
    await Scan.updateOne(
      { _id: scanId },
      {
        $set: {
          status: usable ? "COMPLETED" : "REJECTED",
          progress: "done",
          result: out.analysis,
          error: usable
            ? undefined
            : out.analysis.imageQuality.issues.join(" ") || "The photo couldn't be analysed.",
          model: out.model,
          promptVersion: out.promptVersion,
          kbVersion: kb.version,
          latencyMs: out.latencyMs,
          inputTokens:
            out.usage.inputTokens + out.usage.cacheCreationTokens + out.usage.cacheReadTokens,
          outputTokens: out.usage.outputTokens,
          cacheReadTokens: out.usage.cacheReadTokens,
          costUsd: out.costUsd,
          completedAt: new Date(),
        },
      },
    );
    if (out.warnings.length) console.info(`[scan ${scanId}] warnings: ${out.warnings.join("; ")}`);
    if (retain && usable) {
      try {
        const { jpeg } = await prepareImage(image); // re-encoded: EXIF/GPS stripped
        const stored = await retainImage(String(brand._id), String(scanId), jpeg);
        if (stored)
          await Scan.updateOne(
            { _id: scanId },
            { $set: { imageKey: stored.key, imageExpiresAt: stored.expiresAt } },
          );
      } catch (err) {
        console.error(
          `[scan ${scanId}] image retention failed: ${err instanceof Error ? err.message : err}`,
        );
      }
    }
  } catch (err) {
    const message =
      err instanceof ImageRejectedError
        ? err.message
        : err instanceof AnalysisError && err.code === "refused"
          ? "We couldn't analyse this photo. Please try a different one."
          : err instanceof AnalysisError && err.code === "timeout"
            ? "The analysis is taking longer than usual. Please try again."
            : "The analysis failed. Please try again.";
    const status: ScanStatus = err instanceof ImageRejectedError ? "REJECTED" : "FAILED";
    console.error(
      `[scan ${scanId}] ${status}: ${err instanceof Error ? err.message : String(err)}`,
    );
    await Scan.updateOne(
      { _id: scanId },
      { $set: { status, error: message, completedAt: new Date() } },
    ).catch(() => {});
    if (err instanceof ImageRejectedError) await refundQuota(brand._id).catch(() => {});
  }
}

/** Delete stored images for scans (scan deletion, brand deletion, shop/redact). Never throws. */
export async function purgeScanImages(filter: Record<string, unknown>): Promise<number> {
  const scans = await Scan.find({ ...filter, imageKey: { $exists: true } })
    .select("imageKey")
    .lean();
  let n = 0;
  for (const s of scans) {
    try {
      await deleteRetainedImage(s.imageKey!);
      n++;
    } catch (err) {
      console.error(
        `[storage] delete ${s.imageKey} failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
  return n;
}
