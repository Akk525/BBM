import { SectionTabs } from "@/app/components/ui";
import Link from "next/link";

export function AdministrationNav({
  view,
}: { view: "members" | "report" | "access" | "positions" | "access-review" }) {
  return (
    <>
      <SectionTabs
        label="Administration sections"
        tabs={[
          {
            label: "Members",
            href: "/admin/access",
            active: view === "members" || view === "report",
          },
          {
            label: "Verticals & Access",
            href: "/admin/access?view=access",
            active: view === "access",
          },
          { label: "Positions", href: "/admin/positions", active: view === "positions" },
          {
            label: "Access review",
            href: "/admin/access-review",
            active: view === "access-review",
          },
        ]}
      />
      {view === "members" || view === "report" ? (
        <nav className="admin-member-nav" aria-label="Member views">
          <Link href="/admin/access" aria-current={view === "members" ? "page" : undefined}>
            Member directory
          </Link>
          <Link href="/admin/access/report" aria-current={view === "report" ? "page" : undefined}>
            Membership report
          </Link>
        </nav>
      ) : null}
    </>
  );
}
