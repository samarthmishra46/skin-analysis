import { ApiKey, Brand, connectDb } from "@repo/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Script from "next/script";
import { devPagesEnabled } from "@/lib/dev";

export const dynamic = "force-dynamic";

interface WidgetConfig {
  accentColor?: string;
  heading?: string;
  buttonText?: string;
  showSkinAge?: boolean;
  tiers?: string[];
}

async function loadBrand(slug: string) {
  await connectDb();
  const brand = await Brand.findOne({ slug: slug.toLowerCase() }).lean();
  if (!brand) return null;
  const key = await ApiKey.findOne({
    brandId: brand._id,
    type: "PUBLISHABLE",
    revokedAt: { $exists: false },
  }).lean();
  if (!key?.token) return null;
  return { brand, publishableKey: key.token, config: (brand.widgetConfig ?? {}) as WidgetConfig };
}

export async function generateMetadata({ params }: PageProps<"/s/[brandSlug]">): Promise<Metadata> {
  const data = await loadBrand((await params).brandSlug);
  return {
    title: data ? `Skin analysis · ${data.brand.name}` : "Skin analysis",
    robots: { index: false },
  };
}

/**
 * Hosted scan page for brands without dev resources (QR codes in stores, Instagram links).
 * The key's own origin check is bypassed for this app's origin (see lib/http.ts).
 */
export default async function HostedScanPage({
  params,
  searchParams,
}: PageProps<"/s/[brandSlug]">) {
  const data = await loadBrand((await params).brandSlug);
  if (!data) notFound();
  const { brand, publishableKey, config } = data;
  const devFake = devPagesEnabled() && (await searchParams).devFakeFace === "1";
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-8">
      <header className="text-center">
        <p className="text-sm font-medium tracking-wide text-neutral-500 uppercase">{brand.name}</p>
        <h1 className="mt-1 text-2xl font-semibold">
          {config.heading ?? "Find your skincare routine"}
        </h1>
      </header>
      <skin-scan
        publishable-key={publishableKey}
        layout="inline"
        {...(config.heading ? { heading: config.heading } : {})}
        button-text={config.buttonText ?? "Analyse my skin"}
        accent-color={config.accentColor ?? "#7c3aed"}
        show-skin-age={config.showSkinAge === false ? "false" : "true"}
        tiers={(config.tiers ?? ["core", "supporting", "optional"]).join(",")}
        {...(devFake ? { "dev-fake-face": "" } : {})}
        {...(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
          ? { "turnstile-sitekey": process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY }
          : {})}
      />
      <footer className="mt-auto text-center text-xs text-neutral-500">
        Cosmetic analysis, not a medical diagnosis. Photos are deleted after analysis unless you opt
        in.
      </footer>
      <Script src="/widget/widget.js" strategy="afterInteractive" />
    </main>
  );
}
