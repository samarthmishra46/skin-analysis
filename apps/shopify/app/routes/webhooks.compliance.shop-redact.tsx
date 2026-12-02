import type { ActionFunctionArgs } from "react-router";
import { redactShop } from "../core.server";
import { authenticate } from "../shopify.server";

/** shop/redact (mandatory, 48 h after uninstall): delete all data for the shop. */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await authenticate.webhook(request);
  await redactShop(shop);
  return new Response();
};
