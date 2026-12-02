import type { LoaderFunctionArgs } from "react-router";
import { listActiveShops, markUsageReported, shopUsage } from "../core.server";
import { unauthenticated } from "../shopify.server";

/**
 * Report metered overage to Shopify (Authorization: Bearer CRON_SECRET), e.g. hourly. Each run bills
 * only the scans not yet reported; the idempotency key makes retries safe.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("unauthorized", { status: 401 });
  const results: Record<string, string> = {};
  for (const shop of await listActiveShops()) {
    try {
      const u = await shopUsage(shop);
      const delta = u.overage - u.reportedOverage;
      if (delta <= 0 || u.overageUsd <= 0) {
        results[shop] = "nothing to report";
        continue;
      }
      const { admin } = await unauthenticated.admin(shop);
      const q = await admin.graphql(`#graphql
        query { currentAppInstallation { activeSubscriptions { lineItems { id plan { pricingDetails { __typename } } } } } }`);
      const data = (await q.json()) as {
        data?: {
          currentAppInstallation: {
            activeSubscriptions: {
              lineItems: { id: string; plan: { pricingDetails: { __typename: string } } }[];
            }[];
          };
        };
      };
      const usageLine = data.data?.currentAppInstallation.activeSubscriptions
        .flatMap((s) => s.lineItems)
        .find((l) => l.plan.pricingDetails.__typename === "AppUsagePricing");
      if (!usageLine) {
        results[shop] = "no usage line item";
        continue;
      }
      const amount = Math.round(delta * u.overageUsd * 100) / 100;
      const m = await admin.graphql(
        `#graphql
        mutation Usage($id: ID!, $amount: Decimal!, $desc: String!, $key: String!) {
          appUsageRecordCreate(subscriptionLineItemId: $id, price: { amount: $amount, currencyCode: USD }, description: $desc, idempotencyKey: $key) {
            appUsageRecord { id }
            userErrors { message }
          }
        }`,
        {
          variables: {
            id: usageLine.id,
            amount,
            desc: `${delta} extra scans (${u.period})`,
            key: `${shop}:${u.period}:${u.overage}`,
          },
        },
      );
      const r = (await m.json()) as {
        data?: { appUsageRecordCreate: { userErrors: { message: string }[] } };
      };
      const errs = r.data?.appUsageRecordCreate.userErrors ?? [];
      if (errs.length) throw new Error(errs.map((e) => e.message).join("; "));
      await markUsageReported(shop, u.period, u.overage);
      results[shop] = `billed ${delta} scans ($${amount})`;
    } catch (err) {
      results[shop] = `error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return Response.json(results);
};
