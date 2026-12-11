# UI Overhaul Phase 1 (Foundation + People) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the workspace shell around what people do (a sidebar built from capabilities, ⌘K, an account menu) and convert the People area end to end (table views with peeks, a tabbed person record, the membership report as a view, Admin trimmed to access, positions and access review), keeping the current visual language.

**Architecture:** A server-only `loadShellIdentity` resolves capabilities through the shared policies. A pure `navigation-model` turns them into sidebar sections, the active item and ⌘K destinations. Client components (`CommandMenu`, `AccountMenu`, `DataTable`, `PeekPanel`, live `FilterForm`) are composed by server pages. New reads (`loadShellIdentity`, `searchWorkspace`) wrap existing scoped services, so permissions are unchanged.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Drizzle/PostgreSQL 16, Radix Dialog and Icons, plus one new dependency, `@radix-ui/react-dropdown-menu`. Vitest (node environment, `renderToStaticMarkup`), Biome.

Spec: `docs/superpowers/specs/2026-12-11-ui-overhaul-design.md`.

## Global Constraints

- Work only in `/Users/aditya/Projects/BUM-claude-slice-04` on branch `feat/ui-overhaul`. Never touch `develop`, the `/Users/aditya/Projects/BUM` coursework checkout or other worktrees. The CS348 Stage 3 recording is pinned to `14cd018` from the coursework checkout.
- Keep the current look: IBM Plex Sans/Mono, existing token values in `app/globals.css` and `app/workspace-design.css`, radii, density and shadows. Do not edit token values. New styles go only in `app/workspace-structure.css` and use existing tokens (`--background`, `--surface`, `--surface-raised`, `--ink`, `--muted`, `--line`, `--control-line`, `--accent`, `--accent-soft`, `--hover`, `--focus`, `--danger`, `--radius`, `--radius-panel`, `--surface-shadow`).
- No new gradients, glows, glass effects, sparkle icons or decorative statistics. A number is shown only if it links to, or describes, the list it counts.
- No schema, migration, authorization-policy or mutation-logic changes. Server actions change only their `revalidatePath` targets.
- The app is not in production. Old routes are deleted; add no redirects.
- One new dependency: `@radix-ui/react-dropdown-menu`.
- Run every command from the worktree root after `export WORKTREE_PG_BIN=/opt/homebrew/opt/postgresql@16/bin`. Tests: `pnpm worktree test <file>` (one suite at a time; the database is shared). Full suite: `pnpm worktree test`.
- Synthetic data only.
- Every commit message ends with a blank line, then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

| File | Responsibility |
| --- | --- |
| `lib/workspace/shell-identity.ts` (new) | `ShellIdentity` type and `loadShellIdentity(memberId)`; server only |
| `lib/workspace/command-search.ts` (new) | `SearchResult` type and `searchWorkspace(actorId, query)` over scoped services |
| `app/api/search/route.ts` (new) | POST, origin-checked, returns `{ results }` |
| `app/components/navigation-model.ts` (new) | Pure: `buildNavigation`, `activeHref`, `commandDestinations`, `breadcrumbsFor` |
| `app/components/url-params.ts` (new) | Pure: `withParams(search, changes)` |
| `app/components/command-menu.tsx` (new) | ⌘K dialog (client) |
| `app/components/command-model.ts` (new) | Pure: `filterDestinations`, `moveIndex` |
| `app/components/account-menu.tsx` (new) | Radix dropdown: settings link and theme (client) |
| `app/components/app-shell.tsx` (rewrite) | Shell composition, sidebar, breadcrumbs |
| `app/components/theme-selector.tsx` (modify) | Export `useThemePreference` |
| `app/components/filter-form.tsx` (modify) | `live` mode: immediate URL filters and the `/` shortcut |
| `app/components/data-table.tsx` (new) | Keyboard rows, row activation, peek links (client) |
| `app/components/peek-panel.tsx` (new) | Right-side record peek (client) |
| `app/components/workspace-record.tsx` (modify) | Record layout A: badges, tabs, record-management rail section |
| `app/components/more-actions.tsx` (new) | `<details>` disclosure for destructive row actions |
| `app/workspace-structure.css` (new) | Styles for the new structure only |
| `app/people/**` (moved from `app/members/**`) | People table, person record, positions |
| `app/admin/access/**` (moved from `app/admin/teams/**`) | Vertical access matrix |
| `docs/ui-overhaul-phase1.md` (new) | Phase record: verification results and screenshots |

---

### Task 0: Rebuild the claude demo database and confirm the baseline

**Files:** none (environment only).

- [ ] **Step 1: Confirm the safety marker before touching anything**

```bash
export WORKTREE_PG_BIN=/opt/homebrew/opt/postgresql@16/bin
ROOT="$HOME/.local/share/boilerblockchain-worktrees/claude"
pnpm worktree:db start || true
"$WORKTREE_PG_BIN/psql" -X -h "$ROOT" -p 55485 -d bum_stage2_demo -Atc \
  "select purpose from bum_demo_safety.marker; select name from bum_demo_safety.profile;"
```

Expected: `BUM synthetic Stage 2 demo only` and `claude`. Stop if either is missing.

- [ ] **Step 2: Drop the provisional schema (the safety schema is kept)**

```bash
"$WORKTREE_PG_BIN/psql" -X -h "$ROOT" -p 55485 -d bum_stage2_demo -v ON_ERROR_STOP=1 -c \
  "DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION bum_stage2_demo;"
```

- [ ] **Step 3: Migrate and seed**

Run: `pnpm worktree setup`
Expected: migrations apply to demo (test is already current) and the Stage 2 seed completes without error.

- [ ] **Step 4: Baseline the suite**

Run: `pnpm worktree test`
Expected: `51 passed (51)` files, `295 passed (295)` tests. Record the numbers for the phase record. No commit.

---

### Task 1: Move `/members` → `/people` and `/admin/teams` → `/admin/access`

**Files:**
- Move: `app/members/` → `app/people/`, `app/admin/teams/` → `app/admin/access/`
- Modify: every file under `app lib tests` that refers to those paths (`app/progression-actions.ts`, `app/page.tsx`, `app/settings/page.tsx`, `app/admin/access-review/*`, `app/admin/positions/*`, `app/teams/[teamId]/*`, `app/components/app-shell.tsx`, `app/components/ui.tsx`, `app/api/admin/team-memberships/route.ts`, `tests/progression-surfaces.test.ts`, `tests/ui-navigation.test.ts`, `tests/team-report.test.ts`, `tests/team-admin.test.ts`, `tests/workspace-ui.test.ts`)
- Test: `tests/route-map.test.ts` (new)

