import { SectionTabs } from "@/app/components/ui";

export function AdministrationNav({
  view,
}: { view: "access" | "requests" | "positions" | "access-review" }) {
  return (
    <SectionTabs
      label="Admin sections"
      tabs={[
        { label: "Access", href: "/admin/access", active: view === "access" },
        { label: "Access requests", href: "/admin/requests", active: view === "requests" },
        { label: "Positions", href: "/admin/positions", active: view === "positions" },
        { label: "Access review", href: "/admin/access-review", active: view === "access-review" },
      ]}
    />
  );
}
