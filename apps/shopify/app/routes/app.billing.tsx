import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { planFor } from "@repo/core";
import { setShopPlan, shopStatus } from "../core.server";
import {
  authenticate,
  BILLING_PLANS,
  billingIsTest,
  type BillingPlanName,
} from "../shopify.server";

const NAME_TO_PLAN: Record<BillingPlanName, string> = {
  Starter: "starter",
  Growth: "growth",
  Scale: "scale",
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const { appSubscriptions } = await billing.check({ isTest: billingIsTest() });
  const active = appSubscriptions.find((s) => s.status === "ACTIVE");
  // Keep the core's plan/quota in sync with what Shopify says (also covers the return from approval).
  const plan = active ? (NAME_TO_PLAN[active.name as BillingPlanName] ?? "free") : "free";
  const status = await shopStatus(session.shop);
  if (status.brand.plan !== plan) await setShopPlan(session.shop, plan);
  return {
    active: active ? { id: active.id, name: active.name, test: active.test } : null,
    plan,
    status: { ...status, brand: { ...status.brand, plan, scanQuota: planFor(plan).scanQuota } },
    plans: Object.entries(BILLING_PLANS).map(([name, p]) => ({
      name,
      priceUsd: p.priceUsd,
      quota: p.scanQuota,
      overageUsd: p.overageUsd,
      features: p.features,
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const form = await request.formData();
  if (form.get("intent") === "cancel") {
    const id = String(form.get("subscriptionId"));
    await billing.cancel({ subscriptionId: id, isTest: billingIsTest(), prorate: true });
    await setShopPlan(session.shop, "free");
    return null;
  }
  const plan = String(form.get("plan")) as BillingPlanName;
  if (!(plan in BILLING_PLANS)) return null;
  // Throws a redirect to Shopify's approval page; Shopify sends the merchant back to this page.
  return billing.request({
    plan,
    isTest: billingIsTest(),
    returnUrl: `${process.env.SHOPIFY_APP_URL}/app/billing`,
  });
};

export default function Billing() {
  const { active, status, plans } = useLoaderData<typeof loader>();
  const busy = useNavigation().state !== "idle";
  return (
    <s-page heading="Plan & billing" back-action="/app">
      <s-section>
        <s-paragraph>
          Current plan: <strong>{active ? active.name : "Free"}</strong>
          {active?.test ? " (test charge)" : ""} · {status.scansThisMonth} /{" "}
          {status.brand.scanQuota} scans this month
        </s-paragraph>
      </s-section>
      <s-grid gridTemplateColumns="repeat(auto-fit, minmax(220px, 1fr))" gap="base">
        {plans.map((p) => (
          <s-section key={p.name} heading={p.name}>
            <s-paragraph>
              <strong>${p.priceUsd}/month</strong> · {p.quota.toLocaleString()} scans, then $
              {p.overageUsd}/scan
            </s-paragraph>
            <s-unordered-list>
              {p.features.map((f) => (
                <s-list-item key={f}>{f}</s-list-item>
              ))}
            </s-unordered-list>
            {active?.name === p.name ? (
              <Form method="post">
                <input type="hidden" name="intent" value="cancel" />
                <input type="hidden" name="subscriptionId" value={active.id} />
                <s-button type="submit" variant="secondary" {...(busy ? { loading: true } : {})}>
                  Cancel plan
                </s-button>
              </Form>
            ) : (
              <Form method="post">
                <input type="hidden" name="plan" value={p.name} />
                <s-button type="submit" variant="primary" {...(busy ? { loading: true } : {})}>
                  {active ? "Switch to this plan" : "Choose plan"}
                </s-button>
              </Form>
            )}
          </s-section>
        ))}
      </s-grid>
      <s-paragraph>
        The free plan includes 100 scans per month. Prices are placeholders until pricing is
        finalised.
      </s-paragraph>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
