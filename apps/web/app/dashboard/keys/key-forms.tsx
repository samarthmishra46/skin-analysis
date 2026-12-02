"use client";

import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createKey, revokeKey, type ActionResult } from "../actions";

export function CreateKeyForm() {
  const [type, setType] = useState<"PUBLISHABLE" | "SECRET">("PUBLISHABLE");
  const [state, action, pending] = useActionState<ActionResult, FormData>(createKey, {});
  return (
    <form action={action} className="grid max-w-lg gap-4">
      <input type="hidden" name="type" value={type} />
      <div className="flex gap-2">
        <Button
          type="button"
          variant={type === "PUBLISHABLE" ? "default" : "outline"}
          onClick={() => setType("PUBLISHABLE")}
        >
          Publishable
        </Button>
        <Button
          type="button"
          variant={type === "SECRET" ? "default" : "outline"}
          onClick={() => setType("SECRET")}
        >
          Secret
        </Button>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="label">Label</Label>
        <Input id="label" name="label" placeholder="e.g. Main website" />
      </div>
      {type === "PUBLISHABLE" && (
        <div className="grid gap-2">
          <Label htmlFor="origins">Allowed websites</Label>
          <Textarea
            id="origins"
            name="origins"
            placeholder={"https://www.mybrand.com\n*.mybrand.com"}
            rows={3}
          />
        </div>
      )}
      {state.error && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      {state.secret && (
        <div
          className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
          role="status"
        >
          <p className="mb-1 font-medium">{state.message}</p>
          <code className="break-all">{state.secret}</code>
        </div>
      )}
      {state.ok && !state.secret && <p className="text-sm text-green-700">{state.message}</p>}
      <Button type="submit" disabled={pending} className="justify-self-start">
        {pending ? "Creating…" : "Create key"}
      </Button>
    </form>
  );
}

export function RevokeButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => {
        if (!confirm("Revoke this key? Anything using it will stop working.")) return;
        start(async () => {
          const r = await revokeKey(id);
          if (r.error) toast.error(r.error);
          else toast.success("Key revoked");
        });
      }}
    >
      Revoke
    </Button>
  );
}