**Interfaces:**
- Produces: routes `/people`, `/people/[memberId]`, `/people/positions`, `/people/positions/[positionId]`, `/admin/access`, `/admin/access/report` (deleted in Task 6). Import paths `@/app/people/...` and `@/app/admin/access/...`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/route-map.test.ts
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Phase 1 route map", () => {
  it("serves people and access routes only at their new paths", () => {
    for (const removed of ["app/members", "app/admin/teams"]) {
      expect(existsSync(removed), removed).toBe(false);
    }
    for (const added of [
      "app/people/page.tsx",
      "app/people/[memberId]/page.tsx",
      "app/people/positions/page.tsx",
      "app/people/positions/[positionId]/page.tsx",
      "app/admin/access/page.tsx",
    ]) {
      expect(existsSync(added), added).toBe(true);
    }
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm worktree test tests/route-map.test.ts`
Expected: FAIL on `app/members`.

- [ ] **Step 3: Move the directories and rewrite references**

```bash
git mv app/members app/people
git mv app/admin/teams app/admin/access
grep -rlE "app/members/|app/admin/teams/|[\"'\`]/members([/?\"'\`\$]|$)|[\"'\`]/admin/teams([/?\"'\`\$]|$)" app lib tests \
  | xargs perl -pi -e '
      s#app/members/#app/people/#g;
      s#app/admin/teams/#app/admin/access/#g;
      s#(?<=["\x27`])/members(?=[/?"\x27`\$]|$)#/people#g;
      s#(?<=["\x27`])/admin/teams(?=[/?"\x27`\$]|$)#/admin/access#g;'
grep -rnE "[\"'\`]/members|/admin/teams|app/members" app lib tests || echo "clean"
```

Expected final line: `clean`.

- [ ] **Step 4: Fix the copy that named the old area**

In `app/people/error.tsx`, `app/people/[memberId]/error.tsx`, `app/people/positions/error.tsx` and `app/people/positions/[positionId]/error.tsx`, change the `title` from "Members unavailable" / "Member unavailable" to "People unavailable" / "Person unavailable", and `backLabel` "Back to Overview" to "Back to Home". Leave position titles unchanged.

- [ ] **Step 5: Run the affected suites**

Run each: `pnpm worktree test tests/route-map.test.ts`, `tests/progression-surfaces.test.ts`, `tests/team-report.test.ts`, `tests/team-admin.test.ts`, `tests/workspace-ui.test.ts`, `tests/ui-navigation.test.ts`. Then `pnpm typecheck`.
Expected: all PASS (the moves are mechanical; the assertions were rewritten by Step 3).

- [ ] **Step 6: Commit**

```bash
git add -A app tests
git commit -m "Move members to /people and team access to /admin/access

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Shell identity service

**Files:**
- Create: `lib/workspace/shell-identity.ts`
- Modify: `app/layout.tsx` (identity block), `app/components/app-shell.tsx` (type import only)
- Test: `tests/shell-identity.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type ShellIdentity = {
    name: string;
    permission: "administrator" | "leadership" | "member";
    admin: boolean; crm: boolean; board: boolean;
    teams: { id: string; name: string; role: "lead" | "member" }[];
    projects: { id: string; name: string; role: "lead" | "contributor" | "viewer" }[];
  };
  export async function loadShellIdentity(memberId: string): Promise<ShellIdentity | null>;
  ```

- [ ] **Step 1: Write the failing test**

```ts
// tests/shell-identity.test.ts
import { db } from "@/db/client";
import { member, person } from "@/db/schema";
import { OPERATIONS_TEAM_SLUG } from "@/lib/authz/board";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { loadShellIdentity } from "@/lib/workspace/shell-identity";
import { archiveProject, saveProject, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

async function addMember(name: string, permission: "administrator" | "leadership" | "member") {
  const [created] = await db.insert(person).values({ kind: "member" }).returning();
  if (!created) throw new Error("fixture");
  await db.insert(member).values({ personId: created.id, displayName: name, orgPermission: permission });
  return created.id;
}

describe("shell identity", () => {
  let admin: string;
  let newcomer: string;
  let operator: string;
  let research: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Synthetic admin", "administrator");
    newcomer = await addMember("Synthetic newcomer", "member");
    operator = await addMember("Synthetic operator", "member");
    research = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    const operations = await saveTeam(admin, {
      name: "Operations / Partnerships",
      slug: OPERATIONS_TEAM_SLUG,
      description: "",
    });
    await setTeamAccess(admin, operator, operations, "member");
    await setTeamAccess(admin, operator, research, "lead");
  });

  it("gives a new member only member capabilities", async () => {
    expect(await loadShellIdentity(newcomer)).toEqual({
      name: "Synthetic newcomer",
      permission: "member",
      admin: false,
      crm: false,
      board: false,
      teams: [],
      projects: [],
    });
  });

  it("derives CRM and board access from Operations membership and lists verticals by name", async () => {
    const identity = await loadShellIdentity(operator);
    expect(identity).toMatchObject({ admin: false, crm: true, board: true });
    expect(identity?.teams.map((entry) => [entry.name, entry.role])).toEqual([
      ["Operations / Partnerships", "member"],
      ["Research", "lead"],
    ]);
  });

  it("lists only unarchived projects the member belongs to", async () => {
    const input = { description: "", teamId: research, type: "research", status: "active", dueDate: "" };
    const mine = await saveProject(admin, { ...input, name: "Synthetic mine" });
    const archived = await saveProject(admin, { ...input, name: "Synthetic archived" });
    await saveProject(admin, { ...input, name: "Synthetic other" });
    await setProjectMember(admin, mine, newcomer, "contributor");
    await setProjectMember(admin, archived, newcomer, "lead");
    await archiveProject(admin, archived);
    const identity = await loadShellIdentity(newcomer);
    expect(identity?.projects).toEqual([{ id: mine, name: "Synthetic mine", role: "contributor" }]);
  });

  it("returns null for archived or missing members and flags administrators", async () => {
    expect((await loadShellIdentity(admin))?.admin).toBe(true);
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, newcomer));
    expect(await loadShellIdentity(newcomer)).toBeNull();
    expect(await loadShellIdentity("00000000-0000-4000-8000-000000000099")).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm worktree test tests/shell-identity.test.ts`
Expected: FAIL, cannot resolve `@/lib/workspace/shell-identity`.

- [ ] **Step 3: Implement**

```ts
// lib/workspace/shell-identity.ts
import { db } from "@/db/client";
import { member, team, teamMembership } from "@/db/schema";
import { isBoardReader } from "@/lib/authz/board";
import { authorizeCrm, canManageMembers, resolvePrincipal } from "@/lib/authz/policy";
import { listProjects } from "@/lib/workspace/service";
import { asc, eq } from "drizzle-orm";

export type ShellIdentity = {
  name: string;
  permission: "administrator" | "leadership" | "member";
  admin: boolean;
  crm: boolean;
  board: boolean;
  teams: { id: string; name: string; role: "lead" | "member" }[];
  projects: { id: string; name: string; role: "lead" | "contributor" | "viewer" }[];
};

/**
 * What the shell may show, resolved on the server through the shared policies. The sidebar is a
 * convenience: every page still authorizes its own reads.
 */
export async function loadShellIdentity(memberId: string): Promise<ShellIdentity | null> {
  const principal = await resolvePrincipal(memberId);
  if (!principal) return null;
  const [[profile], teams, crm, board, projects] = await Promise.all([
    db
      .select({ name: member.displayName })
      .from(member)
      .where(eq(member.personId, principal.memberId)),
    db
      .select({ id: team.id, name: team.name, role: teamMembership.role })
      .from(teamMembership)
      .innerJoin(team, eq(team.id, teamMembership.teamId))
      .where(eq(teamMembership.memberId, principal.memberId))
      .orderBy(asc(team.name)),
    authorizeCrm(principal.memberId, "read"),
    isBoardReader(principal.memberId),
    listProjects(principal.memberId),
  ]);
  return {
    name: profile?.name ?? "Member",
    permission: principal.orgPermission,
    admin: canManageMembers(principal),
    crm,
    board,
    teams,
    projects: projects.flatMap((entry) =>
      entry.role ? [{ id: entry.id, name: entry.name, role: entry.role }] : [],
    ),
  };
}
```

- [ ] **Step 4: Use it in the layout**

In `app/layout.tsx`, delete the `member, team, teamMembership` schema imports and the `authorizeCrm, canManageMembers, resolvePrincipal` import. Add `import { loadShellIdentity } from "@/lib/workspace/shell-identity";`. Replace the `let identity … if (session) { … }` block with:

```ts
  const identity = session ? await loadShellIdentity(session.memberId) : null;
```

Keep the wallet query and the rest of the layout unchanged. In `app/components/app-shell.tsx`, delete the local `ShellIdentity` type and add `import type { ShellIdentity } from "@/lib/workspace/shell-identity";` plus `export type { ShellIdentity };`, so the existing test import keeps working.

- [ ] **Step 5: Run the tests and typecheck**

Run: `pnpm worktree test tests/shell-identity.test.ts` → PASS (4 tests). `pnpm worktree test tests/ui-navigation.test.ts` → PASS. `pnpm typecheck` → no output.

- [ ] **Step 6: Commit**

```bash
git add lib/workspace/shell-identity.ts tests/shell-identity.test.ts app/layout.tsx app/components/app-shell.tsx
git commit -m "Resolve shell capabilities in a shared identity service

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Navigation model, sidebar, breadcrumbs and account menu

**Files:**
- Create: `app/components/navigation-model.ts`, `app/components/account-menu.tsx`, `app/workspace-structure.css`
- Modify: `app/components/app-shell.tsx` (rewrite `Navigation`, `Breadcrumbs` and the topbar), `app/components/theme-selector.tsx`, `app/layout.tsx` (import the CSS), `package.json`, `pnpm-lock.yaml`
- Test: `tests/ui-navigation.test.ts` (rewrite)

**Interfaces:**
- Consumes: `ShellIdentity` (Task 2).
- Produces:
  ```ts
  export type IconName = "home" | "work" | "people" | "organizations" | "deals" | "projects" | "meetings" | "verticals" | "calendar" | "documents" | "admin" | "settings" | "pinned";
  export type NavItem = { href: string; label: string; icon: IconName; match: string[]; exact?: boolean };
  export type NavSection = { id: string; heading?: string; items: NavItem[] };
  export function buildNavigation(identity: ShellIdentity): { sections: NavSection[]; footer: NavItem[] };
  export function activeHref(navigation: ReturnType<typeof buildNavigation>, path: string): string | null;
  export function commandDestinations(navigation: ReturnType<typeof buildNavigation>): { label: string; href: string }[];
  export function breadcrumbsFor(path: string): { name: string; href?: string }[];
  export function useThemePreference(): ThemePreference; // theme-selector.tsx
  ```

- [ ] **Step 1: Add the dependency**

Run: `pnpm add @radix-ui/react-dropdown-menu@^2.1.16`
Expected: `package.json` and `pnpm-lock.yaml` updated.

- [ ] **Step 2: Write the failing tests**

Replace `tests/ui-navigation.test.ts` entirely:

```ts
import { AppShell } from "@/app/components/app-shell";
import {
  activeHref,
  breadcrumbsFor,
  buildNavigation,
  commandDestinations,
} from "@/app/components/navigation-model";
import type { ShellIdentity } from "@/lib/workspace/shell-identity";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.path,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(() => {
  navigation.path = "/";
});

const newcomer: ShellIdentity = {
  name: "Synthetic newcomer",
  permission: "member",
  admin: false,
  crm: false,
  board: false,
  teams: [],
  projects: [],
};
const operator: ShellIdentity = {
  ...newcomer,
  name: "Synthetic operator",
  crm: true,
  board: true,
  teams: [{ id: "t-ops", name: "Operations / Partnerships", role: "lead" }],
  projects: [{ id: "p-portal", name: "Sponsor Portal", role: "lead" }],
};
const administrator: ShellIdentity = { ...operator, permission: "administrator", admin: true };

const render = (identity: ShellIdentity | null) =>
  renderToStaticMarkup(createElement(AppShell, { identity }, createElement("main", null, "Content")));
const hrefs = (identity: ShellIdentity) =>
  commandDestinations(buildNavigation(identity)).map((entry) => entry.href);

describe("navigation built from capabilities", () => {
  it("gives a new member the member-open destinations and nothing else", () => {
    expect(hrefs(newcomer)).toEqual([
      "/",
      "/work",
      "/people",
      "/projects",
      "/meetings",
      "/teams",
      "/calendar",
      "/documents",
      "/settings",
    ]);
    const html = render(newcomer);
    expect(html).not.toContain("My projects");
    expect(html).toContain("All verticals");
    expect(html).not.toContain('href="/crm');
    expect(html).not.toContain('href="/admin');
  });

  it("adds CRM destinations, pinned projects and verticals for an Operations project lead", () => {
    expect(hrefs(operator)).toEqual([
      "/",
      "/work",
      "/people",
      "/crm",
      "/crm/pipeline",
      "/projects",
      "/meetings",
      "/projects/p-portal",
      "/teams/t-ops",
      "/teams",
      "/calendar",
      "/documents",
      "/settings",
    ]);
    const html = render(operator);
    expect(html).toContain("Organizations");
    expect(html).toContain("Deals");
    expect(html).toContain("My projects");
    expect(html).not.toContain("Relationships");
  });

  it("shows Admin only to administrators", () => {
    expect(hrefs(administrator)).toContain("/admin/access");
    expect(hrefs(operator)).not.toContain("/admin/access");
  });

  it("marks exactly one destination active, preferring the most specific", () => {
    const nav = buildNavigation(administrator);
    expect(activeHref(nav, "/")).toBe("/");
    expect(activeHref(nav, "/crm/pipeline")).toBe("/crm/pipeline");
    expect(activeHref(nav, "/crm/opportunities/x")).toBe("/crm/pipeline");
    expect(activeHref(nav, "/crm/org-1")).toBe("/crm");
    expect(activeHref(nav, "/projects/p-portal")).toBe("/projects/p-portal");
    expect(activeHref(nav, "/projects/other")).toBe("/projects");
    expect(activeHref(nav, "/people/positions/x")).toBe("/people");
    expect(activeHref(nav, "/admin/positions")).toBe("/admin/access");
    navigation.path = "/crm/pipeline";
    const active = render(administrator).match(/<a[^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(active).toHaveLength(1);
    expect(active[0]).toContain('href="/crm/pipeline"');
  });

  it("uses a distinct icon for every primary destination", () => {
    const { sections, footer } = buildNavigation(administrator);
    const icons = [...sections.flatMap((section) => section.items), ...footer]
      .filter((item) => item.icon !== "pinned")
      .map((item) => item.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("names breadcrumbs after the new areas", () => {
    expect(breadcrumbsFor("/people/abc")).toEqual([{ name: "People", href: "/people" }, { name: "Person" }]);
    expect(breadcrumbsFor("/crm/pipeline")).toEqual([{ name: "Deals" }]);
    expect(breadcrumbsFor("/crm/opportunities/x")).toEqual([
      { name: "Deals", href: "/crm/pipeline" },
      { name: "Deal" },
    ]);
    expect(breadcrumbsFor("/admin/positions")).toEqual([
      { name: "Admin", href: "/admin/access" },
      { name: "Positions" },
    ]);
    expect(breadcrumbsFor("/")).toEqual([{ name: "Home" }]);
  });

  it("moves the theme into the account menu and keeps the search entry point", () => {
    const html = render(newcomer);
    expect(html).toContain("Search or jump to");
    expect(html).toContain("Account menu for Synthetic newcomer");
    expect(html).not.toContain('aria-label="Theme"');
  });

  it("does not render an authenticated shell without an active identity", () => {
    expect(render(null)).toBe("<main>Content</main>");
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `pnpm worktree test tests/ui-navigation.test.ts`
Expected: FAIL, cannot resolve `@/app/components/navigation-model`.

- [ ] **Step 4: Implement the navigation model**

```ts
// app/components/navigation-model.ts
import type { ShellIdentity } from "@/lib/workspace/shell-identity";

export type IconName =
  | "home" | "work" | "people" | "organizations" | "deals" | "projects" | "meetings"
  | "verticals" | "calendar" | "documents" | "admin" | "settings" | "pinned";
export type NavItem = { href: string; label: string; icon: IconName; match: string[]; exact?: boolean };
export type NavSection = { id: string; heading?: string; items: NavItem[] };
export type Navigation = { sections: NavSection[]; footer: NavItem[] };

const item = (href: string, label: string, icon: IconName, match: string[] = [href]): NavItem => ({
  href,
  label,
  icon,
  match,
});

/** Destinations appear only for capabilities the server resolved; pages still authorize. */
export function buildNavigation(identity: ShellIdentity): Navigation {
  const sections: NavSection[] = [
    {
      id: "personal",
      items: [{ ...item("/", "Home", "home"), exact: true }, item("/work", "My Work", "work")],
    },
    {
      id: "records",
      heading: "Records",
      items: [
        item("/people", "People", "people"),
        ...(identity.crm
          ? [
              item("/crm", "Organizations", "organizations"),
              item("/crm/pipeline", "Deals", "deals", ["/crm/pipeline", "/crm/opportunities"]),
            ]
          : []),
        item("/projects", "Projects", "projects"),
        item("/meetings", "Meetings", "meetings"),
      ],
    },
  ];
  if (identity.projects.length) {
    sections.push({
      id: "my-projects",
      heading: "My projects",
      items: identity.projects.map((entry) => item(`/projects/${entry.id}`, entry.name, "pinned")),
    });
  }
  sections.push(
    {
      id: "my-verticals",
      heading: "My verticals",
      items: [
        ...identity.teams.map((entry) => item(`/teams/${entry.id}`, entry.name, "pinned")),
        item("/teams", "All verticals", "verticals"),
      ],
    },
    {
      id: "workspace",
      heading: "Workspace",
      items: [item("/calendar", "Calendar", "calendar"), item("/documents", "Documents", "documents")],
    },
  );
  const footer = [
    ...(identity.admin ? [item("/admin/access", "Admin", "admin", ["/admin"])] : []),
    item("/settings", "Settings", "settings"),
  ];
  return { sections, footer };
}

const allItems = (navigation: Navigation) => [
  ...navigation.sections.flatMap((section) => section.items),
  ...navigation.footer,
];

/** The one active destination: the longest matching prefix wins. */
export function activeHref(navigation: Navigation, path: string): string | null {
  let best: { href: string; length: number } | null = null;
  for (const entry of allItems(navigation)) {
    for (const prefix of entry.match) {
      const matches = entry.exact
        ? path === prefix
        : path === prefix || path.startsWith(`${prefix}/`);
      if (matches && (!best || prefix.length > best.length)) best = { href: entry.href, length: prefix.length };
    }
  }
  return best?.href ?? null;
}

export function commandDestinations(navigation: Navigation) {
  return allItems(navigation).map(({ label, href }) => ({ label, href }));
}

type Crumb = { name: string; href?: string };
const AREAS: { path: string; name: string; record: string; href?: string }[] = [
  { path: "/work", name: "My Work", record: "Task" },
  { path: "/people/positions", name: "Positions", record: "Position" },
  { path: "/people", name: "People", record: "Person" },
  { path: "/teams", name: "Verticals", record: "Vertical" },
  { path: "/projects", name: "Projects", record: "Project" },
  { path: "/calendar", name: "Calendar", record: "Event" },
  { path: "/meetings", name: "Meetings", record: "Meeting" },
  { path: "/documents", name: "Documents", record: "Document" },
  { path: "/crm/pipeline", name: "Deals", record: "Deal" },
  { path: "/crm/opportunities", name: "Deals", record: "Deal", href: "/crm/pipeline" },
  { path: "/crm", name: "Organizations", record: "Organization" },
];
const ADMIN: Record<string, string> = {
  "/admin/access": "Access",
  "/admin/positions": "Positions",
  "/admin/access-review": "Access review",
};

export function breadcrumbsFor(path: string): Crumb[] {
  if (path.startsWith("/admin")) {
    const section = Object.keys(ADMIN).find((key) => path === key || path.startsWith(`${key}/`));
    return [{ name: "Admin", href: "/admin/access" }, { name: section ? ADMIN[section] ?? "Admin" : "Admin" }];
  }
  const area = AREAS.find((entry) => path === entry.path || path.startsWith(`${entry.path}/`));
  if (!area) return [{ name: path === "/settings" ? "Settings" : "Home" }];
  if (path === area.path && !area.href) return [{ name: area.name }];
  return [{ name: area.name, href: area.href ?? area.path }, { name: area.record }];
}
```

- [ ] **Step 5: Export the theme hook**

In `app/components/theme-selector.tsx`, add above `ThemeSelector` and use it inside:

```tsx
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerSnapshot);
}
```

Replace the `useSyncExternalStore(...)` call in `ThemeSelector` with `useThemePreference()`. Settings and the login page keep using `ThemeSelector`.

- [ ] **Step 6: Implement the account menu**

```tsx
// app/components/account-menu.tsx
"use client";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { CheckIcon, DotsHorizontalIcon, GearIcon } from "@radix-ui/react-icons";
import { type ThemePreference, setThemePreference } from "@/lib/theme";
import Link from "next/link";
import { useThemePreference } from "./theme-selector";
import { Avatar } from "./ui";

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function AccountMenu({
  name,
  permission,
  onNavigate,
}: { name: string; permission: string; onNavigate?: () => void }) {
  const theme = useThemePreference();
  return (
    <Menu.Root>
      <Menu.Trigger className="sidebar-person account-menu-trigger" aria-label={`Account menu for ${name}`}>
        <Avatar name={name} />
        <span>
          {name}
          <small>{permission}</small>
        </span>
        <DotsHorizontalIcon aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="account-menu" side="top" align="start" sideOffset={6}>
          <Menu.Item asChild className="account-menu-item">
            <Link href="/settings" onClick={onNavigate}>
              <GearIcon aria-hidden="true" />
              Account settings
            </Link>
          </Menu.Item>
          <Menu.Separator className="account-menu-separator" />
          <Menu.Label className="account-menu-label">Theme</Menu.Label>
          <Menu.RadioGroup
            value={theme}
            onValueChange={(value) => setThemePreference(value as ThemePreference)}
          >
            {THEMES.map((option) => (
              <Menu.RadioItem key={option.value} value={option.value} className="account-menu-item">
                <Menu.ItemIndicator className="account-menu-indicator">
                  <CheckIcon aria-hidden="true" />
                </Menu.ItemIndicator>
                {option.label}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
```

- [ ] **Step 7: Rewrite the shell**

Replace `app/components/app-shell.tsx` with the version below. The command menu is wired in Task 4, so for now `onSearch` opens nothing. Task 4 replaces the `searchOpen` placeholder.

```tsx
"use client";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BackpackIcon,
  CalendarIcon,
  ChatBubbleIcon,
  CheckCircledIcon,
  ChevronRightIcon,
  Cross2Icon,
  CubeIcon,
  FileTextIcon,
  GearIcon,
  HamburgerMenuIcon,
  HomeIcon,
  IdCardIcon,
  LayersIcon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  TargetIcon,
  ViewVerticalIcon,
} from "@radix-ui/react-icons";
import type { ShellIdentity } from "@/lib/workspace/shell-identity";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { AccountMenu } from "./account-menu";
import {
  type IconName,
  type Navigation as NavigationModel,
  activeHref,
  breadcrumbsFor,
  buildNavigation,
} from "./navigation-model";

export type { ShellIdentity };

const ICONS: Record<Exclude<IconName, "pinned">, ReactNode> = {
  home: <HomeIcon />,
  work: <CheckCircledIcon />,
  people: <IdCardIcon />,
  organizations: <CubeIcon />,
  deals: <TargetIcon />,
  projects: <BackpackIcon />,
  meetings: <ChatBubbleIcon />,
  verticals: <LayersIcon />,
  calendar: <CalendarIcon />,
  documents: <FileTextIcon />,
  admin: <LockClosedIcon />,
  settings: <GearIcon />,
};

function Sidebar({
  identity,
  model,
  active,
  onSearch,
  close,
}: {
  identity: ShellIdentity;
  model: NavigationModel;
  active: string | null;
  onSearch: () => void;
  close?: () => void;
}) {
  const link = (entry: NavigationModel["footer"][number]) => (
    <Link
      key={entry.href}
      className={`sidebar-link${entry.icon === "pinned" ? " sidebar-pinned" : ""}`}
      href={entry.href}
      title={entry.label}
      aria-current={active === entry.href ? "page" : undefined}
      onClick={close}
    >
      {entry.icon === "pinned" ? <span className="nav-pinned-dot" aria-hidden="true" /> : ICONS[entry.icon]}
      <span>{entry.label}</span>
    </Link>
  );
  return (
    <>
      <Link className="organization-mark" href="/" onClick={close} aria-label="BoilerBlockchain Workspace">
        <span className="brand-monogram">
          <Image src="/boiler-blockchain.webp" alt="" width={36} height={36} priority unoptimized />
        </span>
        <span>
          BoilerBlockchain<small>Workspace</small>
        </span>
      </Link>
      <button className="command-trigger" type="button" onClick={onSearch}>
        <MagnifyingGlassIcon aria-hidden="true" />
        <span>Search or jump to…</span>
        <kbd aria-hidden="true">⌘K</kbd>
      </button>
      <nav aria-label="Main navigation">
        {model.sections.map((section) => (
          <div className="nav-group" key={section.id}>
            {section.heading ? <p className="nav-heading">{section.heading}</p> : null}
            {section.items.map(link)}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        {model.footer.map(link)}
        <AccountMenu name={identity.name} permission={identity.permission} onNavigate={close} />
      </div>
    </>
  );
}

function Breadcrumbs({ path }: { path: string }) {
  const crumbs = breadcrumbsFor(path);
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((crumb, index) => (
          <li key={crumb.name}>
            {index > 0 ? <ChevronRightIcon aria-hidden="true" /> : null}
            {crumb.href ? <Link href={crumb.href}>{crumb.name}</Link> : <span aria-current="page">{crumb.name}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function AppShell({ identity, children }: { identity: ShellIdentity | null; children?: ReactNode }) {
  const path = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [, setSearchOpen] = useState(false);
  if (!identity || path === "/login" || path === "/access-request") return children;
  const model = buildNavigation(identity);
  const active = activeHref(model, path);
  const openSearch = () => {
    setOpen(false);
    setSearchOpen(true);
  };
  return (
    <div
      className={`app-frame${collapsed ? " sidebar-collapsed" : ""}`}
      data-view={path === "/" ? "overview" : path.split("/")[1]}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="app-sidebar">
        <Sidebar identity={identity} model={model} active={active} onSearch={openSearch} />
      </aside>
      <div className="app-body">
        <header className="app-topbar">
          <button
            className="icon-button sidebar-toggle"
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <ViewVerticalIcon aria-hidden="true" />
          </button>
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger asChild>
              <button className="icon-button mobile-nav-trigger" type="button" aria-label="Open navigation">
                <HamburgerMenuIcon />
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="drawer-overlay" />
              <Dialog.Content className="mobile-sidebar">
                <Dialog.Title className="sr-only">Workspace navigation</Dialog.Title>
                <Dialog.Description className="sr-only">
                  Navigate your authorized BoilerBlockchain workspaces.
                </Dialog.Description>
                <Dialog.Close asChild>
                  <button className="icon-button drawer-close" type="button" aria-label="Close navigation">
                    <Cross2Icon />
                  </button>
                </Dialog.Close>
                <Sidebar
                  identity={identity}
                  model={model}
                  active={active}
                  onSearch={openSearch}
                  close={() => setOpen(false)}
                />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <Breadcrumbs path={path} />
        </header>
        {children}
      </div>
    </div>
  );
}
```

Before replacing the file, read the existing tail of `app-shell.tsx` after `</header>`. If anything other than `{children}` and the closing tags sits there (for example a `main` wrapper with `id="main-content"`), keep it exactly.

- [ ] **Step 8: Add the structure stylesheet**

Create `app/workspace-structure.css` and import it in `app/layout.tsx` directly after `import "./workspace-design.css";`:

```css
/* Structure for the UI overhaul. Existing tokens only; no new colors, fonts or radii. */
.command-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 30px;
  margin: 4px 0 10px;
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-raised);
  color: var(--muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.command-trigger:hover { background: var(--hover); }
.command-trigger span { flex: 1; text-align: left; }
.command-trigger kbd,
.command-kbd {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 0 4px;
  border: 1px solid var(--line);
  border-radius: 4px;
}
.sidebar-collapsed .command-trigger span,
.sidebar-collapsed .command-trigger kbd { display: none; }
.nav-pinned-dot {
  width: 6px;
  height: 6px;
  margin: 0 4px;
  border-radius: 50%;
  background: var(--accent);
  flex: none;
}
.sidebar-pinned span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-menu-trigger {
  width: 100%;
  border: 0;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.account-menu-trigger > svg { margin-left: auto; color: var(--muted); }
.account-menu {
  min-width: 200px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-raised);
  box-shadow: var(--surface-shadow);
  z-index: 45;
}
.account-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  padding: 5px 8px 5px 26px;
  position: relative;
  border-radius: calc(var(--radius) - 2px);
  color: var(--ink);
  font-size: 12px;
  text-decoration: none;
  outline: none;
  cursor: pointer;
}
.account-menu-item > svg { position: absolute; left: 8px; }
.account-menu-item[data-highlighted] { background: var(--hover); }
.account-menu-indicator { position: absolute; left: 8px; display: inline-flex; }
.account-menu-label { padding: 6px 8px 2px; color: var(--muted); font-size: 11px; }
.account-menu-separator { height: 1px; margin: 4px; background: var(--line); }
```

- [ ] **Step 9: Run the tests**

Run: `pnpm worktree test tests/ui-navigation.test.ts` → PASS (8 tests). `pnpm typecheck` → no output. `pnpm lint` → no errors (run `pnpm lint:fix` for formatting, then re-run `pnpm lint`).

- [ ] **Step 10: Commit**

```bash
git add package.json pnpm-lock.yaml app/components app/layout.tsx app/workspace-structure.css tests/ui-navigation.test.ts
git commit -m "Build the sidebar from capabilities with an account menu

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Command menu (⌘K) and scoped search

**Files:**
- Create: `lib/workspace/command-search.ts`, `app/api/search/route.ts`, `app/components/command-model.ts`, `app/components/command-menu.tsx`
- Modify: `app/components/app-shell.tsx` (wire the menu), `app/workspace-structure.css` (append)
- Test: `tests/command-search.test.ts`

**Interfaces:**
- Consumes: `commandDestinations` (Task 3).
- Produces:
  ```ts
  export type SearchResult = { kind: "person" | "project" | "meeting" | "organization" | "deal"; id: string; label: string; href: string; detail?: string };
  export async function searchWorkspace(actorId: string, query: string): Promise<SearchResult[]>;
  export function filterDestinations(destinations: { label: string; href: string }[], query: string): { label: string; href: string }[];
  export function moveIndex(current: number, delta: number, length: number): number;
  export function CommandMenu(props: { open: boolean; onOpenChange: (open: boolean) => void; destinations: { label: string; href: string }[] }): JSX.Element;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// tests/command-search.test.ts
import { POST } from "@/app/api/search/route";
import { filterDestinations, moveIndex } from "@/app/components/command-model";
import { db } from "@/db/client";
import { member, person } from "@/db/schema";
import { OPERATIONS_TEAM_SLUG } from "@/lib/authz/board";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { createOpportunity, createOrganization } from "@/lib/crm/service";
import { saveBoardMeeting } from "@/lib/meetings/service";
import { searchWorkspace } from "@/lib/workspace/command-search";
import { saveProject, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const auth = vi.hoisted(() => ({ actor: "" as string | null }));
vi.mock("@/lib/authz/guards", async (original) => ({
  ...(await original<typeof import("@/lib/authz/guards")>()),
  requireApiPrincipal: async () =>
    auth.actor
      ? { principal: { memberId: auth.actor, orgPermission: "member" } }
      : { response: Response.json({ code: "unauthorized" }, { status: 401 }) },
}));

async function addMember(name: string, permission: "administrator" | "leadership" | "member") {
  const [created] = await db.insert(person).values({ kind: "member" }).returning();
  if (!created) throw new Error("fixture");
  await db.insert(member).values({ personId: created.id, displayName: name, orgPermission: permission });
  return created.id;
}

describe("command search", () => {
  let admin: string;
  let plain: string;
  let operator: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Synthetic Zephyr admin", "administrator");
    plain = await addMember("Synthetic Zephyr plain", "member");
    operator = await addMember("Synthetic operator", "member");
    const operations = await saveTeam(admin, {
      name: "Operations / Partnerships",
      slug: OPERATIONS_TEAM_SLUG,
      description: "",
    });
    await setTeamAccess(admin, operator, operations, "lead");
    const projectId = await saveProject(admin, {
      name: "Zephyr hidden project",
      description: "",
      teamId: operations,
      type: "operations",
      status: "active",
      dueDate: "",
    });
    await setProjectMember(admin, projectId, operator, "contributor");
    await saveBoardMeeting(admin, {
      title: "Zephyr board secret",
      heldAt: new Date().toISOString(),
      agenda: "",
      notes: "",
      status: "held",
      minutesUrl: "",
      minutesSectionUrl: "",
    });
    const organizationId = await createOrganization(operator, { name: "Zephyr Labs" });
    await createOpportunity(operator, { organizationId, title: "Zephyr sponsorship" });
  });

  it("returns only records the actor can read", async () => {
    const plainKinds = (await searchWorkspace(plain, "zephyr")).map((entry) => entry.kind);
    expect(plainKinds).toEqual(["person", "person"]);
    const operatorResults = await searchWorkspace(operator, "zephyr");
    expect(operatorResults.map((entry) => entry.label)).toEqual(
      expect.arrayContaining([
        "Zephyr hidden project",
        "Zephyr board secret",
        "Zephyr Labs",
        "Zephyr sponsorship",
      ]),
    );
  });

  it("ignores queries shorter than two characters and links each result to its record", async () => {
    expect(await searchWorkspace(operator, " z ")).toEqual([]);
    for (const entry of await searchWorkspace(operator, "zephyr")) {
      expect(entry.href).toMatch(/^\/(people|projects|meetings|crm|crm\/opportunities)\/[0-9a-f-]{36}$/);
    }
  });

  it("serves search over an authenticated, origin-checked POST", async () => {
    auth.actor = null;
    const denied = await POST(
      new Request("http://127.0.0.1:3004/api/search", {
        method: "POST",
        headers: { origin: "http://127.0.0.1:3004", "content-type": "application/json" },
        body: JSON.stringify({ q: "zephyr" }),
      }),
    );
    expect(denied.status).toBe(401);
    auth.actor = plain;
    const allowed = await POST(
      new Request("http://127.0.0.1:3004/api/search", {
        method: "POST",
        headers: { origin: "http://127.0.0.1:3004", "content-type": "application/json" },
        body: JSON.stringify({ q: "zephyr" }),
      }),
    );
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as { results: { label: string }[] };
    expect(body.results.map((entry) => entry.label)).not.toContain("Zephyr board secret");
  });

  it("filters destinations and wraps keyboard movement", () => {
    const destinations = [
      { label: "Home", href: "/" },
      { label: "People", href: "/people" },
      { label: "Projects", href: "/projects" },
    ];
    expect(filterDestinations(destinations, "p").map((entry) => entry.href)).toEqual(["/people", "/projects"]);
    expect(filterDestinations(destinations, "")).toEqual(destinations);
    expect(moveIndex(0, -1, 3)).toBe(2);
    expect(moveIndex(2, 1, 3)).toBe(0);
    expect(moveIndex(0, 1, 0)).toBe(0);
  });
});
```

Before running, check the real input shapes: read `createOrganization` and `createOpportunity` in `lib/crm/service.ts` (around lines 222 and 273) and the origin rule in `lib/http/origin.ts`. Adjust only the fixture fields, the test origin or the headers so they match. Do not weaken any assertion. If the origin check needs an `APP_ORIGIN` environment value, set it in the test with `vi.stubEnv` to `http://127.0.0.1:3004`.

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm worktree test tests/command-search.test.ts`
Expected: FAIL, cannot resolve `@/app/api/search/route`.

- [ ] **Step 3: Implement the search service**

```ts
// lib/workspace/command-search.ts
import { authorizeCrm } from "@/lib/authz/policy";
import { listOrganizations, listPipeline } from "@/lib/crm/service";
import { listMembers } from "@/lib/progression/read";
import { listMeetings, listProjects } from "@/lib/workspace/service";

export type SearchResult = {
  kind: "person" | "project" | "meeting" | "organization" | "deal";
  id: string;
  label: string;
  href: string;
  detail?: string;
};

const PER_KIND = 5;

/**
 * Name search over the existing scoped services: each list is already filtered to what the actor
 * may read (board meetings to board readers, CRM to CRM readers) before any matching happens.
 */
export async function searchWorkspace(actorId: string, rawQuery: string): Promise<SearchResult[]> {
  const query = rawQuery.trim().slice(0, 80);
  if (query.length < 2) return [];
  const needle = query.toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(needle);
  const [people, projects, meetings, crm] = await Promise.all([
    listMembers(actorId, { view: "current", q: query }),
    listProjects(actorId),
    listMeetings(actorId),
    authorizeCrm(actorId, "read"),
  ]);
  const [organizations, deals] = crm
    ? await Promise.all([listOrganizations(actorId), listPipeline(actorId)])
    : [[], []];
  return [
    ...people.rows.slice(0, PER_KIND).map((row): SearchResult => ({
      kind: "person",
      id: row.id,
      label: row.displayName,
      href: `/people/${row.id}`,
    })),
    ...projects
      .filter((row) => matches(row.name))
      .slice(0, PER_KIND)
      .map((row): SearchResult => ({
        kind: "project",
        id: row.id,
        label: row.name,
        href: `/projects/${row.id}`,
        detail: row.teamName ?? undefined,
      })),
    ...meetings
      .filter((row) => matches(row.record.title))
      .slice(0, PER_KIND)
      .map((row): SearchResult => ({
        kind: "meeting",
        id: row.record.id,
        label: row.record.title,
        href: `/meetings/${row.record.id}`,
        detail: row.record.kind === "board" ? "Board meeting" : (row.teamName ?? undefined),
      })),
    ...organizations
      .filter((row) => matches(row.name))
      .slice(0, PER_KIND)
      .map((row): SearchResult => ({ kind: "organization", id: row.id, label: row.name, href: `/crm/${row.id}` })),
    ...deals
      .filter((row) => matches(row.title))
      .slice(0, PER_KIND)
      .map((row): SearchResult => ({
        kind: "deal",
        id: row.id,
        label: row.title,
        href: `/crm/opportunities/${row.id}`,
        detail: row.organizationName,
      })),
  ];
}
```

If `workspaceMeeting` has no `kind` column, typecheck fails at `row.record.kind`. In that case use `row.teamName ?? "Board meeting"` (board meetings have no team).

- [ ] **Step 4: Implement the route**

```ts
// app/api/search/route.ts
import { requireApiPrincipal } from "@/lib/authz/guards";
import { withOriginCheck } from "@/lib/http/origin";
import { searchWorkspace } from "@/lib/workspace/command-search";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { z } from "zod";

const input = z.object({ q: z.string().max(200) });

/** POST keeps typed names out of URLs and access logs. */
export const POST = withOriginCheck(async (request) => {
  const auth = await requireApiPrincipal();
  if ("response" in auth) return auth.response;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ code: "invalid_request" }, { status: 400 });
  try {
    const results = await searchWorkspace(auth.principal.memberId, parsed.data.q);
    return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return Response.json({ code: "forbidden" }, { status: 403 });
    throw error;
  }
});
```

Check `lib/http/origin.ts` for the exact `withOriginCheck` signature (see how `app/api/tasks/route.ts` uses it) and match it.

- [ ] **Step 5: Implement the pure command model**

```ts
// app/components/command-model.ts
export function filterDestinations<T extends { label: string }>(destinations: T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return destinations;
  return destinations.filter((entry) => entry.label.toLowerCase().includes(needle));
}

export function moveIndex(current: number, delta: number, length: number): number {
  if (length === 0) return 0;
  return (current + delta + length) % length;
}
```

- [ ] **Step 6: Implement the menu**

```tsx
// app/components/command-menu.tsx
"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { MagnifyingGlassIcon } from "@radix-ui/react-icons";
import type { SearchResult } from "@/lib/workspace/command-search";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { filterDestinations, moveIndex } from "./command-model";

const KIND: Record<SearchResult["kind"], string> = {
  person: "Person",
  project: "Project",
  meeting: "Meeting",
  organization: "Organization",
  deal: "Deal",
};
type Option = { key: string; label: string; href: string; detail: string };

export function CommandMenu({
  open,
  onOpenChange,
  destinations,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: { label: string; href: string }[];
}) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setStatus("idle");
    }
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    setActive(0);
    if (q.length < 2) {
      setResults([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setStatus("loading");
      try {
        const response = await fetch("/api/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ q }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Search failed: ${response.status}`);
        const body = (await response.json()) as { results: SearchResult[] };
        setResults(body.results);
        setStatus("idle");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const options: Option[] = [
    ...filterDestinations(destinations, query).map((entry) => ({
      key: `page:${entry.href}`,
      label: entry.label,
      href: entry.href,
      detail: "Go to",
    })),
    ...results.map((entry) => ({
      key: `${entry.kind}:${entry.id}`,
      label: entry.label,
      href: entry.href,
      detail: entry.detail ? `${KIND[entry.kind]} · ${entry.detail}` : KIND[entry.kind],
    })),
  ];
  const choose = (option: Option | undefined) => {
    if (!option) return;
    onOpenChange(false);
    router.push(option.href);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="command-dialog" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Search or jump to</Dialog.Title>
          <div className="command-input">
            <MagnifyingGlassIcon aria-hidden="true" />
            <input
              autoFocus
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
              aria-label="Search people, projects, meetings and pages"
              placeholder="Search people, projects, meetings…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((current) => moveIndex(current, event.key === "ArrowDown" ? 1 : -1, options.length));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  choose(options[active]);
                }
              }}
            />
            <kbd className="command-kbd" aria-hidden="true">
              Esc
            </kbd>
          </div>
          <ul className="command-list" id={listId} role="listbox" aria-label="Results">
            {options.map((option, index) => (
              <li
                key={option.key}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className="command-item"
                onMouseMove={() => setActive(index)}
                onClick={() => choose(option)}
                onKeyDown={() => undefined}
              >
                <span>{option.label}</span>
                <small>{option.detail}</small>
              </li>
            ))}
          </ul>
          <p className="command-status" aria-live="polite">
            {status === "loading"
              ? "Searching…"
              : status === "error"
                ? "Search is unavailable. Pages above still work."
                : query.trim().length >= 2 && options.length === 0
                  ? "Nothing you can access matches."
                  : ""}
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
```

Check `globals.css` for the existing dialog overlay class name (search `Dialog.Overlay className=` in `app/components/form-dialog.tsx`) and use that name in place of `dialog-overlay`.

- [ ] **Step 7: Wire it into the shell**

In `app/components/app-shell.tsx`: import `CommandMenu` and `commandDestinations`. Replace `const [, setSearchOpen] = useState(false);` with `const [searchOpen, setSearchOpen] = useState(false);`. Render, as the first child of `.app-body`:

```tsx
        <CommandMenu
          open={searchOpen}
          onOpenChange={setSearchOpen}
          destinations={commandDestinations(model)}
        />
```

Only one `CommandMenu` exists, so ⌘K toggles once even with the mobile drawer mounted.

- [ ] **Step 8: Append the styles**

```css
.command-dialog {
  position: fixed;
  top: 14vh;
  left: 50%;
  width: min(560px, calc(100vw - 24px));
  transform: translateX(-50%);
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--surface-raised);
  box-shadow: var(--surface-shadow);
  z-index: 41;
  overflow: hidden;
}
.command-input {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
}
.command-input input {
  flex: 1;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 14px;
  outline: none;
}
.command-list { max-height: 50vh; overflow-y: auto; margin: 0; padding: 4px; list-style: none; }
.command-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 10px;
  border-radius: var(--radius);
  font-size: 13px;
  cursor: pointer;
}
.command-item small { color: var(--muted); font-size: 11px; }
.command-item[aria-selected="true"] { background: var(--accent-soft); }
.command-status { margin: 0; padding: 0 14px; color: var(--muted); font-size: 12px; }
.command-status:not(:empty) { padding: 8px 14px 10px; }
```

- [ ] **Step 9: Run the tests**

Run: `pnpm worktree test tests/command-search.test.ts` → PASS (4). `pnpm worktree test tests/ui-navigation.test.ts` → PASS. `pnpm typecheck`, `pnpm lint` → clean.

- [ ] **Step 10: Commit**

```bash
git add lib/workspace/command-search.ts app/api/search app/components app/workspace-structure.css tests/command-search.test.ts
git commit -m "Add the command menu over permission-scoped search

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Table, peek and live-filter building blocks

**Files:**
- Create: `app/components/url-params.ts`, `app/components/data-table.tsx`, `app/components/peek-panel.tsx`
- Modify: `app/components/filter-form.tsx`, `app/workspace-structure.css` (append)
- Test: `tests/table-components.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function withParams(search: string, changes: Record<string, string | null>): string; // returns "?a=b" or ""
  export type TableRow = { id: string; href: string; cells: ReactNode[] };
  export function DataTable(props: { caption: string; label: string; columns: string[]; rows: TableRow[]; peek?: boolean; className?: string }): JSX.Element;
  export function PeekPanel(props: { title: string; subtitle?: string; fullHref: string; closeHref: string; children: ReactNode }): JSX.Element;
  // FilterForm gains: live?: boolean
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// tests/table-components.test.ts
import { DataTable } from "@/app/components/data-table";
import { FilterForm } from "@/app/components/filter-form";
import { withParams } from "@/app/components/url-params";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/people",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("view=leads&q=ava"),
}));

describe("table building blocks", () => {
  it("sets and clears query parameters without disturbing the rest", () => {
    expect(withParams("view=leads&q=ava", { peek: "p1" })).toBe("?view=leads&q=ava&peek=p1");
    expect(withParams("view=leads&peek=p1", { peek: null })).toBe("?view=leads");
    expect(withParams("", { q: "" })).toBe("");
  });

  it("renders rows whose first cell opens the peek and keeps one row in the tab order", () => {
    const html = renderToStaticMarkup(
      createElement(DataTable, {
        caption: "People",
        label: "People table",
        columns: ["Name", "Verticals"],
        peek: true,
        rows: [
          { id: "a", href: "/people/a", cells: ["Avery", "Research"] },
          { id: "b", href: "/people/b", cells: ["Blake", "Development"] },
        ],
      }),
    );
    expect(html).toContain('href="/people?view=leads&amp;q=ava&amp;peek=a"');
    expect(html.match(/tabindex="0"/g)?.length).toBe(2); // the scroll region and the first row
    expect(html).toContain("<caption");
  });

  it("drops the Apply button from view in live mode but keeps it for assistive technology", () => {
    const live = renderToStaticMarkup(
      createElement(FilterForm, { action: "/people", live: true }, createElement("input", { name: "q" })),
    );
    expect(live).toContain('class="button button-secondary sr-only"');
    const classic = renderToStaticMarkup(
      createElement(FilterForm, { action: "/people" }, createElement("input", { name: "q" })),
    );
    expect(classic).toContain("Apply filters");
    expect(classic).not.toContain("sr-only\"");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm worktree test tests/table-components.test.ts`
Expected: FAIL, cannot resolve `@/app/components/data-table`.

- [ ] **Step 3: Implement `withParams`**

```ts
// app/components/url-params.ts
export function withParams(search: string, changes: Record<string, string | null>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") params.delete(key);
    else params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}
```

- [ ] **Step 4: Implement `DataTable`**

```tsx
// app/components/data-table.tsx
"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ScrollRegion } from "./ui";
import { withParams } from "./url-params";

export type TableRow = { id: string; href: string; cells: ReactNode[] };

export function DataTable({
  caption,
  label,
  columns,
  rows,
  peek = false,
  className = "",
}: {
  caption: string;
  label: string;
  columns: string[];
  rows: TableRow[];
  peek?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const path = usePathname() ?? "";
  const search = useSearchParams()?.toString() ?? "";
  const [focus, setFocus] = useState(0);
  const lastOpened = useRef<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const peeked = new URLSearchParams(search).get("peek");
  const target = (row: TableRow) => (peek ? `${path}${withParams(search, { peek: row.id })}` : row.href);

  useEffect(() => {
    if (peeked || !lastOpened.current) return;
    body.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(lastOpened.current)}"]`)?.focus();
    lastOpened.current = null;
  }, [peeked]);

  const open = (row: TableRow) => {
    lastOpened.current = row.id;
    router.push(target(row), { scroll: false });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number) => {
    const row = rows[index];
    if (!row) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.min(rows.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)));
      setFocus(next);
      body.current?.querySelectorAll<HTMLElement>("tr[data-row-id]")[next]?.focus();
    } else if (event.key === "Enter" && event.target === event.currentTarget) {
      event.preventDefault();
      open(row);
    }
  };

  return (
    <section className="data-panel" aria-label={label}>
      <ScrollRegion label={`${label} rows`}>
        <table className={`data-table directory-table interactive-table ${className}`.trim()}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th scope="col" key={column}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((row, index) => (
              <tr
                key={row.id}
                data-row-id={row.id}
                tabIndex={index === focus ? 0 : -1}
                aria-selected={peeked === row.id}
                onFocus={() => setFocus(index)}
                onKeyDown={(event) => onKeyDown(event, index)}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("a, button, input, select, summary")) return;
                  open(row);
                }}
              >
                {row.cells.map((cell, cellIndex) =>
                  cellIndex === 0 ? (
                    <th scope="row" key={columns[cellIndex]}>
                      <Link className="row-primary" href={target(row)} scroll={false} tabIndex={-1}>
                        {cell}
                      </Link>
                    </th>
                  ) : (
                    <td key={columns[cellIndex]} data-label={columns[cellIndex]}>
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}
```

- [ ] **Step 5: Implement `PeekPanel`**

```tsx
// app/components/peek-panel.tsx
"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { Cross2Icon, EnterFullScreenIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** A URL-addressable side panel: the page renders it when `?peek=` names a visible row. */
export function PeekPanel({
  title,
  subtitle,
  fullHref,
  closeHref,
  children,
}: { title: string; subtitle?: string; fullHref: string; closeHref: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Dialog.Root open onOpenChange={(open) => !open && router.push(closeHref, { scroll: false })}>
      <Dialog.Portal>
        <Dialog.Overlay className="peek-overlay" />
        <Dialog.Content className="peek-panel">
          <header className="peek-header">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {subtitle ? <Dialog.Description>{subtitle}</Dialog.Description> : null}
            </div>
            <Link className="button button-secondary" href={fullHref}>
              <EnterFullScreenIcon aria-hidden="true" />
              Open full page
            </Link>
            <Dialog.Close asChild>
              <button className="icon-button" type="button" aria-label="Close preview">
                <Cross2Icon />
              </button>
            </Dialog.Close>
          </header>
          <div className="peek-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
```

- [ ] **Step 6: Add live mode to `FilterForm`**

Replace `app/components/filter-form.tsx`:

```tsx
"use client";
import { MixerHorizontalIcon } from "@radix-ui/react-icons";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useRef, useTransition } from "react";

export function FilterForm({
  children,
  action,
  compact = false,
  live = false,
}: { children: ReactNode; action: string; compact?: boolean; live?: boolean }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const apply = () => {
    if (!form.current) return;
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form.current)) {
      if (typeof value === "string" && value !== "") params.append(name, value);
    }
    const query = params.toString();
    startTransition(() => router.replace(`${action}${query ? `?${query}` : ""}`, { scroll: false }));
  };

  useEffect(() => {
    if (!live) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== "/" || target.closest("input, textarea, select, [contenteditable]")) return;
      const search = form.current?.querySelector<HTMLInputElement>('input[type="search"]');
      if (!search) return;
      event.preventDefault();
      search.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live]);

  const onChange = (event: FormEvent<HTMLFormElement>) => {
    if (!live) return;
    window.clearTimeout(timer.current);
    const delay = (event.target as HTMLElement).tagName === "INPUT" ? 250 : 0;
    timer.current = window.setTimeout(apply, delay);
  };

  return (
    <form
      ref={form}
      className={compact ? "inline-filters" : "filter-bar"}
      method="get"
      action={action}
      onChange={onChange}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
      aria-busy={pending}
    >
      <span className={compact || live ? "sr-only" : "filter-label"}>
        <MixerHorizontalIcon aria-hidden="true" />
        Filters
      </span>
      {children}
      <button
        className={`button button-secondary${live ? " sr-only" : ""}`}
        type="submit"
        disabled={pending}
      >
        {pending ? "Applying…" : "Apply filters"}
      </button>
    </form>
  );
}
```

Non-live callers keep their behaviour; the only change for them is that empty values are now left out of the URL.

- [ ] **Step 7: Append the styles**

```css
.interactive-table tbody tr[data-row-id] { cursor: pointer; }
.interactive-table tbody tr[data-row-id]:hover { background: var(--hover); }
.interactive-table tbody tr[data-row-id]:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.interactive-table tbody tr[aria-selected="true"] { background: var(--accent-soft); }
.row-primary { color: inherit; text-decoration: none; }
.table-count { margin: 8px 2px 0; color: var(--muted); font-family: var(--font-mono); font-size: 11px; }
.peek-overlay { position: fixed; inset: 0; background: rgb(0 0 0 / 18%); z-index: 40; }
.peek-panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(440px, 100vw);
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--line);
  background: var(--surface-raised);
  box-shadow: var(--surface-shadow);
  z-index: 41;
}
.peek-header {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 16px 18px;
  border-bottom: 1px solid var(--line);
}
.peek-header > div { flex: 1; min-width: 0; }
.peek-header h2 { margin: 0; font-size: 16px; font-weight: 600; }
.peek-header p { margin: 2px 0 0; color: var(--muted); font-size: 12px; }
.peek-body { padding: 16px 18px; overflow-y: auto; }
.peek-body dl { display: grid; grid-template-columns: 120px 1fr; gap: 10px 12px; margin: 0; font-size: 13px; }
.peek-body dt { color: var(--muted); }
.peek-body dd { margin: 0; display: flex; flex-wrap: wrap; gap: 4px; }
```

- [ ] **Step 8: Run the tests**

Run: `pnpm worktree test tests/table-components.test.ts` → PASS (3). Then run every suite that renders a `FilterForm` page: `pnpm worktree test tests/team-report.test.ts`, `tests/workspace-ui.test.ts`, `tests/progression-surfaces.test.ts`, `tests/board-meetings-surfaces.test.ts` → PASS. `pnpm typecheck`, `pnpm lint` → clean.

- [ ] **Step 9: Commit**

```bash
git add app/components app/workspace-structure.css tests/table-components.test.ts
git commit -m "Add keyboard tables, record peeks and live filters

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: People table with views, peek and the report view

