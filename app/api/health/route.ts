export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The process answers. Deliberately ignores the database, so an outage cannot cause restarts. */
export function GET(): Response {
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
