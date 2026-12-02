import { notFound } from "next/navigation";
import { demoPublishableKey, devPagesEnabled } from "@/lib/dev";
import { DevScanner } from "./dev-scanner";

export const dynamic = "force-dynamic";

export default async function DevScanPage() {
  if (!devPagesEnabled()) notFound();
  const publishableKey = await demoPublishableKey();
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-semibold">Scan API test page</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Upload a selfie or take one with the camera → landmarks in the browser → POST /api/v1/scans
        → SSE progress → raw JSON.
      </p>
      {publishableKey ? (
        <DevScanner publishableKey={publishableKey} />
      ) : (
        <p className="mt-6 rounded-lg bg-amber-50 p-4 text-amber-900">
          No demo brand found. Run <code>pnpm db:seed</code> first.
        </p>
      )}
    </main>
  );
}