**Files:**
- Modify: `app/people/page.tsx` (rewrite)
- Delete: `app/admin/access/report/` (`page.tsx`, `error.tsx`, `loading.tsx`)
- Modify: `app/components/ui.tsx` (delete `ReportLink`), `tests/team-report.test.ts` (page tests now target People), `tests/progression-surfaces.test.ts` (directory assertions), `tests/route-map.test.ts` (report removed)

**Interfaces:**
- Consumes: `DataTable`, `TableRow`, `PeekPanel`, `FilterForm live`, `withParams` (Task 5); `listMembers`, `MemberRow` (`lib/progression/read.ts`); `getTeamMembershipReport`, `TeamReportFilterError` (`lib/authz/team-admin.ts`).
- Produces: `/people?view=members|by-vertical|leads|everyone|report&q&team&lifecycle&role&peek`. `report` is administrators only; for anyone else it falls back to `members`.

- [ ] **Step 1: Update the tests first**

In `tests/route-map.test.ts`, add `"app/admin/access/report"` to the `removed` list.

In `tests/team-report.test.ts`:
- Replace the imports `TeamReportError from "@/app/admin/access/report/error"` and `TeamReportPage from "@/app/admin/access/report/page"` with `PeopleError from "@/app/people/error"` and `PeoplePage from "@/app/people/page"`.
- Add `useSearchParams: () => new URLSearchParams(), usePathname: () => "/people", useRouter: () => ({ push: vi.fn(), replace: vi.fn() })` to the `next/navigation` mock.
- Add a helper inside the file: `const report = (params: Record<string, string>) => PeoplePage({ searchParams: Promise.resolve({ view: "report", ...params }) });`
- Replace every `TeamReportPage({ searchParams: Promise.resolve(X) })` call with `report(X)`, and `TeamReportError(` with `PeopleError(`.
- In the last test, replace the non-admin expectation (`rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404")`) with:

