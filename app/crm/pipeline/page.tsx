import { FilterForm } from "@/app/components/filter-form";
import { PageHeader, SectionTabs } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { listCrmOwners, listPipeline } from "@/lib/crm/service";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PipelineDirectory } from "./pipeline-directory";

const STAGES = [
  "prospect",
  "contacted",
  "meeting",
  "pitching",
  "negotiating",
  "active",
  "dormant",
  "closed",
] as const;
const stageSchema = z.enum(STAGES);
const dueSchema = z.enum(["overdue", "next7"]);

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; owner?: string; due?: string }>;
}) {
  const principal = await requirePagePrincipal();
  if (!(await authorizeCrm(principal.memberId, "read"))) notFound();
  const raw = await searchParams;
  const stage = stageSchema.safeParse(raw.stage).data;
  const ownerId = z.string().uuid().safeParse(raw.owner).data;
  const due = dueSchema.safeParse(raw.due).data;
  const [items, owners] = await Promise.all([
    listPipeline(principal.memberId, { stage, ownerId, due }),
    listCrmOwners(principal.memberId),
  ]);

  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Relationship pipeline"
          description="Track opportunities, ownership and the next follow-up."
        />
        <SectionTabs
          label="Relationship views"
          tabs={[
            { label: "Organizations", href: "/crm", active: false },
            { label: "Pipeline", href: "/crm/pipeline", active: true, count: items.length },
            { label: "Archived", href: "/crm?view=archived", active: false },
          ]}
        />
        <PipelineDirectory items={items} today={new Date().toISOString().slice(0, 10)}>
          <FilterForm
            compact
            key={`${stage ?? ""}:${ownerId ?? ""}:${due ?? ""}`}
            action="/crm/pipeline"
          >
            <label>
              Stage
              <select name="stage" defaultValue={stage ?? ""}>
                <option value="">All stages</option>
                {STAGES.map((value) => (
                  <option value={value} key={value}>
                    {value.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Owner
              <select name="owner" defaultValue={ownerId ?? ""}>
                <option value="">All owners</option>
                {owners.map((owner) => (
                  <option value={owner.id} key={owner.id}>
                    {owner.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Follow-up
              <select name="due" defaultValue={due ?? ""}>
                <option value="">All dates</option>
                <option value="overdue">Overdue</option>
                <option value="next7">Next 7 days</option>
              </select>
            </label>
          </FilterForm>
        </PipelineDirectory>
      </div>
    </main>
  );
}
