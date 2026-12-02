import type { ActionFunctionArgs } from "react-router";
import { recordOrder } from "../core.server";
import { attributionFromOrder, type OrderWebhookPayload } from "../lib/mapping";
import { authenticate } from "../shopify.server";

/** Attribution: orders containing line items added from a scan (`_skinscan_id` property). */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);
  const order = attributionFromOrder(payload as OrderWebhookPayload);
  if (order.lines.length)
    await recordOrder(shop, order).catch((err) => console.error(`[webhook ${shop}] order`, err));
  return new Response();
};
