import { serverDatabaseClient } from "../../../lib/db/auth";
import { sameOrigin } from "../../../lib/services/request";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return new Response("Request origin is not allowed.", {
      status: 403,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const client = await serverDatabaseClient();
  if (client) await client.auth.signOut({ scope: "local" });
  return new Response(null, {
    status: 303,
    headers: { Location: "/sign-in", "Cache-Control": "private, no-store" },
  });
}
