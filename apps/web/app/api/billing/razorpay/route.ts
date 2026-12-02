import { planFor, type PlanId } from "@repo/core";
import { Brand, connectDb, isValidObjectId } from "@repo/db";
import { verifyRazorpayWebhook } from "@/lib/billing/razorpay";

const ACTIVE = new Set(["subscription.activated", "subscription.charged", "subscription.resumed"]);
const ENDED = new Set([
  "subscription.cancelled",
  "subscription.halted",
  "subscription.completed",
  "subscription.paused",
]);

/** Razorpay webhook: keeps Brand.plan / scanQuota in sync with the subscription. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyRazorpayWebhook(raw, request.headers.get("x-razorpay-signature"))) {
    return Response.json({ error: "invalid signature" }, { status: 401 });
  }
  const event = JSON.parse(raw) as {
    event: string;
    payload?: {
      subscription?: {
        entity?: { id: string; status: string; notes?: { brandId?: string; planId?: string } };
      };
    };
  };
  const sub = event.payload?.subscription?.entity;
  const brandId = sub?.notes?.brandId;
  if (!sub || !brandId || !isValidObjectId(brandId)) return Response.json({ ignored: true });
  await connectDb();
  if (ACTIVE.has(event.event)) {
    const plan = planFor(sub.notes?.planId as PlanId);
    await Brand.updateOne(
      { _id: brandId },
      {
        $set: {
          plan: plan.id,
          scanQuota: plan.scanQuota,
          billing: { provider: "razorpay", subscriptionId: sub.id, status: sub.status },
        },
      },
    );
  } else if (ENDED.has(event.event)) {
    const free = planFor("free");
    await Brand.updateOne(
      { _id: brandId, "billing.subscriptionId": sub.id },
      { $set: { plan: free.id, scanQuota: free.scanQuota, "billing.status": sub.status } },
    );
  }
  return Response.json({ ok: true });
}
