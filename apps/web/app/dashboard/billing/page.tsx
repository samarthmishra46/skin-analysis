import { PLAN_IDS, PLANS, planFor } from "@repo/core";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { razorpayConfigured, razorpayPlanId } from "@/lib/billing/razorpay";
import { UsageRecord } from "@repo/db";
import { currentPeriod } from "@/lib/scans";
import { UpgradeButton } from "./upgrade-button";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const { brand, role } = await requireUser();
  const current = planFor(brand.plan);
  const usage = await UsageRecord.findOne({ brandId: brand._id, period: currentPeriod() }).lean();
  const shopify = brand.platform === "SHOPIFY";
  const online = razorpayConfigured();
  const billing = (brand.billing ?? {}) as { status?: string; provider?: string };
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Plan &amp; billing</h1>
        <p className="text-sm text-muted-foreground">
          {current.name} plan · {(usage?.scans ?? 0).toLocaleString()} of{" "}
          {brand.scanQuota.toLocaleString()} scans used this month
          {billing.status ? ` · subscription ${billing.status}` : ""}
        </p>
      </div>
      {shopify && (
        <Card>
          <CardContent className="pt-6 text-sm">
            Your store is billed through Shopify. Change plans in the Shopify admin: Apps → AI Skin
            Analysis → Plan &amp; billing.
          </CardContent>
        </Card>
      )}
      {!shopify && !online && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Online payments aren&apos;t configured on this server yet (Razorpay keys missing).
            Contact us to change plans.
          </CardContent>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {PLAN_IDS.map((id) => {
          const p = PLANS[id];
          const isCurrent = id === current.id;
          return (
            <Card key={id} className={isCurrent ? "ring-2 ring-[#7c3aed]" : ""}>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  {p.name} {isCurrent && <Badge>Current</Badge>}
                </CardTitle>
                <CardDescription className="text-lg font-semibold text-foreground">
                  {p.priceInr ? `₹${p.priceInr.toLocaleString("en-IN")}/mo` : "Free"}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-1 text-sm">
                {p.features.map((f) => (
                  <p key={f}>✓ {f}</p>
                ))}
                {p.overageInr > 0 && (
                  <p className="text-muted-foreground">
                    Then ₹{p.overageInr}/scan, up to {p.overageCapFactor}× the quota
                  </p>
                )}
              </CardContent>
              <CardFooter>
                {!shopify && !isCurrent && id !== "free" && role === "owner" && (
                  <UpgradeButton plan={id} disabled={!online || !razorpayPlanId(id)} />
                )}
              </CardFooter>
            </Card>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        Plan prices shown are placeholders until pricing is finalised.
      </p>
    </div>
  );
}
