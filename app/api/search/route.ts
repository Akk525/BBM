import { requireApiPrincipal } from "@/lib/authz/guards";
import { withOriginCheck } from "@/lib/http/origin";
import { searchWorkspace } from "@/lib/workspace/command-search";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { z } from "zod";

const input = z.object({ q: z.string().max(200) });

/** POST keeps typed names out of URLs and access logs. */
export const POST = withOriginCheck(async (request) => {
  const auth = await requireApiPrincipal();
  if ("response" in auth)
    return auth.response ?? Response.json({ code: "unauthorized" }, { status: 401 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ code: "invalid_request" }, { status: 400 });
  try {
    const results = await searchWorkspace(auth.principal.memberId, parsed.data.q);
    return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceAccessError)
      return Response.json({ code: "forbidden" }, { status: 403 });
    throw error;
  }
});
