import { PLAN_IDS, planFor, type PlanId } from "@repo/core";
import { authenticateInternal, errorResponse, HttpError, json } from "@/lib/http";

/** Shopify Billing state → brand plan + quota. */
export async function POST(request: Request) {
  try {
    const { brand } = await authenticateInternal(request);
    const { plan } = ((await request.json().catch(() => ({}))) ?? {}) as { plan?: string };
    if (!plan || !PLAN_IDS.includes(plan as PlanId))
      throw new HttpError(400, "invalid_plan", "Unknown plan.");
    const p = planFor(plan);
    brand.plan = p.id;
    brand.scanQuota = p.scanQuota;
    brand.billing = {
      ...(brand.billing as object),
      provider: "shopify",
      status: p.id === "free" ? "none" : "active",
    };
    brand.markModified("billing");
    await brand.save();
    return json({ plan: p.id, scanQuota: p.scanQuota });
  } catch (err) {
    return errorResponse(err);
  }
}
