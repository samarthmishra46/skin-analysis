import type { ActionFunctionArgs } from "react-router";
import { finishBulkSync } from "../catalog-sync.server";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin, payload } = await authenticate.webhook(request);
  const { admin_graphql_api_id: id, status } = payload as {
    admin_graphql_api_id?: string;
    status?: string;
  };
  if (admin && id && status === "completed") {
    // Respond fast; Shopify retries slow webhooks. The sync continues in the background.
    void finishBulkSync(admin, shop, id).catch((err) =>
      console.error(`[sync ${shop}] bulk finish`, err),
    );
  }
  return new Response();
};
