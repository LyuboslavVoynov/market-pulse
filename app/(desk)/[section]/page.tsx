import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Desk } from "@/components/desk";
import { navigation } from "@/lib/dashboard/navigation";

function getRoute(section: string) {
  return navigation.flatMap(group => [...group.items]).find(([href]) => href === `/${section}`);
}

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }): Promise<Metadata> {
  return { title: getRoute((await params).section)?.[1] ?? "MarketPulse" };
}

export default async function SectionPage({ params, searchParams }: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ symbol?: string }>;
}) {
  const route = getRoute((await params).section);
  if (!route) notFound();
  const search = await searchParams;
  const symbol = typeof search.symbol === "string" && /^[A-Z0-9.-]{1,15}$/.test(search.symbol) ? search.symbol : undefined;
  return <Desk section={route[2]} title={route[1]} symbol={symbol} />;
}