```ts
    const fallback = renderToStaticMarkup(await report({}));
    expect(fallback).not.toContain("Distinct members");
    expect(fallback).toContain("Synthetic Avery");
```

Add one new test at the end of the `describe`:

```ts
  it("shows the report view only to administrators and keeps counts consistent with rows", async () => {
    const html = renderToStaticMarkup(await report({ team: research }));
    expect(html).toContain("Distinct members");
    expect(html).toMatch(/Assignments<\/dt><dd[^>]*>2</);
    mocks.principal.mockResolvedValue({ memberId: blake, orgPermission: "member" });
    const plain = renderToStaticMarkup(await PeoplePage({ searchParams: Promise.resolve({}) }));
    expect(plain).not.toContain('href="/people?view=report"');
  });
```

Before writing that regex, read `Stat` in `app/components/ui.tsx` (around line 164) and match its real markup.

In `tests/progression-surfaces.test.ts`, keep every directory assertion. Change only `MembersPage` calls with `{ view: "all" }` to `{ view: "everyone" }`, and rename the `MembersPage` import binding to `PeoplePage` (`from "@/app/people/page"`).

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm worktree test tests/team-report.test.ts`
Expected: FAIL (the People page has no report view yet).

- [ ] **Step 3: Rewrite the People page**

```tsx
// app/people/page.tsx
import { DataTable, type TableRow } from "@/app/components/data-table";
import { FilterForm } from "@/app/components/filter-form";
import { PeekPanel } from "@/app/components/peek-panel";
import { Avatar, Badge, EmptyState, PageHeader, SectionTabs, Stat } from "@/app/components/ui";
import { withParams } from "@/app/components/url-params";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { TeamReportFilterError, getTeamMembershipReport } from "@/lib/authz/team-admin";
import { ProgressionFilterError } from "@/lib/progression/errors";
import { type MemberRow, listMembers } from "@/lib/progression/read";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";

