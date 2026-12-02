import type { ActionFunctionArgs } from "react-router";
import { uninstallShop } from "../core.server";
import { authenticate, sessionStore } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);
  // Webhooks can be retried after the app is already gone: everything here is idempotent.
  const sessions = await sessionStore.findSessionsByShop(shop);
  if (sessions.length) await sessionStore.deleteSessions(sessions.map((s) => s.id));
  await uninstallShop(shop).catch((err) => console.error(`[uninstall ${shop}]`, err));
  return new Response();
};
