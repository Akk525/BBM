import { getSession } from "@/lib/auth/session";
import { TeamAdminError, setTeamAccess } from "@/lib/authz/team-admin";
import { withOriginCheck } from "@/lib/http/origin";
import { z } from "zod";

export const runtime = "nodejs";

const inputSchema = z.object({
  memberId: z.string().uuid(),
  teamId: z.string().uuid(),
  role: z.enum(["none", "member", "lead"]),
});

export const POST = withOriginCheck(async (request) => {
  const session = await getSession();
  if (!session) return Response.json({ code: "unauthorized" }, { status: 401 });

  const formData = await request.formData();
  const parsed = inputSchema.safeParse({
    memberId: formData.get("memberId"),
    teamId: formData.get("teamId"),
    role: formData.get("role"),
  });
  if (!parsed.success) return Response.json({ code: "invalid_input" }, { status: 400 });

  try {
    await setTeamAccess(
      session.memberId,
      parsed.data.memberId,
      parsed.data.teamId,
      parsed.data.role === "none" ? null : parsed.data.role,
    );
  } catch (error) {
    if (error instanceof TeamAdminError) {
      return Response.json({ code: error.code }, { status: error.status });
    }
    throw error;
  }

  return Response.redirect(new URL("/admin/access", request.url), 303);
});
