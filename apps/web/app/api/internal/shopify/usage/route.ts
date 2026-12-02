import { planFor } from "@repo/core";
import { UsageRecord } from "@repo/db";
import { authenticateInternal, errorResponse, HttpError, json } from "@/lib/http";
import { currentPeriod } from "@/lib/scans";

/** Overage numbers for Shopify usage billing. */
export async function GET(request: Request) {
  try {
    const { brand } = await authenticateInternal(request);
    const period = currentPeriod();
    const usage = await UsageRecord.findOne({ brandId: brand._id, period }).lean();
    const scans = usage?.scans ?? 0;
    const billing = (brand.billing ?? {}) as { reportedOverage?: Record<string, number> };
    return json({
      period,
      plan: brand.plan,
      scans,
      quota: brand.scanQuota,
      overage: Math.max(0, scans - brand.scanQuota),
      reportedOverage: billing.reportedOverage?.[period] ?? 0,
      overageUsd: planFor(brand.plan).overageUsd,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Record how many overage scans have been billed for a period (monotonic). */
export async function POST(request: Request) {
  try {
    const { brand } = await authenticateInternal(request);
    const { period, reportedOverage } = (await request.json().catch(() => ({}))) as {
      period?: string;
      reportedOverage?: number;
    };
    if (!period || !/^\d{4}-\d{2}$/.test(period) || typeof reportedOverage !== "number")
      throw new HttpError(400, "invalid_request", "Invalid usage report.");
    const billing = (brand.billing ?? {}) as { reportedOverage?: Record<string, number> };
    const prev = billing.reportedOverage?.[period] ?? 0;
    brand.billing = {
      ...billing,
      reportedOverage: {
        ...(billing.reportedOverage ?? {}),
        [period]: Math.max(prev, reportedOverage),
      },
    };
    brand.markModified("billing");
    await brand.save();
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
