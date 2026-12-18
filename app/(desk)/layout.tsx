import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getAccess } from "@/lib/db/auth";
import { deskThemeCookie } from "@/lib/dashboard/model";
import { TradingShell } from "@/components/trading-shell";

export const dynamic = "force-dynamic";

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  if (access.mode === "unauthenticated" || access.mode === "unconfigured") redirect("/sign-in");
  const demo = process.env.NODE_ENV !== "production" && process.env.ENABLE_DEMO_MODE === "true";
  const theme = (await cookies()).get(deskThemeCookie)?.value === "light" ? "light" : "slate";
  return (
    <TradingShell mode={access.mode} email={access.mode === "authenticated" ? access.email : null} initialTime={new Date().toISOString()} initialTheme={theme} demo={demo}>
      {children}
    </TradingShell>
  );
}
