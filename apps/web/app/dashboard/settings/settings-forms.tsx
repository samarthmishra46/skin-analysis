"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteAccountData, saveSettings, type ActionResult } from "../actions";

export function SettingsForm({
  name,
  market,
  markets,
  disabled,
}: {
  name: string;
  market: string;
  markets: string[];
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(saveSettings, {});
  return (
    <form action={action} className="grid max-w-md gap-4">
      <div className="grid gap-2">
        <Label htmlFor="name">Brand name</Label>
        <Input id="name" name="name" defaultValue={name} disabled={disabled} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="market">Market</Label>
        <select
          id="market"
          name="market"
          defaultValue={market}
          disabled={disabled}
          className="rounded-md border px-2 py-2 text-sm"
        >
          {markets.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </div>
      {state.error && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p className="text-sm text-green-700" role="status">
          {state.message}
        </p>
      )}
      <Button type="submit" disabled={pending || disabled} className="justify-self-start">
        Save
      </Button>
    </form>
  );
}

export function DeleteDataForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(deleteAccountData, {});
  return (
    <form action={action} className="grid max-w-md gap-3">
      <Label htmlFor="confirm">
        Type <code>{slug}</code> to confirm
      </Label>
      <Input id="confirm" name="confirm" autoComplete="off" />
      {state.error && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="destructive" disabled={pending} className="justify-self-start">
        Delete everything
      </Button>
    </form>
  );
}
