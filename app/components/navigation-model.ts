import type { ShellIdentity } from "@/lib/workspace/shell-identity";

export type IconName =
  | "home"
  | "work"
  | "people"
  | "organizations"
  | "deals"
  | "projects"
  | "meetings"
  | "verticals"
  | "calendar"
  | "documents"
  | "admin"
  | "settings"
  | "pinned";
export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  match: string[];
  exact?: boolean;
};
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
              item("/organizations", "Organizations", "organizations"),
              item("/deals", "Deals", "deals"),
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
      items: [
        item("/calendar", "Calendar", "calendar"),
        item("/documents", "Documents", "documents"),
      ],
    },
  );
  const footer = [
    ...(identity.admin ? [item("/admin/access", "Admin", "admin", ["/admin"])] : []),
    item("/settings", "Settings", "settings"),
  ];
  return { sections, footer };
}

/** The bottom bar on phones. The menu button still reaches everything else. */
export function phoneDestinations(identity: ShellIdentity): NavItem[] {
  return [
    { ...item("/", "Home", "home"), exact: true },
    identity.crm ? item("/deals", "Deals", "deals") : item("/work", "My Work", "work"),
    identity.crm
      ? item("/organizations", "Partners", "organizations")
      : item("/people", "People", "people"),
    item("/projects", "Projects", "projects"),
    item("/meetings", "Meetings", "meetings"),
  ];
}

/** Which colour band a page wears. Unlisted pages use Home's. */
export function sectionOf(path: string): string {
  const root = path.split("/")[1] ?? "";
  return root || "home";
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
      if (matches && (!best || prefix.length > best.length)) {
        best = { href: entry.href, length: prefix.length };
      }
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
  { path: "/deals", name: "Deals", record: "Deal" },
  { path: "/organizations", name: "Organizations", record: "Organization" },
];
const ADMIN: Record<string, string> = {
  "/admin/access": "Access",
  "/admin/requests": "Access requests",
  "/admin/positions": "Positions",
  "/admin/access-review": "Access review",
};

export function breadcrumbsFor(path: string): Crumb[] {
  if (path === "/admin" || path.startsWith("/admin/")) {
    const section = Object.keys(ADMIN).find((key) => path === key || path.startsWith(`${key}/`));
    if (!section) return [{ name: "Admin" }];
    return [{ name: "Admin", href: "/admin/access" }, { name: ADMIN[section] ?? "Admin" }];
  }
  const area = AREAS.find((entry) => path === entry.path || path.startsWith(`${entry.path}/`));
  if (!area) return [{ name: path === "/settings" ? "Settings" : "Home" }];
  if (area.path === "/people/positions") {
    const parent = { name: "People", href: "/people" };
    if (path === area.path) return [parent, { name: area.name }];
    return [parent, { name: area.name, href: area.path }, { name: area.record }];
  }
  if (path === area.path) return [{ name: area.name }];
  return [{ name: area.name, href: area.href ?? area.path }, { name: area.record }];
}
