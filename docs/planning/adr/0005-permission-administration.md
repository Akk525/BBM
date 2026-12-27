# ADR 0005 · Permission administration and shipped task authority

Status: accepted 2026-12-27 with the operational readiness slice. Supersedes the parts of
[ADR 0003](0003-authorization.md) named below. [ADR 0002](0002-siwe-auth.md) and
[ADR 0004](0004-board-meeting-authorization.md) are unchanged.

## Context

The three organization permissions existed, but nothing in the application could change them, and the
access-request approval hook had no caller. Demotion also makes a revocation race possible that
only account archival could cause before.

## Decision

**Changing a permission**

- Only an active administrator may set an active member to `member`, `leadership` or
  `administrator`. There are no custom roles.
- The effective permission is independent of positions, appointments, lifecycle and vertical roles.
  Changing one never changes another.
- At least one active administrator must remain. Self-demotion is allowed within that rule.
- The command carries the permission the administrator saw and an explicit confirmation. A stale
  value is rejected.
- Sessions are kept. Each request resolves the live permission, so a change applies from the next
  request. Archival still revokes sessions.
- Assignments are kept. A member who loses board access stops seeing restricted tasks, which stay
  assigned and flagged to authorized managers (ADR 0004).
- The change is audited as `account.permission_changed`, in the administrative class, with
  permission codes only.

**Locking**

- Permission changes and archival share one order: member rows by ID, then the exclusive
  administrator-set lock, then the authoritative checks and the write.
- Every write that relies on an organization permission must do one of two things: lock the actor's
  member row before checking authority, or re-check authority under the shared administrator-set
  lock as its last step.

**Access requests**

- Administrators approve or deny requests in Admin. Approval creates a `member` and links the
  proven wallet. Decisions are audited without the applicant's name, contact, message or address.

**Vertical-only tasks** (supersedes ADR 0003's "Standalone task" row)

- A task without a project belongs to one responsible vertical. Members of that vertical,
  leadership and administrators can read it. Only that vertical's leads and administrators can
  create or change it. The assignee must be a member of that vertical.
- Being the creator or assignee grants nothing by itself.
- Restricted board items also require board access, as ADR 0004 states.

## Consequences

- Leadership cannot create a vertical-only board action item without leading that vertical.
- An open page can show outdated controls until it refreshes. The server rejects their use.
- The first administrator of a new environment still has to be created outside the application.
