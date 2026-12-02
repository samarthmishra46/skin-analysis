"use client";

import type { KnowledgeEntry } from "@repo/db";
import { useActionState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { publish, saveDraft, unpublish, type KbActionState } from "../../actions";

function Field({
  name,
  label,
  hint,
  value,
  rows = 3,
}: {
  name: string;
  label: string;
  hint?: string;
  value: string;
  rows?: number;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <Textarea id={name} name={name} defaultValue={value} rows={rows} />
    </div>
  );
}

export function KbEditor({
  kind,
  keyId,
  initial,
  defaultTitle,
  defaultIngredients,
}: {
  kind: string;
  keyId: string;
  initial: KnowledgeEntry | null;
  defaultTitle: string;
  defaultIngredients: string[];
}) {
  const [state, action, pending] = useActionState<KbActionState, FormData>(saveDraft, {});
  const v = initial;
  const concern = kind === "concern";
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="key" value={keyId} />
      <div className="grid gap-1.5">
        <Label htmlFor="title">Title</Label>
        <Input id="title" name="title" defaultValue={v?.title || defaultTitle} />
      </div>
      {concern && (
        <>
          <Field
            name="appearanceBySkinTone"
            label="Appearance on different skin tones"
            hint="How it looks on Fitzpatrick I–VI; what is normal variation (especially III–VI)."
            value={v?.appearanceBySkinTone ?? ""}
            rows={4}
          />
          <Field
            name="lookAlikes"
            label="Look-alikes"
            hint="What it is often confused with and how to tell them apart in a photo."
            value={v?.lookAlikes ?? ""}
          />
          <Field
            name="severityRubric"
            label="Severity rubric"
            hint="What mild / moderate / severe look like."
            value={v?.severityRubric ?? ""}
          />
          <Field
            name="redFlags"
            label="Red flags"
            hint="When to route to a dermatologist instead of products."
            value={v?.redFlags ?? ""}
          />
          <Field
            name="recommendedIngredients"
            label="Recommended ingredient ids"
            hint="Comma or newline separated ingredient ids from the taxonomy (e.g. niacinamide, azelaic_acid)."
            value={(v?.recommendedIngredients ?? defaultIngredients).join(", ")}
            rows={2}
          />
          <Field
            name="avoidIngredients"
            label="Avoid"
            hint="Ingredients or combinations to avoid for this concern."
            value={(v?.avoidIngredients ?? []).join(", ")}
            rows={2}
          />
        </>
      )}
      <Field
        name="content"
        label={concern ? "Additional notes" : "Rule"}
        value={v?.content ?? ""}
        rows={concern ? 3 : 5}
      />
      <Field
        name="sources"
        label="Sources"
        hint="One per line (guidelines, papers)."
        value={(v?.sources ?? []).join("\n")}
        rows={2}
      />
      {state.error && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      {state.message && (
        <p className="text-sm text-green-700" role="status">
          {state.message}
        </p>
      )}
      <Button type="submit" disabled={pending} className="justify-self-start">
        {pending ? "Saving…" : "Save as new draft"}
      </Button>
    </form>
  );
}

export function PublishForm({ id, version }: { id: string; version: number }) {
  const [state, action, pending] = useActionState<KbActionState, FormData>(publish, {});
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="id" value={id} />
      <Label htmlFor="reviewer">Reviewed by (name, credentials)</Label>
      <Input id="reviewer" name="reviewer" placeholder="Dr. A. Sharma, MD Dermatology" required />
      {state.error && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      {state.message && (
        <p className="text-sm text-green-700" role="status">
          {state.message}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Publishing…" : `Publish draft v${version}`}
      </Button>
    </form>
  );
}

export function UnpublishButton({
  kind,
  keyId,
}: {
  kind: "concern" | "ingredient_rule";
  keyId: string;
}) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        confirm("Stop using this entry in analyses?") && start(() => unpublish(kind, keyId))
      }
    >
      Unpublish
    </Button>
  );
}