export const dynamic = "force-dynamic";

type View = "members" | "by-vertical" | "leads" | "everyone" | "report";
type Params = { view?: string; q?: string; team?: string; lifecycle?: string; role?: string; peek?: string };
const VIEWS: { id: View; label: string }[] = [
  { id: "members", label: "Members" },
  { id: "by-vertical", label: "By vertical" },
  { id: "leads", label: "Leads" },
  { id: "everyone", label: "Everyone" },
  { id: "report", label: "Report" },
];

const href = (params: Record<string, string | undefined>) => {
  const search = withParams(
    "",
    Object.fromEntries(Object.entries(params).map(([key, value]) => [key, value ?? null])),
  );
  return `/people${search}`;
};

function Person({ row }: { row: { displayName: string } }) {
  return (
    <span className="person-cell">
      <Avatar name={row.displayName} />
      <strong>{row.displayName}</strong>
    </span>
  );
}
function Verticals({ row }: { row: MemberRow }) {
  return row.verticals.length ? (
    <>
      {row.verticals.map((entry) => (
        <Badge key={entry.teamId} tone={entry.role === "lead" ? "accent" : "neutral"}>
          {entry.role === "lead" ? `${entry.name} lead` : entry.name}
        </Badge>
      ))}
    </>
  ) : (
    <span className="muted">None</span>
  );
}
function Positions({ row }: { row: MemberRow }) {
  return row.appointments.length ? (
    <>
      {row.appointments.map((entry) => (
        <Badge key={entry.positionId}>{entry.title}</Badge>
      ))}
    </>
  ) : (
    <span className="muted">None</span>
  );
}
const memberRow = (row: MemberRow): TableRow => ({
  id: row.id,
  href: `/people/${row.id}`,
  cells: [<Person key="n" row={row} />, <Verticals key="v" row={row} />, <Positions key="p" row={row} />],
});

