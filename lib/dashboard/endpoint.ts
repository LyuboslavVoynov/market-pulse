// Fixed public snapshots only. Collapse simultaneous reads and limit provider calls.
export function snapshotEndpoint<T>(load: () => Promise<T>, ttlMs = 60_000) {
  let cached: {until:number; data:T} | undefined;
  let pending: Promise<T> | undefined;
  return async function GET() {
    try {
      if (!cached || cached.until <= Date.now()) {
        pending ??= load().finally(() => { pending = undefined; });
        cached = {data: await pending, until: Date.now()+ttlMs};
      }
      const remaining = Math.max(0, Math.floor((cached.until-Date.now())/1000));
      return Response.json(cached.data, {headers: {
        "Cache-Control":"public, max-age=0, must-revalidate",
        "Vercel-CDN-Cache-Control":remaining ? "public, s-maxage="+remaining : "no-store",
      }});
    } catch {
      return Response.json({error:"Market feed unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});
    }
  };
}
