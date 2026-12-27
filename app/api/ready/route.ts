import { isDatabaseReady } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The application can serve members. Says only yes or no; the reason belongs in private logs. */
export async function GET(): Promise<Response> {
  const ready = await isDatabaseReady();
  return Response.json(
    { status: ready ? "ready" : "unavailable" },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
