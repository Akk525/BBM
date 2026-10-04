import { notFound, redirect } from "next/navigation";
import {
  type Principal,
  canEditProject,
  canEditProjectTasks,
  canManageProjectMembers,
  getProjectRole,
  getReadableProject,
  getRequestPrincipal,
} from "./policy";

/** Page loaders and Server Actions use this before reading protected data. */
export async function requirePagePrincipal() {
  const principal = await getRequestPrincipal();
  if (!principal) redirect("/login");
  return principal;
}

/** Route handlers return 401 rather than redirecting to an HTML page. */
export async function requireApiPrincipal() {
  const principal = await getRequestPrincipal();
  if (!principal) {
    return { response: Response.json({ code: "unauthorized" }, { status: 401 }) } as const;
  }
  return { principal } as const;
}

/** Hidden and nonexistent records have the same page result. */
export async function requireReadableProject(projectId: string) {
  const principal = await requirePagePrincipal();
  const visible = await getReadableProject(principal, projectId);
  if (!visible) notFound();
  return { principal, project: visible };
}

/** Route handlers can use this after requireApiPrincipal. */
export async function authorizeApiProject(
  principal: Principal,
  projectId: string,
  action: "read" | "edit_project" | "manage_members" | "edit_tasks",
) {
  const visible = await getReadableProject(principal, projectId);
  if (!visible) {
    return { response: Response.json({ code: "not_found" }, { status: 404 }) } as const;
  }
  if (action === "read") return { project: visible } as const;

  const role = await getProjectRole(principal.memberId, projectId);
  const allowed =
    action === "edit_project"
      ? canEditProject(principal, role)
      : action === "manage_members"
        ? canManageProjectMembers(principal, role)
        : canEditProjectTasks(principal, role);
  if (!allowed) {
    return { response: Response.json({ code: "forbidden" }, { status: 403 }) } as const;
  }
  return { project: visible } as const;
}
