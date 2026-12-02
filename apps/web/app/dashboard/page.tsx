import { planFor } from "@repo/core";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConcernChart, ScansChart } from "@/components/dashboard/charts";
import { brandAnalytics } from "@/lib/analytics";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(
    minor / 100,
  );

export default async function Overview() {
  const { brand } = await requireUser();
  const a = await brandAnalytics(brand._id);
  const plan = planFor(brand.plan);
  const used = a.totals.scansThisMonth / brand.scanQuota;
  const currency = ((brand.widgetConfig as { currency?: string }) ?? {}).currency ?? "INR";
  const stats = [
    {
      label: "Scans (30 days)",
      value: a.totals.scans.toLocaleString(),
      hint: `${a.totals.completed} completed · ${pct(a.totals.completionRate)}`,
    },
    {
      label: "Add-to-cart rate",
      value: pct(a.totals.addToCartRate),
      hint: `${a.totals.addToCartScans} scans led to a cart add`,
    },
    {
      label: "Attributed revenue",
      value: money(a.totals.revenueMinor, currency),
      hint: `${a.totals.orders} orders`,
    },
    {
      label: "Avg analysis time",
      value: a.totals.avgLatencyMs ? `${(a.totals.avgLatencyMs / 1000).toFixed(1)}s` : "—",
      hint: `AI cost $${a.totals.aiCostUsd.toFixed(2)}`,
    },
  ];
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-muted-foreground">Last 30 days</p>
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} size="sm">
            <CardHeader>
              <CardDescription>{s.label}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{s.value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{s.hint}</CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Monthly usage</CardTitle>
          <CardDescription>
            {a.totals.scansThisMonth.toLocaleString()} of {brand.scanQuota.toLocaleString()} scans
            on the {plan.name} plan
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={brand.scanQuota}
            aria-valuenow={a.totals.scansThisMonth}
            aria-label="Scans used this month"
          >
            <div
              className={`h-full rounded-full ${used >= 1 ? "bg-destructive" : used > 0.8 ? "bg-amber-500" : "bg-[#7c3aed]"}`}
              style={{ width: `${Math.min(100, used * 100)}%` }}
            />
          </div>
          {used >= 0.8 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {used >= 1
                ? plan.overageInr > 0
                  ? "You're in metered overage."
                  : "Scanning is paused until next month or an upgrade."
                : "You've used over 80% of this month's scans."}
            </p>
          )}
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Scans per day</CardTitle>
          </CardHeader>
          <CardContent>
            <ScansChart data={a.days} />
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-muted-foreground">View as table</summary>
              <table className="mt-2 w-full text-left text-xs tabular-nums">
                <tbody>
                  {a.days
                    .filter((d) => d.scans > 0)
                    .map((d) => (
                      <tr key={d.date} className="border-b">
                        <td className="py-1">{d.date}</td>
                        <td className="py-1 text-right">{d.scans}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </details>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Most common concerns</CardTitle>
            <CardDescription>Share of completed scans where each concern was found</CardDescription>
          </CardHeader>
          <CardContent>
            {a.concerns.length ? (
              <ConcernChart data={a.concerns} />
            ) : (
              <p className="text-sm text-muted-foreground">No completed scans yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
