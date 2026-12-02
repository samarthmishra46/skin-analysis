"use server";

import {
  catalogFromCsv,
  MARKETS_SUPPORTED,
  PLAN_IDS,
  ProductEnrichmentSchema,
  type PlanId,
} from "@repo/core";
import {
  ApiKey,
  Brand,
  createApiKey,
  deleteBrandData,
  normalizeOrigin,
  Product,
  saveProductTags,
  upsertCatalog,
  User,
} from "@repo/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { destroySession, requireRole } from "@/lib/auth";
import { createRazorpaySubscription } from "@/lib/billing/razorpay";
import { enrichProducts } from "@/lib/catalog";
import { purgeScanImages } from "@/lib/scans";

export interface ActionResult {
  ok?: boolean;
  error?: string;
  message?: string;
  secret?: string;
}

const fail = (e: unknown): ActionResult => ({
  error: e instanceof Error ? e.message : "Something went wrong.",
});

// ------------------------------------------------------------------ widget

const WidgetSchema = z.object({
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a valid colour"),
  heading: z.string().trim().min(1).max(80),
  buttonText: z.string().trim().min(1).max(40),
  layout: z.enum(["inline", "modal"]),
  showSkinAge: z.boolean(),
  tiers: z.array(z.enum(["core", "supporting", "optional"])).min(1, "Show at least one tier"),
});

export async function saveWidgetConfig(input: z.input<typeof WidgetSchema>): Promise<ActionResult> {
  try {
    const { brand } = await requireRole("admin");
    const data = WidgetSchema.parse(input);
    brand.widgetConfig = { ...(brand.widgetConfig as object), ...data };
    brand.markModified("widgetConfig");
    await brand.save();
    revalidatePath("/dashboard/widget");
    return { ok: true, message: "Widget saved." };
  } catch (e) {
    return fail(e instanceof z.ZodError ? new Error(e.issues[0]!.message) : e);
  }
}

// ------------------------------------------------------------------ catalog

export async function importCatalogCsv(_: ActionResult, form: FormData): Promise<ActionResult> {
  try {
    const { brand } = await requireRole("admin");
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
    if (file.size > 5 * 1024 * 1024) return { error: "CSV is larger than 5 MB." };
    const { products, errors } = catalogFromCsv(await file.text());
    if (!products.length) return { error: errors[0]?.message ?? "No products found in the file." };
    const r = await upsertCatalog(brand._id, products);
    if (r.toEnrich.length) after(() => enrichProducts({ ids: r.toEnrich }, r.toEnrich.length));
    revalidatePath("/dashboard/catalog");
    return {
      ok: true,
      message: `Imported ${products.length} products (${r.created} new, ${r.updated} updated). ${r.toEnrich.length} being tagged.${errors.length ? ` ${errors.length} row(s) skipped.` : ""}`,
    };
  } catch (e) {
    return fail(e);
  }
}

export async function tagPendingProducts(): Promise<ActionResult> {
  try {
    const { brand } = await requireRole("admin");
    const r = await enrichProducts({ brandId: brand._id }, 200);
    revalidatePath("/dashboard/catalog");
    return { ok: true, message: `Tagged ${r.total} product(s).` };
  } catch (e) {
    return fail(e);
  }
}

export async function saveTagsAction(externalId: string, input: unknown): Promise<ActionResult> {
  try {
    const { brand } = await requireRole("admin");
    const tags = ProductEnrichmentSchema.parse(input);
    const product = await Product.findOne({ brandId: brand._id, externalId })
      .select("_id contentHash")
      .lean();
    if (!product) return { error: "Product not found." };
    await saveProductTags(product._id, tags, {
      contentHash: product.contentHash,
      source: "EDITED",
      enrichedBy: "brand",
    });
    revalidatePath("/dashboard/catalog");
    return { ok: true, message: "Tags saved." };
  } catch (e) {
    return fail(e instanceof z.ZodError ? new Error(e.issues[0]!.message) : e);
  }
}

// ------------------------------------------------------------------ API keys

export async function createKey(_: ActionResult, form: FormData): Promise<ActionResult> {
  try {
    const { brand } = await requireRole("admin");
    const type = form.get("type") === "SECRET" ? "SECRET" : "PUBLISHABLE";
    const label =
      String(form.get("label") ?? "")
        .trim()
        .slice(0, 60) || undefined;
    const origins = String(form.get("origins") ?? "")
      .split(/[\s,]+/)
      .map((o) => o.trim())
      .filter(Boolean)
      .map((o) => (o.startsWith("*.") || o.includes("://") ? o : `https://${o}`))
      .map((o) => (o.includes("*") ? o.toLowerCase() : normalizeOrigin(o)));
    if (type === "PUBLISHABLE" && origins.length === 0)
      return { error: "Add at least one website where the widget will run." };
    const { raw } = await createApiKey(brand._id, type, {
      allowedOrigins: type === "PUBLISHABLE" ? origins : [],
      label,
    });
    revalidatePath("/dashboard/keys");
    return type === "SECRET"
      ? { ok: true, secret: raw, message: "Copy this secret key now; it won't be shown again." }
      : { ok: true, message: "Publishable key created." };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeKey(keyId: string): Promise<ActionResult> {
  try {
    const { brand } = await requireRole("admin");
    await ApiKey.updateOne({ _id: keyId, brandId: brand._id }, { $set: { revokedAt: new Date() } });
    revalidatePath("/dashboard/keys");
    return { ok: true, message: "Key revoked." };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ billing

export async function startCheckout(plan: string): Promise<ActionResult> {
  let url: string;
  try {
    const { brand, user } = await requireRole("owner");
    if (brand.platform === "SHOPIFY")
      return { error: "Shopify stores manage billing in the Shopify admin." };
    if (!PLAN_IDS.includes(plan as PlanId) || plan === "free") return { error: "Unknown plan." };
    ({ checkoutUrl: url } = await createRazorpaySubscription(plan as PlanId, {
      brandId: String(brand._id),
      email: user.email,
    }));
  } catch (e) {
    return fail(e);
  }
  redirect(url);
}

// ------------------------------------------------------------------ settings

const SettingsSchema = z.object({
  name: z.string().trim().min(2).max(100),
  market: z.enum(MARKETS_SUPPORTED),
});

export async function saveSettings(_: ActionResult, form: FormData): Promise<ActionResult> {
  try {
    const { brand } = await requireRole("admin");
    const data = SettingsSchema.parse(Object.fromEntries(form));
    brand.name = data.name;
    brand.market = data.market;
    await brand.save();
    revalidatePath("/dashboard", "layout");
    return { ok: true, message: "Settings saved." };
  } catch (e) {
    return fail(e instanceof z.ZodError ? new Error(e.issues[0]!.message) : e);
  }
}

export async function deleteAccountData(_: ActionResult, form: FormData): Promise<ActionResult> {
  try {
    const { brand, user } = await requireRole("owner");
    if (String(form.get("confirm") ?? "").trim() !== brand.slug)
      return { error: `Type "${brand.slug}" to confirm.` };
    await purgeScanImages({ brandId: brand._id });
    await deleteBrandData(brand._id);
    await User.updateOne({ _id: user._id }, { $pull: { memberships: { brandId: brand._id } } });
    const remaining = await User.findById(user._id).select("memberships").lean();
    if (!remaining?.memberships.length) await User.deleteOne({ _id: user._id });
    await Brand.deleteOne({ _id: brand._id });
  } catch (e) {
    return fail(e);
  }
  await destroySession();
  redirect("/signup");
}
