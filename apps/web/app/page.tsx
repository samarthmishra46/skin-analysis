import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      <div className="space-y-4">
        <p className="text-sm font-medium tracking-wide text-[#7c3aed] uppercase">
          For skincare brands
        </p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          AI skin analysis that sells your own routine
        </h1>
        <p className="max-w-xl text-lg text-neutral-600 dark:text-neutral-400">
          Shoppers take a selfie, see their skin concerns mapped on their face, and get a ranked
          routine built only from your products. Shopify app, JavaScript embed or REST API.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/signup"
          className="rounded-full bg-[#7c3aed] px-5 py-3 font-semibold text-white"
        >
          Get started
        </Link>
        <Link href="/login" className="rounded-full border px-5 py-3 font-semibold">
          Sign in
        </Link>
      </div>
      <ul className="grid gap-3 text-sm text-neutral-600 sm:grid-cols-3 dark:text-neutral-400">
        <li>Concerns mapped to face zones with severity scores</li>
        <li>Routines from your catalog: core, supporting, optional</li>
        <li>Cosmetic, consent-first, photos deleted after analysis</li>
      </ul>
      <p className="text-xs text-neutral-500">
        Cosmetic analysis, not a medical diagnosis.{" "}
        <Link className="underline" href="/privacy">
          Privacy
        </Link>{" "}
        ·{" "}
        <Link className="underline" href="/terms">
          Terms
        </Link>
      </p>
    </main>
  );
}
