import { snapshotEndpoint } from "@/lib/dashboard/endpoint";
import { weeklyCalendar } from "@/lib/dashboard/calendar";

const eastern = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York"});
export const dynamic = "force-dynamic";
export const GET = snapshotEndpoint(() => weeklyCalendar(eastern.format(Date.now())), 15_000);
