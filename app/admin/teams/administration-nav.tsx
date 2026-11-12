import { SectionTabs } from "@/app/components/ui";
import Link from "next/link";

export function AdministrationNav({ view }: { view: "members" | "report" | "access" }) {
  return (
    <>
      <SectionTabs
        label="Administration sections"
        tabs={[
          { label: "Members", href: "/admin/teams", active: view !== "access" },
          {
            label: "Verticals & Access",
            href: "/admin/teams?view=access",
            active: view === "access",
          },
        ]}
      />
      {view !== "access" ? (
        <nav className="admin-member-nav" aria-label="Member views">
          <Link href="/admin/teams" aria-current={view === "members" ? "page" : undefined}>
            Member directory
          </Link>
          <Link href="/admin/teams/report" aria-current={view === "report" ? "page" : undefined}>
            Membership report
          </Link>
        </nav>
      ) : null}
    </>
  );
}
