import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { CONCERN_IDS, CONCERNS, PRODUCT_STEPS, ProductEnrichmentSchema } from "@repo/core";
import { getProduct, saveTags } from "../core.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const { product } = await getProduct(session.shop, decodeURIComponent(params.id!));
  return { product };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const { product } = await getProduct(session.shop, decodeURIComponent(params.id!));
  const tags = ProductEnrichmentSchema.safeParse({
    step: form.get("step"),
    actives:
      product.aiTags?.actives.map((a) => ({
        ingredient: a.ingredient ?? null,
        name: a.name ?? a.ingredient ?? "",
        percent: a.percent ?? null,
      })) ?? [],
    targetsConcerns: form.getAll("targetsConcerns"),
    suitableSkinTypes: form.getAll("skinTypes"),
    timeOfDay: form.get("timeOfDay"),
    strength: form.get("strength"),
    contraindications: String(form.get("contraindications") ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
  });
  if (!tags.success)
    return { error: tags.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  await saveTags(session.shop, product.externalId, tags.data);
  return redirect("/app/products");
};

export default function EditTags() {
  const { product } = useLoaderData<typeof loader>();
  const data = useActionData<typeof action>();
  const saving = useNavigation().state === "submitting";
  const t = product.aiTags;
  return (
    <s-page heading={product.title} back-action="/app/products">
      {data?.error && <s-banner tone="critical">{data.error}</s-banner>}
      <Form method="post">
        <s-section heading="Routine">
          <s-select label="Step" name="step" value={t?.step ?? "other"}>
            {PRODUCT_STEPS.map((s) => (
              <s-option key={s} value={s}>
                {s.replaceAll("_", " ")}
              </s-option>
            ))}
          </s-select>
          <s-select label="When to use" name="timeOfDay" value={t?.timeOfDay ?? "both"}>
            <s-option value="AM">Morning</s-option>
            <s-option value="PM">Night</s-option>
            <s-option value="both">Morning and night</s-option>
          </s-select>
          <s-select label="Strength" name="strength" value={t?.strength ?? "gentle"}>
            <s-option value="gentle">Gentle</s-option>
            <s-option value="medium">Medium</s-option>
            <s-option value="strong">Strong</s-option>
          </s-select>
        </s-section>
        <s-section heading="Suitable skin types">
          {(["oily", "dry", "combination", "normal"] as const).map((s) => (
            <s-checkbox
              key={s}
              name="skinTypes"
              value={s}
              label={s}
              {...(t?.skinTypes.includes(s) ? { checked: true } : {})}
            />
          ))}
        </s-section>
        <s-section heading="Helps with">
          <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="small-200">
            {CONCERN_IDS.filter((id) => !CONCERNS[id].alwaysRedFlag).map((id) => (
              <s-checkbox
                key={id}
                name="targetsConcerns"
                value={id}
                label={CONCERNS[id].name}
                {...(t?.targetsConcerns.includes(id) ? { checked: true } : {})}
              />
            ))}
          </s-grid>
        </s-section>
        <s-section heading="Cautions">
          <s-text-area
            label="One per line"
            name="contraindications"
            value={(t?.contraindications ?? []).join("\n")}
            rows={4}
          />
        </s-section>
        <s-button type="submit" variant="primary" {...(saving ? { loading: true } : {})}>
          Save tags
        </s-button>
      </Form>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