export default async function PeoplePage({ searchParams }: { searchParams?: Promise<Params> }) {
  const principal = await requirePagePrincipal();
  const params = (await searchParams) ?? {};
  const admin = canManageMembers(principal);
  const requested = VIEWS.find((entry) => entry.id === params.view)?.id ?? "members";
  const view: View = requested === "report" && !admin ? "members" : requested;
  const keep = { q: params.q, team: params.team };
  const tabs = (
    <SectionTabs
      label="People views"
      tabs={VIEWS.filter((entry) => entry.id !== "report" || admin).map((entry) => ({
        label: entry.label,
        href: href({ view: entry.id === "members" ? undefined : entry.id, ...keep }),
        active: entry.id === view,
      }))}
    />
  );
  const header = (
    <PageHeader
      title="People"
      description="Everyone in BoilerBlockchain: their verticals, positions and history."
      action={
        <Link className="button button-secondary" href="/people/positions">
          Positions
        </Link>
      }
    />
  );

  if (view === "report") {
    let report: Awaited<ReturnType<typeof getTeamMembershipReport>>;
    try {
      report = await getTeamMembershipReport(principal.memberId, { team: params.team, role: params.role });
    } catch (error) {
      if (!(error instanceof TeamReportFilterError)) throw error;
      return (
        <main className="workspace-shell">
          <div className="workspace-content">
            {header}
            {tabs}
            <div className="error-state" role="alert">
              <h2>These filters could not be applied</h2>
              <p>{error.message}</p>
              <Link className="button button-secondary" href={href({ view: "report" })}>
                Reset filters
              </Link>
            </div>
          </div>
        </main>
      );
    }
    const { teams, rows, counts, filters, roles } = report;
    const filtered = Boolean(filters.team || filters.role);
    const peeked = rows.filter((row) => row.memberId === params.peek);
    return (
      <main className="workspace-shell">
        <div className="workspace-content">
          {header}
          {tabs}
          <FilterForm key={`${filters.team ?? ""}:${filters.role ?? ""}`} action="/people" live>
            <input type="hidden" name="view" value="report" />
            <label>
              Vertical
              <select name="team" defaultValue={filters.team ?? ""}>
                <option value="">All verticals</option>
                {teams.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Role
              <select name="role" defaultValue={filters.role ?? ""}>
                <option value="">All roles</option>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {role === "lead" ? "Lead" : "Member"}
                  </option>
                ))}
              </select>
            </label>
          </FilterForm>
          <dl className="report-summary" aria-live="polite">
            <Stat label="Assignments" value={counts.assignments} hint="Matching the selected filters" />
            <Stat label="Distinct members" value={counts.members} hint="People with a matching assignment" />
            <Stat label="Lead assignments" value={counts.leads} hint="Matching assignments with lead access" />
          </dl>
          {rows.length ? (
            <DataTable
              caption="Vertical assignments matching the filters"
              label="Report results"
              columns={["Member", "Vertical", "Role", "Joined (UTC)"]}
              peek
              rows={rows.map((row) => ({
                id: row.memberId,
                href: `/people/${row.memberId}`,
                cells: [
                  <Person key="n" row={{ displayName: row.memberName }} />,
                  row.teamName,
                  <Badge key="r" tone={row.role === "lead" ? "accent" : "neutral"}>
                    {row.role === "lead" ? "Lead" : "Member"}
                  </Badge>,
                  <span key="j" className="mono">
                    {row.joinedAt.toISOString().slice(0, 10)}
                  </span>,
                ],
              }))}
            />
          ) : (
            <EmptyState
              title="No memberships match these filters."
              description={
                filtered
                  ? "Try another vertical or role, or reset the filters to see every assignment."
                  : "Grant a member vertical access to see their assignment here."
              }
              subject="member"
              action={
                <Link className="button button-secondary" href={filtered ? href({ view: "report" }) : "/admin/access"}>
                  {filtered ? "Reset filters" : "Manage vertical access"}
                </Link>
              }
            />
          )}
          <p className="table-count">
            {rows.length} assignments shown · active members only · a member can hold several assignments
          </p>
          {peeked[0] ? (
            <PeekPanel
              title={peeked[0].memberName}
              subtitle="Vertical assignments"
              fullHref={`/people/${peeked[0].memberId}`}
              closeHref={href({ view: "report", team: params.team, role: params.role })}
            >
              <dl>
                {peeked.map((row) => (
                  <div key={row.teamId} style={{ display: "contents" }}>
                    <dt>{row.teamName}</dt>
                    <dd>{row.role === "lead" ? "Lead" : "Member"}</dd>
                  </div>
                ))}
              </dl>
            </PeekPanel>
          ) : null}
        </div>
      </main>
    );
  }

  let result: Awaited<ReturnType<typeof listMembers>> | null = null;
  try {
    result = await recordOr404(() =>
      listMembers(principal.memberId, {
        view: view === "everyone" ? "all" : "current",
        q: params.q ?? "",
        team: params.team ?? "",
        lifecycle: params.lifecycle ?? "",
      }),
    );
  } catch (error) {
    if (!(error instanceof ProgressionFilterError)) throw error;
  }
  if (!result) {
    return (
      <main className="workspace-shell">
        <div className="workspace-content">
          {header}
          {tabs}
          <EmptyState
            title="This filter is not available"
            description="One of the filters is not valid or you do not have access to it."
            subject="member"
            action={
              <Link className="button button-secondary" href={href({ view: view === "members" ? undefined : view })}>
                Clear filters
              </Link>
            }
          />
        </div>
      </main>
    );
  }
  const rows =
    view === "leads"
      ? result.rows.filter((row) =>
          row.verticals.some((entry) => entry.role === "lead" && (!params.team || entry.teamId === params.team)),
        )
      : result.rows;
  const peeked = rows.find((row) => row.id === params.peek);
  const columns = ["Name", "Verticals", "Current positions"];
  const groups =
    view === "by-vertical"
      ? [
          ...result.teams
            .filter((entry) => !params.team || entry.id === params.team)
            .map((entry) => ({
              id: entry.id,
              name: entry.name,
              rows: rows.filter((row) => row.verticals.some((v) => v.teamId === entry.id)),
            })),
          ...(params.team ? [] : [{ id: "none", name: "No vertical", rows: rows.filter((row) => !row.verticals.length) }]),
        ].filter((group) => group.rows.length)
      : null;

  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        {header}
        {tabs}
        <FilterForm key={`${view}:${params.q ?? ""}:${params.team ?? ""}`} action="/people" live>
          {view !== "members" ? <input type="hidden" name="view" value={view} /> : null}
          <label>
            <span className="sr-only">Search by name</span>
            <input type="search" name="q" defaultValue={result.filters.q} placeholder="Search by name  /" />
          </label>
          <label>
            <span className="sr-only">Vertical</span>
            <select name="team" defaultValue={result.filters.team}>
              <option value="">All verticals</option>
              {result.teams.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          {result.canFilterLifecycle ? (
            <label>
              <span className="sr-only">Lifecycle stage</span>
              <select name="lifecycle" defaultValue={result.filters.lifecycle}>
                <option value="">Any lifecycle stage</option>
                <option value="new">New</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="alumni">Alumni</option>
              </select>
            </label>
          ) : null}
        </FilterForm>
        {rows.length === 0 ? (
          <EmptyState
            title="No matching people found"
            description="Try another name or clear the filters."
            subject="member"
          />
        ) : groups ? (
          groups.map((group) => (
            <section className="table-group" key={group.id} aria-label={group.name}>
              <h2 className="table-group-heading">
                {group.name} <span>{group.rows.length}</span>
              </h2>
              <DataTable
                caption={`${group.name} members`}
                label={group.name}
                columns={columns}
                peek
                rows={group.rows.map(memberRow)}
              />
            </section>
          ))
        ) : (
          <DataTable
            caption={view === "everyone" ? "All people, including former members" : "Current members"}
            label="People"
            columns={columns}
            peek
            rows={rows.map(memberRow)}
          />
        )}
        <p className="table-count">
          {rows.length} {rows.length === 1 ? "person" : "people"}
          {view === "everyone" ? " · includes former members whose accounts are no longer active" : ""}
        </p>
        {peeked ? (
          <PeekPanel
            title={peeked.displayName}
            fullHref={`/people/${peeked.id}`}
            closeHref={href({ view: view === "members" ? undefined : view, ...keep })}
          >
            <dl>
              <dt>Verticals</dt>
              <dd>
                <Verticals row={peeked} />
              </dd>
              <dt>Current positions</dt>
              <dd>
                <Positions row={peeked} />
              </dd>
            </dl>
          </PeekPanel>
        ) : null}
      </div>
    </main>
  );
}
```

If `row.joinedAt` is not a `Date` (check the report row type), format it the way the deleted report page did. Read that page with `git show HEAD:app/admin/access/report/page.tsx` before deleting it, and copy its exact date formatting.

- [ ] **Step 4: Delete the old report and `ReportLink`**

```bash
git rm -r app/admin/access/report
```

Delete the `ReportLink` function from `app/components/ui.tsx` (`grep -rn ReportLink app` must return nothing afterwards).

- [ ] **Step 5: Append the group styles**

```css
.table-group + .table-group { margin-top: 20px; }
.table-group-heading { display: flex; gap: 8px; align-items: baseline; margin: 0 0 8px; font-size: 13px; font-weight: 600; }
.table-group-heading span { color: var(--muted); font-family: var(--font-mono); font-size: 11px; font-weight: 400; }
```

- [ ] **Step 6: Run the tests**

Run: `pnpm worktree test tests/team-report.test.ts` → PASS. `pnpm worktree test tests/progression-surfaces.test.ts` → PASS. `pnpm worktree test tests/route-map.test.ts` → PASS. `pnpm typecheck`, `pnpm lint` → clean.

- [ ] **Step 7: Commit**

```bash
git add -A app tests
git commit -m "Turn People into a table with views, peeks and the report view

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Record layout A and the tabbed person record

