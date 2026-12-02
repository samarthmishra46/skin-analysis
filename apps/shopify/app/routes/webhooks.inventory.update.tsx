import type { ActionFunctionArgs } from "react-router";
import { syncProductById } from "../catalog-sync.server";
import { authenticate } from "../shopify.server";

/** inventory_levels/update → find the product behind the inventory item and refresh its stock. */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin, payload } = await authenticate.webhook(request);
  const itemId = (payload as { inventory_item_id?: number }).inventory_item_id;
  if (!admin || !itemId) return new Response();
  try {
    const res = await admin.graphql(
      `#graphql
      query ItemProduct($id: ID!) { inventoryItem(id: $id) { variant { product { id } } } }`,
      { variables: { id: `gid://shopify/InventoryItem/${itemId}` } },
    );
    const body = (await res.json()) as {
      data?: { inventoryItem?: { variant?: { product?: { id: string } } } };
    };
    const productId = body.data?.inventoryItem?.variant?.product?.id;
    if (productId) await syncProductById(admin, shop, productId);
  } catch (err) {
    console.error(`[webhook ${shop}] inventory`, err);
  }
  return new Response();
};
