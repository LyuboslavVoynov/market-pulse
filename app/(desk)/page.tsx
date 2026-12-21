import { MarketSummary } from "@/components/market-summary";
import { getAccess } from "@/lib/db/auth";
import { redirect } from "next/navigation";
import { demoEnabled } from "@/lib/dashboard/server";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const access = await getAccess();
  if (access.mode === "unauthenticated" || access.mode === "unconfigured") redirect("/sign-in");
  return <MarketSummary authenticated={access.mode === "authenticated"} demo={demoEnabled()} />;
}
