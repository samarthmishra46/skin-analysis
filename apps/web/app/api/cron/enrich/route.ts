import { connectDb } from "@repo/db";
import { enrichProducts } from "@/lib/catalog";

export const maxDuration = 300;

/**
 * Safety net for enrichment (crash mid-batch, model outage): tags any product whose tags are
 * missing or stale. Normal tagging runs right after each catalog sync (`after()`), so this only
 * catches leftovers. Daily on Vercel Hobby (crons max once/day); every 10–15 min is better on Pro
 * or an external scheduler. Authorization: Bearer CRON_SECRET.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  await connectDb();
  return Response.json(await enrichProducts({}, 300));
}