**Files:**
- Modify: `app/components/workspace-record.tsx`, `app/people/[memberId]/page.tsx`, `app/workspace-structure.css` (append)
- Create: `app/components/more-actions.tsx`
- Modify: `tests/progression-surfaces.test.ts` (profile test renders every tab)

**Interfaces:**
- Produces:
  ```ts
  WorkspaceRecord props += { badges?: ReactNode; tabs?: { label: string; href: string; active: boolean; count?: number }[]; management?: ReactNode; backHref?: string; backLabel?: string }
  export function MoreActions(props: { label: string; children: ReactNode }): JSX.Element;
  // /people/[memberId]?tab=overview|positions|history|lifecycle
  ```

- [ ] **Step 1: Update the profile test to cover every tab**

In `tests/progression-surfaces.test.ts`, add a helper below `as`:

```ts
const profileTabs = async (actor: string, memberId: string) => {
  const html: string[] = [];
  for (const tab of ["overview", "positions", "history", "lifecycle"]) {
    html.push(
      await as(actor, () =>
        MemberProfilePage({
          params: Promise.resolve({ memberId }),
          searchParams: Promise.resolve({ tab }),
        }),
      ),
    );
  }
  return html.join("\n");
};
```

In "scopes profile sections by persona…", replace each `await as(X, () => MemberProfilePage({ params }))` with `await profileTabs(X, target)`. In "keeps archived members discoverable…", replace the profile render with `await profileTabs(plain, former)`. Keep every assertion unchanged, and add to the plain-view block:

```ts
    expect(plainView).not.toContain('href="/people/' + target + '?tab=lifecycle"');
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm worktree test tests/progression-surfaces.test.ts`
Expected: FAIL, because `MemberProfilePage` ignores `searchParams` (type error or missing tab content).

- [ ] **Step 3: Extend `WorkspaceRecord`**

Replace `app/components/workspace-record.tsx`:

```tsx
import { ArrowLeftIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import type { ReactNode } from "react";
import { SectionTabs } from "./ui";

/** Record layout A: header, tabs with counts, main column and a properties rail. */
export function WorkspaceRecord({
  title,
  description,
  backHref,
  backLabel,
  action,
  badges,
  tabs,
  properties,
  management,
  children,
}: {
  title: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  action?: ReactNode;
  badges?: ReactNode;
  tabs?: { label: string; href: string; active: boolean; count?: number }[];
  properties: { label: string; value: ReactNode }[];
  management?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className={`workspace-shell workspace-record${tabs ? " record-page" : ""}`}>
      <div className="workspace-content">
        {backHref && backLabel ? (
          <Link className="back-link" href={backHref}>
            <ArrowLeftIcon aria-hidden="true" />
            {backLabel}
          </Link>
        ) : null}
        <div className="page-heading">
          <div>
            <h1>{title}</h1>
            {badges ? <div className="record-badges">{badges}</div> : null}
            {description ? <p>{description}</p> : null}
          </div>
          {action}
        </div>
        {tabs ? <SectionTabs label={`${title} sections`} tabs={tabs} /> : null}
        <div className="relationship-layout">
          <div className="relationship-main">{children}</div>
          <aside className="relationship-properties" aria-label="Properties">
            <h2>Properties</h2>
            <dl>
              {properties.map((property) => (
                <div key={property.label}>
                  <dt>{property.label}</dt>
                  <dd>{property.value}</dd>
                </div>
              ))}
            </dl>
            {management ? (
              <section className="record-management" aria-label="Record management">
                <h3>Record management</h3>
                {management}
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </main>
  );
}
export { RecordSection } from "./record-section";
```

Move `RecordSection` unchanged into `app/components/record-section.tsx` (same code, same export), so existing importers keep working through the re-export.

- [ ] **Step 4: Add `MoreActions`**

```tsx
// app/components/more-actions.tsx
import { DotsHorizontalIcon } from "@radix-ui/react-icons";
import type { ReactNode } from "react";

/** Destructive or rare row actions, kept out of line from quiet actions. */
export function MoreActions({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="more-actions">
      <summary aria-label={label}>
        <DotsHorizontalIcon aria-hidden="true" />
      </summary>
      <div className="more-actions-menu">{children}</div>
    </details>
  );
}
```

