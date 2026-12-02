import type { ActionFunctionArgs } from "react-router";
import { deleteProduct } from "../core.server";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);
  const id = (payload as { id?: number }).id;
  if (id)
    await deleteProduct(shop, `gid://shopify/Product/${id}`).catch((err) =>
      console.error(`[webhook ${shop}] delete`, err),
    );
  return new Response();
};
