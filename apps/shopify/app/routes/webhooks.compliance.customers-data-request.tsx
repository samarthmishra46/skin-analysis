import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

/**
 * customers/data_request (mandatory): scans are anonymous (no customer id, email or name), so we
 * hold no customer-identifiable data to return. Logged for the audit trail.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);
  console.info(
    `[gdpr ${shop}] customers/data_request ${(payload as { data_request?: { id?: number } }).data_request?.id ?? ""}: no customer data held`,
  );
  return new Response();
};
