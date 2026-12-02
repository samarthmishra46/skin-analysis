import { ApiKey } from "@repo/db";
import { requireUser } from "@/lib/auth";
import { WidgetEditor, type WidgetConfig } from "./widget-editor";

export const dynamic = "force-dynamic";

export default async function WidgetPage() {
  const { brand } = await requireUser();
  const key = await ApiKey.findOne({
    brandId: brand._id,
    type: "PUBLISHABLE",
    revokedAt: { $exists: false },
  }).lean();
  const cfg = (brand.widgetConfig ?? {}) as Partial<WidgetConfig>;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Widget</h1>
        <p className="text-sm text-muted-foreground">
          Customise how the scanner looks. Changes apply to your embed, hosted page and Shopify
          block defaults.
        </p>
      </div>
      <WidgetEditor
        initial={{
          accentColor: cfg.accentColor ?? "#7c3aed",
          heading: cfg.heading ?? "AI skin analysis",
          buttonText: cfg.buttonText ?? "Analyse my skin",
          layout: cfg.layout ?? "inline",
          showSkinAge: cfg.showSkinAge ?? false,
          tiers: cfg.tiers ?? ["core", "supporting", "optional"],
        }}
        publishableKey={key?.token ?? null}
        embed={{
          snippet: `<script src="${appUrl}/widget/widget.js" data-key="${key?.token ?? "pk_live_…"}" async></script>\n<skin-scan></skin-scan>`,
          hostedUrl: `${appUrl}/s/${brand.slug}`,
          shopify: brand.platform === "SHOPIFY",
        }}
      />
    </div>
  );
}
