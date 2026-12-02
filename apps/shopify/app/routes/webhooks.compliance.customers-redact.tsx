import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

/** customers/redact (mandatory): no customer-linked data is stored (scans use a random anonId). */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await authenticate.webhook(request);
  console.info(`[gdpr ${shop}] customers/redact: no customer data held`);
  return new Response();
};
