"use client";

import Script from "next/script";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { saveWidgetConfig } from "../actions";

export interface WidgetConfig {
  accentColor: string;
  heading: string;
  buttonText: string;
  layout: "inline" | "modal";
  showSkinAge: boolean;
  tiers: ("core" | "supporting" | "optional")[];
}

const TIERS = ["core", "supporting", "optional"] as const;

export function WidgetEditor({
  initial,
  publishableKey,
  embed,
}: {
  initial: WidgetConfig;
  publishableKey: string | null;
  embed: { snippet: string; hostedUrl: string; shopify: boolean };
}) {
  const [cfg, setCfg] = useState(initial);
  const [pending, start] = useTransition();
  const set = <K extends keyof WidgetConfig>(k: K, v: WidgetConfig[K]) =>
    setCfg((c) => ({ ...c, [k]: v }));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="heading">Heading</Label>
              <Input
                id="heading"
                value={cfg.heading}
                maxLength={80}
                onChange={(e) => set("heading", e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="button">Button text</Label>
              <Input
                id="button"
                value={cfg.buttonText}
                maxLength={40}
                onChange={(e) => set("buttonText", e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="accent">Accent colour</Label>
              <div className="flex items-center gap-2">
                <input
                  id="accent"
                  type="color"
                  value={cfg.accentColor}
                  onChange={(e) => set("accentColor", e.target.value)}
                  className="h-9 w-12 cursor-pointer rounded border"
                />
                <Input
                  value={cfg.accentColor}
                  onChange={(e) => set("accentColor", e.target.value)}
                  className="w-32 font-mono"
                  aria-label="Accent colour hex"
                />
              </div>
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Layout</legend>
              <div className="flex gap-2">
                {(["inline", "modal"] as const).map((l) => (
                  <Button
                    key={l}
                    type="button"
                    variant={cfg.layout === l ? "default" : "outline"}
                    onClick={() => set("layout", l)}
                  >
                    {l === "inline" ? "Inline card" : "Button + pop-up"}
                  </Button>
                ))}
              </div>
            </fieldset>
            <div className="flex items-center justify-between">
              <Label htmlFor="skinage">Show skin age estimate</Label>
              <Switch
                id="skinage"
                checked={cfg.showSkinAge}
                onCheckedChange={(v) => set("showSkinAge", Boolean(v))}
              />
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Routine tiers to show</legend>
              {TIERS.map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm capitalize">
                  <input
                    type="checkbox"
                    checked={cfg.tiers.includes(t)}
                    onChange={(e) =>
                      set(
                        "tiers",
                        e.target.checked
                          ? [...cfg.tiers, t].filter((x, i, a) => a.indexOf(x) === i)
                          : cfg.tiers.filter((x) => x !== t),
                      )
                    }
                  />
                  {t}
                </label>
              ))}
            </fieldset>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await saveWidgetConfig(cfg);
                  if (r.error) toast.error(r.error);
                  else toast.success(r.message ?? "Saved");
                })
              }
            >
              {pending ? "Saving…" : "Save widget"}
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Add it to your site</CardTitle>
            <CardDescription>
              {embed.shopify
                ? "On Shopify, add the AI Skin Analyzer block in your theme editor."
                : "Paste this where the scanner should appear."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {!embed.shopify && (
              <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{embed.snippet}</pre>
            )}
            <p className="text-sm">
              Hosted page (QR codes, Instagram):{" "}
              <a className="underline" href={embed.hostedUrl} target="_blank" rel="noopener">
                {embed.hostedUrl}
              </a>
            </p>
          </CardContent>
        </Card>
      </div>
      <div className="lg:sticky lg:top-6 lg:self-start">
        <p className="mb-2 text-sm font-medium text-muted-foreground">Live preview</p>
        <div className="rounded-xl border bg-background p-4">
          {publishableKey ? (
            <skin-scan
              publishable-key={publishableKey}
              layout={cfg.layout}
              heading={cfg.heading}
              button-text={cfg.buttonText}
              accent-color={cfg.accentColor}
              show-skin-age={cfg.showSkinAge ? "true" : "false"}
              tiers={cfg.tiers.join(",")}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Create a publishable key to preview the widget.
            </p>
          )}
        </div>
        <Script src="/widget/widget.js" strategy="afterInteractive" />
      </div>
    </div>
  );
}
