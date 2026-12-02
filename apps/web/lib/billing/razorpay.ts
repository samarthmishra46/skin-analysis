import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PlanId } from "@repo/core";

/**
 * Razorpay Subscriptions (API brands, INR). Create one Razorpay plan per paid plan in the
 * Razorpay dashboard and set RAZORPAY_PLAN_STARTER / _GROWTH / _SCALE to their ids.
 */
export function razorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET &&
    process.env.RAZORPAY_WEBHOOK_SECRET,
  );
}

export function razorpayPlanId(plan: PlanId): string | undefined {
  return process.env[`RAZORPAY_PLAN_${plan.toUpperCase()}`];
}

export async function createRazorpaySubscription(
  plan: PlanId,
  notes: { brandId: string; email: string },
) {
  const planId = razorpayPlanId(plan);
  if (!razorpayConfigured() || !planId) throw new Error("Online payments aren't configured yet.");
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
  ).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/subscriptions", {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
    body: JSON.stringify({
      plan_id: planId,
      total_count: 120,
      customer_notify: 1,
      notes: { brandId: notes.brandId, planId: plan },
    }),
  });
  const body = (await res.json()) as {
    id?: string;
    short_url?: string;
    error?: { description?: string };
  };
  if (!res.ok || !body.short_url)
    throw new Error(body.error?.description ?? `Razorpay error ${res.status}`);
  return { subscriptionId: body.id!, checkoutUrl: body.short_url };
}

export function verifyRazorpayWebhook(rawBody: string, signature: string | null): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
