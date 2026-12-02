import type { ActionFunctionArgs } from "react-router";
import { syncProductById } from "../catalog-sync.server";
import { authenticate } from "../shopify.server";

/** products/create + products/update: re-read the product via GraphQL (consistent with bulk sync). */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin, payload } = await authenticate.webhook(request);
  const gid = (payload as { admin_graphql_api_id?: string }).admin_graphql_api_id;
  if (admin && gid)
    await syncProductById(admin, shop, gid).catch((err) =>
      console.error(`[webhook ${shop}] product sync`, err),
    );
  return new Response();
};
