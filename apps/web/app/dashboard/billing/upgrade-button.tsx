"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startCheckout } from "../actions";

export function UpgradeButton({ plan, disabled }: { plan: string; disabled: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      className="w-full"
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const r = await startCheckout(plan);
          if (r?.error) toast.error(r.error);
        })
      }
    >
      {pending ? "Redirecting…" : "Choose plan"}
    </Button>
  );
}
