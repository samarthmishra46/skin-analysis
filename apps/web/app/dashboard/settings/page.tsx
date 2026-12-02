import { MARKETS_SUPPORTED } from "@repo/core";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { DeleteDataForm, SettingsForm } from "./settings-forms";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { brand, role } = await requireUser();
  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>Brand</CardTitle>
          <CardDescription>
            The market controls ingredient rules (for example, adapalene is prescription-only in
            India).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsForm
            name={brand.name}
            market={brand.market}
            markets={[...MARKETS_SUPPORTED]}
            disabled={role === "viewer"}
          />
        </CardContent>
      </Card>
      {role === "owner" && (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle>Delete all data</CardTitle>
            <CardDescription>
              Permanently deletes this brand, its catalog, scans, analytics and keys. This
              can&apos;t be undone.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DeleteDataForm slug={brand.slug} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
