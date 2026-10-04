import { notFound, redirect } from "next/navigation";
import { getReadableProject, getRequestPrincipal } from "./policy";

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
