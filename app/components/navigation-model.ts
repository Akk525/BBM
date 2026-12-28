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
        item("/teams", "Verticals", "verticals"),
        item("/calendar", "Calendar", "calendar"),
        item("/documents", "Documents", "documents"),
      ],
    },
  ];
  // The sidebar never scrolls, so shortcuts are capped. The full lists are one click up.
  const shortcuts = [
    {
      id: "my-projects",
      heading: "My projects",
      items: identity.projects
        .slice(0, 3)
        .map((entry) => item(`/projects/${entry.id}`, entry.name, "pinned")),
    },
    {
      id: "my-verticals",
      heading: "My verticals",
      items: identity.teams
        .slice(0, 2)
        .map((entry) => item(`/teams/${entry.id}`, entry.name, "pinned")),
    },
  ];
  sections.push(...shortcuts.filter((section) => section.items.length));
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
