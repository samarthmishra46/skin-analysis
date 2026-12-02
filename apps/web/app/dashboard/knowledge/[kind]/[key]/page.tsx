import { CONCERN_IDS, CONCERNS, type ConcernId } from "@repo/core";
import { knowledgeHistory } from "@repo/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/auth";
import { KbEditor, PublishForm, UnpublishButton } from "./kb-editor";

export const dynamic = "force-dynamic";

export default async function KbEntryPage({
  params,
}: PageProps<"/dashboard/knowledge/[kind]/[key]">) {
  await requirePlatformAdmin();
  const { kind, key } = await params;
  if (kind !== "concern" && kind !== "ingredient_rule") notFound();
  if (kind === "concern" && !CONCERN_IDS.includes(key as ConcernId)) notFound();
  const history = await knowledgeHistory(kind, key);
  const latest = history[0];
  const concern = kind === "concern" ? CONCERNS[key as ConcernId] : null;
  const live = history.find((h) => h.status === "published");
  return (
    <div className="grid gap-6">
      <div>
        <Link href="/dashboard/knowledge" className="text-sm text-muted-foreground hover:underline">
          ← Knowledge base
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{concern?.name ?? key}</h1>
        {concern && <p className="text-sm text-muted-foreground">{concern.description}</p>}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader>
            <CardTitle>{latest ? `Edit (based on v${latest.version})` : "New entry"}</CardTitle>
          </CardHeader>
          <CardContent>
            <KbEditor
              kind={kind}
              keyId={key}
              initial={latest ?? null}
              defaultTitle={concern?.name ?? key}
              defaultIngredients={concern ? [...concern.helpfulIngredients] : []}
            />
          </CardContent>
        </Card>
        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Publish</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {live ? (
                <p>
                  In use: v{live.version}, reviewed by {live.reviewedBy}.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Not in use: analyses use the static taxonomy.
                </p>
              )}
              {latest && latest.status === "draft" && (
                <PublishForm id={latest.id} version={latest.version} />
              )}
              {live && <UnpublishButton kind={kind} keyId={key} />}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2">
                    <span>v{h.version}</span>
                    <Badge
                      variant={
                        h.status === "published"
                          ? "default"
                          : h.status === "draft"
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {h.status}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {h.updatedAt ? new Date(h.updatedAt).toLocaleDateString() : ""}
                    </span>
                  </li>
                ))}
                {!history.length && <li className="text-muted-foreground">No versions yet.</li>}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
