import Link from "next/link";
import { logout } from "../(auth)/actions";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { requireUser } from "@/lib/auth";
import { NavLinks } from "@/components/dashboard/nav-links";

export const metadata = { title: "Dashboard · AI Skin Analysis" };

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, brand } = await requireUser();
  const links = [
    { href: "/dashboard", label: "Overview" },
    { href: "/dashboard/widget", label: "Widget" },
    { href: "/dashboard/catalog", label: "Catalog" },
    { href: "/dashboard/keys", label: "API keys" },
    { href: "/dashboard/billing", label: "Billing" },
    { href: "/dashboard/settings", label: "Settings" },
    ...(user.isPlatformAdmin ? [{ href: "/dashboard/knowledge", label: "Knowledge base" }] : []),
  ];
  return (
    <div className="flex min-h-dvh flex-col bg-muted/30 md:flex-row">
      <aside className="flex shrink-0 flex-col gap-4 border-b bg-background p-4 md:w-60 md:border-r md:border-b-0">
        <Link href="/dashboard" className="text-sm font-semibold">
          {brand.name}
          <span className="block text-xs font-normal text-muted-foreground">
            {brand.platform === "SHOPIFY" ? brand.shopDomain : `Plan: ${brand.plan}`}
          </span>
        </Link>
        <NavLinks links={links} />
        <div className="mt-auto hidden text-xs text-muted-foreground md:block">
          {user.email}
          <form action={logout}>
            <Button variant="link" size="sm" className="h-auto px-0" type="submit">
              Sign out
            </Button>
          </form>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-8">{children}</main>
      <Toaster />
    </div>
  );
}
