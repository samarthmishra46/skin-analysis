import { CONCERNS, type ConcernId } from "@repo/core";
import { Product, tagsFromDoc } from "@repo/db";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth";
import { CsvImport, EditTags, TagPendingButton } from "./catalog-client";

export const dynamic = "force-dynamic";
const PAGE = 25;

export default async function CatalogPage({ searchParams }: PageProps<"/dashboard/catalog">) {
  const { brand, role } = await requireUser();
  const page = Math.max(1, Number((await searchParams).page ?? 1));
  const [products, total, tagged, edited] = await Promise.all([
    Product.find({ brandId: brand._id })
      .sort({ title: 1 })
      .skip((page - 1) * PAGE)
      .limit(PAGE)
      .select("-raw -embedding")
      .lean(),
    Product.countDocuments({ brandId: brand._id }),
    Product.countDocuments({ brandId: brand._id, aiTags: { $exists: true } }),
    Product.countDocuments({ brandId: brand._id, "aiTags.source": "EDITED" }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const canEdit = role !== "viewer";
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Catalog</h1>
          <p className="text-sm text-muted-foreground">
            {total} products · {tagged} tagged · {edited} edited by you. The AI can misread
            marketing copy, so review the products you care about most.
          </p>
        </div>
        {canEdit && tagged < total && <TagPendingButton />}
      </div>
      {canEdit && brand.platform !== "SHOPIFY" && (
        <Card>
          <CardHeader>
            <CardTitle>Import products</CardTitle>
            <CardDescription>
              CSV with columns like{" "}
              <code>
                id, title, description, type, price, currency, in_stock, tags, ingredients,
                image_url, url
              </code>
              . Shopify product exports work too. Or use <code>PUT /api/v1/catalog/products</code>{" "}
              with a secret key.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CsvImport />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Step</TableHead>
                <TableHead>Helps with</TableHead>
                <TableHead>Strength</TableHead>
                <TableHead>Source</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => {
                const tags = p.aiTags ? tagsFromDoc(p.aiTags) : null;
                return (
                  <TableRow key={String(p._id)}>
                    <TableCell className="max-w-64">
                      <span className="font-medium">{p.title}</span>
                      {!p.inStock && (
                        <Badge variant="outline" className="ml-2">
                          Out of stock
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="capitalize">
                      {tags?.step.replaceAll("_", " ") ?? "—"}
                    </TableCell>
                    <TableCell className="max-w-72 text-xs">
                      {tags
                        ? tags.targetsConcerns
                            .slice(0, 4)
                            .map((c) => CONCERNS[c as ConcernId]?.name ?? c)
                            .join(", ")
                        : "Tagging…"}
                    </TableCell>
                    <TableCell className="capitalize">{tags?.strength ?? "—"}</TableCell>
                    <TableCell>
                      {p.aiTags ? (
                        <Badge variant={p.aiTags.source === "EDITED" ? "default" : "secondary"}>
                          {p.aiTags.source === "EDITED" ? "Edited" : "AI"}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {canEdit && tags && (
                        <EditTags externalId={p.externalId} title={p.title} tags={tags} />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="mt-4 flex items-center gap-3 text-sm">
            {page > 1 && (
              <Link className="underline" href={`?page=${page - 1}`}>
                Previous
              </Link>
            )}
            <span className="text-muted-foreground">
              Page {page} of {pages}
            </span>
            {page < pages && (
              <Link className="underline" href={`?page=${page + 1}`}>
                Next
              </Link>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
