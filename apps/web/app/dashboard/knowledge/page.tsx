import { CONCERN_IDS, CONCERNS } from "@repo/core";
import { latestKnowledge, publishedKnowledge, kbVersionOf } from "@repo/db";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requirePlatformAdmin } from "@/lib/auth";
import { searchKnowledge } from "@/lib/knowledge";
import { newRule } from "./actions";

export const dynamic = "force-dynamic";

const statusBadge = (s?: string) =>
  s === "published" ? (
    <Badge>Published</Badge>
  ) : s === "draft" ? (
    <Badge variant="secondary">Draft</Badge>
  ) : s === "archived" ? (
    <Badge variant="outline">Unpublished</Badge>
  ) : (
    <Badge variant="outline">None</Badge>
  );

export default async function KnowledgePage({ searchParams }: PageProps<"/dashboard/knowledge">) {
  await requirePlatformAdmin();
  const q = String((await searchParams).q ?? "");
  const [concerns, rules, published, search] = await Promise.all([
    latestKnowledge("concern"),
    latestKnowledge("ingredient_rule"),
    publishedKnowledge(),
    searchKnowledge(q),
  ]);
  const latestByKey = new Map(concerns.map((e) => [e.key, e]));
  const publishedByKey = new Map(
    published.filter((e) => e.kind === "concern").map((e) => [e.key, e]),
  );
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Knowledge base</h1>
        <p className="text-sm text-muted-foreground">
          Dermatologist-reviewed guidance that is added to the analysis and routine prompts. Only{" "}
          <strong>published</strong> versions are used; every publish needs a named reviewer.
          Current kbVersion: <code>{kbVersionOf(published)}</code> ({published.length} published).
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Search</CardTitle>
          <CardDescription>
            Searches published entries (
            {search.mode === "keyword"
              ? "keyword search; set VOYAGE_API_KEY for semantic search"
              : search.mode}
            ).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <form className="flex gap-2">
            <Input name="q" defaultValue={q} placeholder="e.g. dark circles on deeper skin tones" />
            <Button type="submit">Search</Button>
          </form>
          {q && (
            <ul className="grid gap-1 text-sm">
              {search.hits.length ? (
                search.hits.map((h) => (
                  <li key={h.entry.id}>
                    <Link
                      className="underline"
                      href={`/dashboard/knowledge/${h.entry.kind}/${h.entry.key}`}
                    >
                      {h.entry.title || h.entry.key}
                    </Link>{" "}
                    <span className="text-muted-foreground">({h.score.toFixed(2)})</span>
                  </li>
                ))
              ) : (
                <li className="text-muted-foreground">No published entries match.</li>
              )}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Concerns</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Concern</TableHead>
                <TableHead>Latest</TableHead>
                <TableHead>In use</TableHead>
                <TableHead>Reviewed by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {CONCERN_IDS.map((id) => {
                const latest = latestByKey.get(id);
                const live = publishedByKey.get(id);
                return (
                  <TableRow key={id}>
                    <TableCell>
                      <Link
                        className="font-medium underline-offset-2 hover:underline"
                        href={`/dashboard/knowledge/concern/${id}`}
                      >
                        {CONCERNS[id].name}
                      </Link>
                      {CONCERNS[id].alwaysRedFlag && (
                        <Badge variant="destructive" className="ml-2">
                          Red flag
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      {statusBadge(latest?.status)}{" "}
                      {latest && (
                        <span className="text-xs text-muted-foreground">v{latest.version}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {live ? `v${live.version}` : "Static taxonomy"}
                    </TableCell>
                    <TableCell className="text-xs">{live?.reviewedBy ?? "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Ingredient rules</CardTitle>
          <CardDescription>
            Compatibility, maximum strengths and market-specific notes used by the routine builder.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <ul className="grid gap-1 text-sm">
            {rules.map((r) => (
              <li key={r.key} className="flex items-center gap-2">
                <Link className="underline" href={`/dashboard/knowledge/ingredient_rule/${r.key}`}>
                  {r.title || r.key}
                </Link>{" "}
                {statusBadge(r.status)}
              </li>
            ))}
            {!rules.length && (
              <li className="text-muted-foreground">
                No rules yet (the built-in rules still apply).
              </li>
            )}
          </ul>
          <form action={newRule} className="flex gap-2">
            <Input
              name="key"
              placeholder="new-rule-key, e.g. bp-and-retinoids"
              className="max-w-xs"
            />
            <Button type="submit" variant="outline">
              New rule
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
