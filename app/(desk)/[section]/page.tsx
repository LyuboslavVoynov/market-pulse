import { redirect } from "next/navigation";
import { navigation } from "@/lib/dashboard/navigation";
import { notFound } from "next/navigation";

export default async function FormerSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (navigation.some(group => group.items.some(([path]) => path === "/" + section))) redirect("/");
  notFound();
}