- [ ] **Step 5: Rewrite the person page with tabs**

Edit `app/people/[memberId]/page.tsx`:

1. Signature: `export default async function MemberProfilePage({ params, searchParams }: { params: Promise<{ memberId: string }>; searchParams?: Promise<{ tab?: string }> })`.
2. Right after loading `profile`, compute the tab:

```ts
  const tabIds = ["overview", "positions", "history", ...(profile.personal ? ["lifecycle"] : [])];
  const requestedTab = (await searchParams)?.tab ?? "overview";
  const tab = tabIds.includes(requestedTab) ? requestedTab : "overview";
  const base = `/people/${profile.member.id}`;
  const ongoing = (entry: { interval: { end: { state: string } } }) => entry.interval.end.state === "ongoing";
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "positions", label: "Positions", count: profile.appointments.length },
    { id: "history", label: "History", count: profile.verticalHistory.length + profile.projectHistory.length },
    ...(profile.personal ? [{ id: "lifecycle", label: "Lifecycle" }] : []),
  ].map((entry) => ({
    label: entry.label,
    count: entry.count,
    href: entry.id === "overview" ? base : `${base}?tab=${entry.id}`,
    active: entry.id === tab,
  }));
```

3. In `PeriodItem` and the positions list, wrap each `DeleteInErrorForm` in `<MoreActions label={`More actions for ${context}`}>…</MoreActions>` (positions: ``label={`More actions for ${entry.title}`}``). `Correct…` forms stay inline.
4. Return `WorkspaceRecord` with `description="Member"`, no `backHref`, `tabs={tabs}`, no `action`, and `management={profile.account && !profile.account.archived && profile.canManage ? <ArchiveMemberForm memberId={profile.member.id} name={profile.member.displayName} /> : undefined}`. Before choosing the condition, check the original header `action` condition (it rendered whenever `profile.account && !profile.account.archived`). Keep exactly that condition; `profile.account` is only present for viewers allowed to manage it.
5. Children by tab:
   - `overview`: three `RecordSection`s. "Current positions" lists `current` (ongoing appointments) as links to `/people/positions/${positionId}`, or `<p className="muted">No current positions.</p>`. "Current verticals" lists `profile.verticalHistory.filter(ongoing)` as `<Link href={`/teams/${p.teamId}`}>{p.teamName}</Link>` with the ongoing role label (`p.roles.find(ongoing)?.role`). "Current projects" lists `profile.projectHistory.filter(ongoing)` the same way with `/projects/${p.projectId}`. Each list uses `className="history-list"` and an empty line `<p className="muted">None.</p>`.
   - `positions`: the existing "Positions" `RecordSection`, unchanged apart from the `MoreActions` wrapping.
   - `history`: the existing "Vertical history" and "Project history" sections.
   - `lifecycle`: the existing "Lifecycle and cohort" section (only reachable when `profile.personal`).
6. Update links inside the page from `/people/positions/…` (already moved) and keep `/teams/…` and `/projects/…` unchanged.

- [ ] **Step 6: Append the record styles**

```css
.record-page .relationship-section {
  padding: 0 0 20px;
  margin-bottom: 20px;
  border: 0;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  box-shadow: none;
  background: transparent;
}
.record-page .relationship-section:last-child { border-bottom: 0; }
.record-page .section-tabs { margin-bottom: 20px; }
.record-badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.record-management { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--line); }
.record-management h3 { margin: 0 0 8px; color: var(--muted); font-size: 11px; font-weight: 500; }
.more-actions { position: relative; display: inline-block; }
.more-actions summary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--muted);
  cursor: pointer;
  list-style: none;
}
.more-actions summary::-webkit-details-marker { display: none; }
.more-actions[open] summary { background: var(--hover); }
.more-actions-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  min-width: 160px;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-raised);
  box-shadow: var(--surface-shadow);
  z-index: 20;
}
```

- [ ] **Step 7: Run the tests**

Run: `pnpm worktree test tests/progression-surfaces.test.ts` → PASS. Run the suites that render `WorkspaceRecord` / `RecordSection`: `pnpm worktree test tests/workspace-ui.test.ts`, `tests/board-meetings-surfaces.test.ts`, `tests/project-crm.test.ts` → PASS. `pnpm typecheck`, `pnpm lint` → clean.

- [ ] **Step 8: Commit**

```bash
git add -A app tests
git commit -m "Give person records tabs, a management rail and quieter destructive actions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Trim Admin to access, positions and access review

**Files:**
- Modify: `app/admin/access/administration-nav.tsx`, `app/admin/access/page.tsx`, `app/admin/positions/page.tsx`, `app/admin/access-review/page.tsx`, `app/page.tsx`, `app/settings/page.tsx`, `app/teams/[teamId]/page.tsx`
- Test: `tests/team-admin.test.ts` (append), `tests/workspace-ui.test.ts` (adjust if it asserts the old "Verticals & Access" view)

**Interfaces:**
- Produces: `AdministrationNav({ view: "access" | "positions" | "access-review" })`; `/admin/access` renders the member × vertical matrix plus the authorization note. The `?view=access` table is removed.

- [ ] **Step 1: Write the failing test**

Append to `tests/team-admin.test.ts`, reusing that file's existing fixtures, `next/navigation` mock and principal mock (read its top first and follow the same pattern):

```ts
import AccessPage from "@/app/admin/access/page";

describe("trimmed Admin", () => {
  it("shows three admin sections and no separate verticals summary", async () => {
    const html = renderToStaticMarkup(await AccessPage({ searchParams: Promise.resolve({ view: "access" }) }));
    expect(html).toContain('href="/admin/access"');
    expect(html).toContain('href="/admin/positions"');
    expect(html).toContain('href="/admin/access-review"');
    expect(html).not.toContain("Verticals &amp; Access");
    expect(html).not.toContain("Membership report");
    expect(html).toContain("Only organization administrators can change vertical assignments.");
  });
});
```

If the file has no page-principal mock, add `vi.mock("@/lib/authz/guards", …)` exactly as in `tests/team-report.test.ts`, with the administrator resolved, and move the `import` to the top of the file.

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm worktree test tests/team-admin.test.ts`
Expected: FAIL on "Verticals &amp; Access".

- [ ] **Step 3: Implement**

Replace `app/admin/access/administration-nav.tsx`:

```tsx
import { SectionTabs } from "@/app/components/ui";

export function AdministrationNav({ view }: { view: "access" | "positions" | "access-review" }) {
  return (
    <SectionTabs
      label="Admin sections"
      tabs={[
        { label: "Access", href: "/admin/access", active: view === "access" },
        { label: "Positions", href: "/admin/positions", active: view === "positions" },
        { label: "Access review", href: "/admin/access-review", active: view === "access-review" },
      ]}
    />
  );
}
```

In `app/admin/access/page.tsx`: drop the `view` param handling and the whole `access ? (…)` branch. Render `PageHeader` with `title="Access"` and `description="Grant vertical access and roles. Organization permissions are shown for reference."`, then `<AdministrationNav view="access" />`, the `TeamAccessTable` (unchanged props, with `key` and `initialTeam` from `params?.team`), and then the existing `<aside className="admin-access-note" …>` block. In it, replace the first paragraph (which linked to the member directory) with `<p>Select a member to add a vertical assignment or change a role.</p>`. Keep the other two paragraphs verbatim. Remove unused imports (`Badge`, `ScrollRegion`, `Link` if unused).

In `app/admin/positions/page.tsx` and `app/admin/access-review/page.tsx`: change `view` values to the new union (`"positions"`, `"access-review"`) and set their `PageHeader` titles to "Positions" and "Access review" if they currently say "Administration".

Copy in links: in `app/page.tsx` and `app/settings/page.tsx`, change link text that says "Administration" or "Manage access" to "Admin" / "Manage access" as appropriate. The `href` is already `/admin/access` after Task 1. In `app/teams/[teamId]/page.tsx`, change the "Open Administration" link text to "Manage access in Admin".

- [ ] **Step 4: Run the tests**

Run: `pnpm worktree test tests/team-admin.test.ts`, `tests/workspace-ui.test.ts`, `tests/progression-surfaces.test.ts` → PASS. If `workspace-ui.test.ts` asserted the removed summary table, replace that assertion with the matching check against `TeamAccessTable` output, keeping the authorization intent. `pnpm typecheck`, `pnpm lint` → clean.

- [ ] **Step 5: Commit**

```bash
git add -A app tests
git commit -m "Trim Admin to access, positions and access review

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Full verification, Chrome review and phase record

**Files:**
- Create: `docs/ui-overhaul-phase1.md`, screenshots in `docs/design-review/ui-overhaul-p1-*.png`

- [ ] **Step 1: Full automated verification**

```bash
pnpm typecheck
pnpm lint
pnpm worktree test
pnpm worktree build
pnpm worktree generate
```

Expected: typecheck silent; lint "No fixes applied"; full suite passes with more files and tests than the Task 0 baseline and 0 failures; build passes with only the known `ox`/viem warning; generate reports "No schema changes, nothing to migrate".

- [ ] **Step 2: Run the app**

Run in the background: `pnpm worktree dev` (port 3004). Sign in at `http://127.0.0.1:3004/login` with **Continue as local admin**.

- [ ] **Step 3: Review in Chrome (desktop 1440×900 and mobile 390×844, light and dark)**

Check and screenshot each of these:
1. Sidebar as administrator: Records, My projects / My verticals, Admin and the account menu open with theme options.
2. ⌘K: type two letters of a seeded name, arrow down, Enter opens the record, Esc closes the menu.
3. `/people`: views switch, typing filters without a button, `/` focuses the search, ↑/↓ moves rows, Enter opens the peek, Esc closes it and focus returns to the row.
4. `/people?view=report`: Research + Lead gives zero rows and counts of 0, and both update immediately.
5. A person record: tabs, the properties rail with record management, and the "…" menu holding Delete.
6. `/admin/access`: three tabs, the matrix and the authorization note.
7. Removed routes `/members`, `/admin/teams` and `/admin/teams/report` return 404.

Then repeat 1, 3 and 5 as a plain member and as an Operations member. Use the seeded synthetic members; if none exists for a role, create one through `/admin/access` with synthetic names. Confirm that Admin and the Report view are absent for non-admins, and Organizations and Deals are present only for Operations.

Save screenshots as `docs/design-review/ui-overhaul-p1-<screen>-<theme>-<viewport>.png`.

- [ ] **Step 4: Write the phase record**

Create `docs/ui-overhaul-phase1.md` with these sections:
1. **What changed:** the route map rows done, the components and the People / Admin changes.
2. **Commands and actual results:** paste the real numbers from Step 1.
3. **Chrome review:** table of screen × role × theme × viewport with pass or fail and the screenshot links.
4. **Keyboard pass results.**
5. **Deviations from the spec**, with reasons.
6. **Verification gaps.**

Report failures as failures.

- [ ] **Step 5: Stop the dev server and commit**

Stop only the dev server started in Step 2.

```bash
git add docs/ui-overhaul-phase1.md docs/design-review/ui-overhaul-p1-*.png
git commit -m "Record UI overhaul Phase 1 verification

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Spec deviations captured by this plan

These are reflected in the spec's §5–§6 amendments committed with this plan:
- **Person tabs** are Overview · Positions · History · Lifecycle. An Activity tab waits for a permission-scoped person activity read; `ActivityTimeline` lands in Phase 2 with CRM, where scoped activity reads already exist.
- **People views** are Members · By vertical · Leads · Everyone · Report. "Everyone" keeps Slice 05's former-member directory.
- **The My Work open count** in the sidebar lands in Phase 5 with My Work.
- **CRM labels.** In Phase 1 the sidebar says Organizations and Deals but links to `/crm` and `/crm/pipeline`. The routes move in Phase 2.
