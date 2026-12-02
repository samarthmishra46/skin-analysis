import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy notice · AI Skin Analysis" };

const UPDATED = "1 December 2026";

/**
 * DRAFT privacy notice aligned with India's Digital Personal Data Protection Act, 2023.
 * Must be reviewed by a lawyer before launch; bracketed items need real details.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-[15px] leading-relaxed">
      <p className="mb-6 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
        Draft for legal review. Items in [brackets] must be completed before launch.
      </p>
      <h1 className="text-3xl font-semibold tracking-tight">Privacy notice</h1>
      <p className="mt-1 text-sm text-neutral-500">Last updated {UPDATED}</p>

      <Section title="What this service does">
        Our AI skin analysis looks at a selfie to describe visible, cosmetic skin characteristics
        (such as pores, pigmentation, lines and hydration) and suggests skincare products from the
        store you are visiting. It is a cosmetic analysis, <strong>not a medical diagnosis</strong>.
      </Section>

      <Section title="Who is responsible">
        The skincare brand whose website or store you are using decides to offer the scan and is the
        data fiduciary for your use of it. We provide the service on the brand&apos;s behalf as its
        data processor. [Operator legal name, address.]
      </Section>

      <Section title="What we collect and why">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Your photo</strong>: used only to run the analysis. It is processed in memory
            and deleted right after, unless you choose to keep it.
          </li>
          <li>
            <strong>Analysis results</strong>: the skin profile, scores and concerns, so we can show
            your results and product suggestions.
          </li>
          <li>
            <strong>A random identifier</strong> stored in your browser, so only you can see your
            scans. We do not ask for your name, email or phone number.
          </li>
          <li>
            <strong>Consent record</strong>: that you confirmed you are 18+, the notice version and
            your choices, with a one-way hash of your IP address for abuse prevention.
          </li>
          <li>
            <strong>Shopping events</strong>: whether products from your routine were added to cart
            or bought, so the brand can measure the service.
          </li>
        </ul>
      </Section>

      <Section title="If you choose to keep your photo">
        If you tick &quot;keep my photo&quot;, we store the photo (with location and camera metadata
        removed) and the face-mesh points used to place markers for [30] days so you can compare
        results, then delete them automatically.
      </Section>

      <Section title="AI processing">
        The analysis is performed by an AI model operated by a third-party service provider acting
        as our sub-processor under a contract that restricts use of the data to providing the
        service. [List sub-processors and locations, and confirm the provider&apos;s data-retention
        terms.] Your photo is not used to train AI models.
      </Section>

      <Section title="How long we keep data">
        Photos: deleted immediately after analysis (or after [30] days if you opted in). Results,
        consent records and shopping events: [12] months, then deleted or anonymised. Rate-limit
        records: up to one hour.
      </Section>

      <Section title="Your rights">
        You can withdraw consent and delete a scan at any time with &quot;Delete my scan&quot; on
        the results screen, which removes the scan, its results and any stored photo. You may also
        request access, correction or erasure, and nominate another person to exercise your rights,
        by contacting our Grievance Officer: [name, email, address]. If you are not satisfied with
        our response you may complain to the Data Protection Board of India.
      </Section>

      <Section title="Children">The service is only for people aged 18 or over.</Section>

      <Section title="Security">
        Data is encrypted in transit; access is limited to what is needed to run the service; API
        keys and passwords are stored as one-way hashes.
      </Section>

      <p className="mt-10 text-sm text-neutral-500">
        See also the{" "}
        <Link className="underline" href="/terms">
          terms of use
        </Link>
        .
      </p>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      <div className="text-neutral-700">{children}</div>
    </section>
  );
}
