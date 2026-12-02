import { ApiKey } from "@repo/db";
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
import { CreateKeyForm, RevokeButton } from "./key-forms";

export const dynamic = "force-dynamic";

export default async function KeysPage() {
  const { brand } = await requireUser();
  const keys = await ApiKey.find({ brandId: brand._id }).sort({ createdAt: -1 }).lean();
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">API keys</h1>
        <p className="text-sm text-muted-foreground">
          Publishable keys (<code>pk_</code>) run the widget on the websites you list. Secret keys (
          <code>sk_</code>) are for your servers only: catalog sync and the REST API.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Keys</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Key</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Allowed websites</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((k) => (
                <TableRow key={String(k._id)} className={k.revokedAt ? "opacity-50" : ""}>
                  <TableCell className="font-mono text-xs">
                    {k.type === "PUBLISHABLE" ? k.token : `${k.prefix}…`}
                    {k.label && (
                      <span className="block font-sans text-muted-foreground">{k.label}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={k.type === "SECRET" ? "destructive" : "secondary"}>
                      {k.type === "SECRET" ? "Secret" : "Publishable"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {k.type === "PUBLISHABLE" ? k.allowedOrigins.join(", ") || "Any" : "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString() : "Never"}
                  </TableCell>
                  <TableCell className="text-right">
                    {k.revokedAt ? (
                      <Badge variant="outline">Revoked</Badge>
                    ) : (
                      <RevokeButton id={String(k._id)} />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Create a key</CardTitle>
          <CardDescription>
            For publishable keys, list every website (origin) that will show the widget.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateKeyForm />
        </CardContent>
      </Card>
    </div>
  );
}
