"use client";

import type { ProductEnrichment } from "@repo/core";
import { CONCERN_IDS, CONCERNS, PRODUCT_STEPS } from "@repo/core/taxonomy";
import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  importCatalogCsv,
  saveTagsAction,
  tagPendingProducts,
  type ActionResult,
} from "../actions";

export function CsvImport() {
  const [state, action, pending] = useActionState<ActionResult, FormData>(importCatalogCsv, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Input type="file" name="file" accept=".csv,text/csv" className="max-w-xs" required />
      <Button type="submit" disabled={pending}>
        {pending ? "Importing…" : "Import CSV"}
      </Button>
      {state.error && (
        <p className="w-full text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p className="w-full text-sm text-green-700" role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}

export function TagPendingButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await tagPendingProducts();
          if (r.error) toast.error(r.error);
          else toast.success(r.message ?? "Done");
        })
      }
    >
      {pending ? "Tagging…" : "Tag untagged products now"}
    </Button>
  );
}

const SKIN_TYPES = ["oily", "dry", "combination", "normal"] as const;

export function EditTags({
  externalId,
  title,
  tags,
}: {
  externalId: string;
  title: string;
  tags: ProductEnrichment;
}) {
  const [open, setOpen] = useState(false);
  const [t, setT] = useState(tags);
  const [contra, setContra] = useState(tags.contraindications.join("\n"));
  const [pending, start] = useTransition();
  const toggle = <K extends "targetsConcerns" | "suitableSkinTypes">(
    k: K,
    v: ProductEnrichment[K][number],
  ) =>
    setT((x) => ({
      ...x,
      [k]: (x[k] as string[]).includes(v)
        ? (x[k] as string[]).filter((y) => y !== v)
        : [...(x[k] as string[]), v],
    }));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>Edit tags</DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-3 gap-3">
            <label className="grid gap-1 text-sm">
              Step
              <select
                className="rounded-md border px-2 py-1.5"
                value={t.step}
                onChange={(e) => setT({ ...t, step: e.target.value as ProductEnrichment["step"] })}
              >
                {PRODUCT_STEPS.map((s) => (
                  <option key={s} value={s}>
                    {s.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              When
              <select
                className="rounded-md border px-2 py-1.5"
                value={t.timeOfDay}
                onChange={(e) =>
                  setT({ ...t, timeOfDay: e.target.value as ProductEnrichment["timeOfDay"] })
                }
              >
                <option value="AM">Morning</option>
                <option value="PM">Night</option>
                <option value="both">Both</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Strength
              <select
                className="rounded-md border px-2 py-1.5"
                value={t.strength}
                onChange={(e) =>
                  setT({ ...t, strength: e.target.value as ProductEnrichment["strength"] })
                }
              >
                <option value="gentle">Gentle</option>
                <option value="medium">Medium</option>
                <option value="strong">Strong</option>
              </select>
            </label>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Suitable skin types</legend>
            <div className="flex flex-wrap gap-3">
              {SKIN_TYPES.map((s) => (
                <label key={s} className="flex items-center gap-1.5 text-sm capitalize">
                  <input
                    type="checkbox"
                    checked={t.suitableSkinTypes.includes(s)}
                    onChange={() => toggle("suitableSkinTypes", s)}
                  />
                  {s}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Helps with</legend>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {CONCERN_IDS.filter((c) => !CONCERNS[c].alwaysRedFlag).map((c) => (
                <label key={c} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={t.targetsConcerns.includes(c)}
                    onChange={() => toggle("targetsConcerns", c)}
                  />
                  {CONCERNS[c].name}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-1">
            <Label htmlFor={`contra-${externalId}`}>Cautions (one per line)</Label>
            <Textarea
              id={`contra-${externalId}`}
              rows={3}
              value={contra}
              onChange={(e) => setContra(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await saveTagsAction(externalId, {
                  ...t,
                  contraindications: contra
                    .split("\n")
                    .map((s) => s.trim())
                    .filter(Boolean),
                });
                if (r.error) toast.error(r.error);
                else {
                  toast.success("Tags saved");
                  setOpen(false);
                }
              })
            }
          >
            {pending ? "Saving…" : "Save tags"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
