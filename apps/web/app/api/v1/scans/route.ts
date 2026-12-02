import { createHash } from "node:crypto";
import { checkFaceGeometry } from "@repo/ai";
import { ScanCreateMetaSchema } from "@repo/core";
import { Consent, hitRateLimit, isValidObjectId, Scan } from "@repo/db";
import { after } from "next/server";
import {
  authenticate,
  clientIp,
  corsHeaders,
  errorResponse,
  hashIp,
  HttpError,
  json,
  preflight,
} from "@/lib/http";
import { CACHE_WINDOW_MS, consumeQuota, runScan, toPublicScan } from "@/lib/scans";

export const OPTIONS = preflight;
export const maxDuration = 120; // background analysis runs inside this request's lifetime

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Create a scan. multipart/form-data with `image` (JPEG/PNG/WebP, ≤ 6 MB) and `meta`
 * (JSON: consentId, anonId, landmarks[478], imageWidth, imageHeight).
 * Responds 202 immediately; follow progress at /api/v1/scans/:id/events.
 */
export async function POST(request: Request) {
  let cors: Record<string, string> = {};
  try {
    const auth = await authenticate(request);
    cors = corsHeaders(request, auth);
    const brand = auth.brand;

    const form = await request.formData().catch(() => {
      throw new HttpError(400, "invalid_request", "Expected multipart/form-data.");
    });
    const file = form.get("image");
    if (!(file instanceof File)) throw new HttpError(400, "invalid_request", "Missing image.");
    if (!ACCEPTED_TYPES.has(file.type))
      throw new HttpError(415, "unsupported_image", "Please upload a JPEG, PNG or WebP photo.");
    if (file.size > MAX_IMAGE_BYTES)
      throw new HttpError(413, "image_too_large", "The photo is too large (max 6 MB).");

    let metaJson: unknown;
    try {
      metaJson = JSON.parse(String(form.get("meta") ?? ""));
    } catch {
      throw new HttpError(400, "invalid_request", "Invalid meta.");
    }
    const meta = ScanCreateMetaSchema.safeParse(metaJson);
    if (!meta.success) throw new HttpError(400, "invalid_request", "Invalid scan metadata.");
    const { consentId, anonId, landmarks } = meta.data;

    if (!isValidObjectId(consentId))
      throw new HttpError(400, "invalid_consent", "Consent is required before scanning.");
    const consent = await Consent.findOne({ _id: consentId, brandId: brand._id, anonId }).lean();
    if (!consent?.ageConfirmed)
      throw new HttpError(400, "invalid_consent", "Consent is required before scanning.");

    // Lightweight server re-check of the client's face gate (no model call).
    const faceIssues = checkFaceGeometry(landmarks);
    if (faceIssues.length) throw new HttpError(422, "face_check_failed", faceIssues.join(" "));

    // Rate limits: per IP and per anonymous shopper.
    const perHour = Number(process.env.SCAN_RATE_LIMIT_PER_HOUR ?? 5);
    const ipHash = hashIp(clientIp(request));
    for (const key of [`scan:ip:${ipHash}`, `scan:anon:${brand._id}:${anonId}`]) {
      const rl = await hitRateLimit(key, perHour, 3600);
      if (!rl.allowed) {
        const retry = Math.ceil((rl.resetAt.getTime() - Date.now()) / 1000);
        throw new HttpError(
          429,
          "rate_limited",
          "You've reached the scan limit. Please try again later.",
          {
            "retry-after": String(retry),
          },
        );
      }
    }

    const image = Buffer.from(await file.arrayBuffer());
    const imageHash = createHash("sha256").update(image).digest("hex");

    // Same image within 24 h → reuse the completed result (no model call, no quota).
    const cached = await Scan.findOne({
      brandId: brand._id,
      imageHash,
      status: "COMPLETED",
      createdAt: { $gte: new Date(Date.now() - CACHE_WINDOW_MS) },
    })
      .sort({ createdAt: -1 })
      .lean();
    if (cached) {
      const copy = await Scan.create({
        brandId: brand._id,
        consentId: consent._id,
        anonId,
        imageHash,
        status: "COMPLETED",
        progress: "done",
        result: cached.result,
        ...(consent.retainImage ? { landmarks } : {}),
        model: cached.model,
        promptVersion: cached.promptVersion,
        kbVersion: cached.kbVersion,
        latencyMs: 0,
        costUsd: 0,
        completedAt: new Date(),
      });
      return json({ scan: toPublicScan(copy), cached: true }, { status: 200 }, cors);
    }

    await consumeQuota(brand);

    // Face geometry is kept only if the shopper opted in to retention (purpose limitation).
    const scan = await Scan.create({
      brandId: brand._id,
      consentId: consent._id,
      anonId,
      imageHash,
      ...(consent.retainImage ? { landmarks } : {}),
    });
    // The image lives only in this closure; it is never written to the database or logs.
    after(() =>
      runScan({ scanId: scan._id, brand, image, landmarks, retain: consent.retainImage === true }),
    );

    return json({ scan: toPublicScan(scan), cached: false }, { status: 202 }, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}
