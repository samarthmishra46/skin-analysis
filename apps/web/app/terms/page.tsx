import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of use · AI Skin Analysis" };

/** DRAFT shopper-facing terms. Must be reviewed by a lawyer before launch. */
export default function TermsPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-5 py-12 text-[15px] leading-relaxed text-neutral-700">
      <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
        Draft for legal review.
      </p>
      <h1 className="text-3xl font-semibold tracking-tight text-neutral-900">Terms of use</h1>
      <p>
        <strong>Cosmetic information only.</strong> The AI skin analysis describes visible, cosmetic
        characteristics of your skin in a photo and suggests products sold by the brand. It is not a
        medical device and does not diagnose, treat or prevent any disease. It can be wrong,
        especially in poor lighting, with makeup or with filters.
      </p>
      <p>
        <strong>See a professional when needed.</strong> If the analysis suggests consulting a
        dermatologist, or you have a mole that changes, an open sore, signs of infection, painful or
        severe breakouts, or any other concern about your skin, please see a qualified doctor.
      </p>
      <p>
        <strong>Products.</strong> Suggestions come from the brand&apos;s own catalog. Patch test
        new products, introduce active ingredients gradually, follow the product instructions and
        stop using a product that irritates your skin. Check with a doctor before using retinoids or
        other actives if you are pregnant or breastfeeding.
      </p>
      <p>
        <strong>Eligibility.</strong> You must be 18 or older and use a photo of yourself.
      </p>
      <p>
        <strong>Privacy.</strong> How we handle your photo and results is described in the privacy
        notice.
      </p>
    </main>
  );
}
