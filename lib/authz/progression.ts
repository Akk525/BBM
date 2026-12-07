import type { Principal } from "./policy";

/**
 * Slice 05 progression policy: the single decision source for directory, profile, history and any
 * future search, export, analytics or MCP surface (spec section 6). History never grants access.
 */

/** Directory, appointments, position history, vertical membership and role history. */
export function canReadOrganizationalHistory(principal: Principal | null): principal is Principal {
  return principal !== null;
}

/** Lifecycle history, cohort and expected graduation. */
export function canReadPersonalProgression(principal: Principal, subjectMemberId: string): boolean {
  return principal.memberId === subjectMemberId || principal.orgPermission !== "member";
}

/** Lifecycle filters in the directory follow the personal-data policy for every listed member. */
export function canFilterByLifecycle(principal: Principal): boolean {
  return principal.orgPermission !== "member";
}

/** Recording and correcting history, positions, lifecycle and profiles. */
export function canManageProgression(principal: Principal): boolean {
  return principal.orgPermission === "administrator";
}

/** Account archival state, archival and the access review. */
export function canManageAccounts(principal: Principal): boolean {
  return principal.orgPermission === "administrator";
}
