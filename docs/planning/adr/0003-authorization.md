# ADR 0003 — Authorization and capability resolution

> See [ADR 0004](0004-board-meeting-authorization.md) for the superseding board meeting,
> decision, task provenance, and derived activity policies, and
> [ADR 0005](0005-permission-administration.md) for permission administration, access-request
> decisions, and vertical-only (standalone) tasks.
>
> Status: **Accepted** — resolves [Wayfinder ticket #5](https://github.com/Akk525/BUM/issues/5).
> Related: [domain model](../domain-model.md) (#2), [SIWE and sessions](0002-siwe-auth.md) (#4),
> [V1 scope](../mvp.md) (#6). Implementation follows this decision; signing in alone never grants
> access to an organization record.

## Context

BUM has one internal organization, about 20–40 members, and three independent membership
layers. A member may belong to several teams and projects. Projects, meetings, decisions,
partnership records, and eventually communications can contain information that should not
be visible to every signed-in member. The V1 board workflow needs a small policy that is
enforceable in server queries and mutations, including activity and linked records.

## Decision

### 1. Principal and grants

The principal is the active `Member` resolved from the server-side session on **each request**.
An absent or archived member has no capabilities. An unknown wallet has no principal; its
short-lived auth-state cookie authorizes only access-request submission. Client wallet state,
route names, and hidden controls never establish a grant.

| Layer | Values | Grant |
|---|---|---|
| Organization | `administrator`, `leadership`, `member` | `administrator` manages members, access requests, and memberships and can read/write all V1 organizational records. `leadership` can read organizational records and author meetings and decisions. `member` gets directory access and only the resource access below. |
| Team | zero or more `TeamMembership`s with role `lead` or `member` | Membership grants access to that team's roster and team-scoped records. A team lead may create projects attached to that team and manage team-scoped work. It grants **no** access to every project owned by the team, no organization-wide privilege, and no right to change team membership. |
| Project | zero or more `ProjectMembership`s with role `lead`, `contributor`, or `viewer` | `viewer` reads the project and its records; `contributor` also creates/edits project tasks and documents; `lead` also edits/archives the project and manages its project memberships. |

Grants are a union **within the resource's own scope**, with `administrator` as the V1
operational override. `leadership` has broad read access, except participant-only
communications, and the explicit meeting/decision write grant below. A team grant never
becomes a project grant through a shared team ID. A project grant never becomes a CRM or
communication grant through a `Link`. There are no implicit grants from ownership, links,
activity, or provenance.

### 2. V1 resource policy

| Resource or action | Read | Create/change |
|---|---|---|
| Member directory, including team membership | Every active member | Administrator only; a member may change their own non-permission profile fields when offered. Archiving a member revokes all sessions in the same transaction. |
| Access requests and wallet identity mapping | Administrator; requester sees only their own submission result through the auth-state flow | Administrator approves/denies requests and manages identity mapping. Approval uses the hook from #14. |
| Team roster | Members of that team, leadership, administrator | Administrator manages membership. Team lead may edit team descriptive fields, never membership or roles. |
| Project and its documents/activity | Project members, leadership, administrator | Administrator or leadership creates projects; a team lead may create one for their team and becomes its project lead. Project lead edits/archives and manages project membership; contributor edits attached documents; viewer reads. |
| Project task | Anyone who can read its project | Project lead/contributor, leadership, administrator. An assigned owner with project read access may update status on their own task. Assignment requires the owner to have project read access. |
| Standalone task | Owner, creator, leadership, administrator | Any active member creates; creator or owner edits; leadership/administrator may edit. Persist `creator_id` for this rule. |
| Meeting, agenda, minutes, attendees | Its attendees, leadership, administrator; all active members when org-visible; an explicitly scoped project's members when project-visible | Leadership/administrator creates and edits in V1. Attendee status alone does not grant write. Board meetings default to org-visible; authors may restrict a sensitive meeting. |
| Decision | Participants, leadership, administrator; all active members when org-visible; project members when explicitly scoped to their project | Leadership/administrator creates and edits in V1. Meeting-derived decisions inherit at least the meeting's restriction. `rationale` remains required. |
| External organization, contact, opportunity | Operations/Partnerships team members, leadership, administrator | Operations/Partnerships team lead, leadership, administrator. A project link does not reveal these records to project members. |
| Global Activity | Only entries whose subject the viewer can currently read | Written by trusted server-side domain operations, never directly by a client. |

`Meeting` and `Decision` need an audience field: `org` (default), `leadership`, or
`project`. A project audience also requires a project ID. A member explicitly listed as an
attendee or participant can read that record even without a project grant. A derived decision
or task must not become more visible than its source meeting merely because it carries a
`SourceReference`; creation from minutes checks both the source and target audience. A
project task may only be created from meeting minutes when that project's readers can read
the source meeting. This holds for the default org-visible board meeting. A restricted
meeting can still produce standalone tasks for its attendees; a broader disclosure needs an
explicit change to the meeting audience before creating a project task.

The V1 home and My Work are read-models: apply the same record policy to each source query.
An assignment to the viewer is not a bypass for a restricted project. The UI assembles
sections and actions from resolved capabilities; it does not have separate hard-coded
screens for each org role.

### 3. Communications and later modules

`Communication.visibility` has the domain-model values `participants`, `team`,
`leadership`, and `org`. `participants` requires a participant and permits administrators;
`team` requires an explicit team ID and permits that team's members, leadership, and
administrators; `leadership` permits leadership and administrators; `org` permits any active
member. Linked projects, organizations, and opportunities do not widen this audience.
Replying or changing communication content requires a separate, explicit write policy when
the ingestion module is built; V1 has no communication writes.

Research, development issues, and education records inherit their containing project's
read boundary. CRM records retain the Operations/Partnerships boundary even when linked to a
project. Add a resource-specific write policy with each later module; never infer write
access from read access.

### 4. Enforcement contract

1. A shared server policy accepts a resolved principal, a typed action, and the resource's
   scope. Its result is allow/deny plus the scope needed for list queries. It does not accept
   an untrusted client-provided role or membership list.
2. Every Server Component loader, Server Action, and route handler checks the policy. Lists
   are restricted in SQL **before pagination, counts, search, or aggregation**. Detail reads
   and writes load the target's scope server-side. A client capability result is only a UI
   hint. Database access remains in server-only modules.
3. Mutations re-check the live principal, membership, and target scope in the same database
   transaction as the write. Membership and archival changes take effect on the next
   request; do not cache grants across requests. Origin checks and authorization are both
   required for mutations.
4. Unauthorized detail IDs return `404` to avoid confirming existence; an authenticated
   request to an allowed record with a forbidden action returns `403`. An unauthenticated
   request redirects to login in page navigation or returns `401` from an API.
5. `Link`, `SourceReference`, Activity payloads, counts, and navigation labels expose no
   hidden target names or contents. Resolve each end independently, and render a restricted
   reference as unavailable. Activity visibility follows its subject's **current** read
   policy; redact sensitive field diffs from payloads.
6. Tests cover the policy matrix and negative paths, including a Development member unable
   to read a partnership record through a direct URL, project link, activity row, count, or
   search result; a project viewer unable to mutate; archived-member denial; and immediate
   effect of a removed membership.

The policy should expose named operations such as `canReadProject`, `canManageMembers`, and
`scopeReadableProjects` so call sites use one decision source. The implementation may group
those helpers differently; the behavior above is the contract.

## Consequences

- Three membership layers stay independent and can be combined without inventing one large
  role hierarchy. Project membership is explicit, which keeps team changes from silently
  exposing project content.
- A small number of resource fields are needed beyond the conceptual model: team role,
  meeting/decision audience and optional project scope, and standalone task creator. These
  should be added with the first corresponding schema slices.
- Leadership has broad V1 read access. Participant-only communications remain narrower.
  Administrator access is an intentional operational override and must be limited to trusted
  members.
- Read-filtered feeds and references require scope-aware queries. This is necessary for
  confidentiality even at the organization's small size.
