import type { LoaderFunctionArgs } from "react-router";
import { startBulkSync } from "../catalog-sync.server";
import { listActiveShops } from "../core.server";
import { unauthenticated } from "../shopify.server";

/**
 * Nightly reconciliation (Authorization: Bearer CRON_SECRET): re-runs the bulk product sync for
 * every installed shop, catching missed webhooks.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("unauthorized", { status: 401 });
  const shops = await listActiveShops();
  const results: Record<string, string> = {};
  for (const shop of shops) {
    try {
      const { admin } = await unauthenticated.admin(shop);
      results[shop] = (await startBulkSync(admin)) ?? "no-op";
    } catch (err) {
      results[shop] = `error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return Response.json({ started: results });
};
