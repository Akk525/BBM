import { ActivityTimeline } from "@/app/components/activity-timeline";
import { Owner } from "@/app/components/crm-cells";
import { ArchiveForm, EditDealForm, StageForm } from "@/app/components/crm-forms";
import { NextStep } from "@/app/components/next-step";
import { CrmRelatedProjects } from "@/app/components/project-relationships";
import { Badge, DueDate } from "@/app/components/ui";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { INACTIVE_STAGES } from "@/lib/crm/presentation";
import {
  CrmNotFoundError,
  getOpportunityDetail,
  listCrmOwners,
  listOpportunityActivity,
} from "@/lib/crm/service";
import { label } from "@/lib/workspace/presentation";
import { getCrmRelatedProjects } from "@/lib/workspace/project-crm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

export default async function DealPage({
  params,
  searchParams,
}: {
  params: Promise<{ opportunityId: string }>;
  searchParams?: Promise<{ tab?: string | string[] }>;
}) {
  const { memberId: actor } = await requirePagePrincipal();
  const { opportunityId } = await params;
  if (!z.string().uuid().safeParse(opportunityId).success) notFound();
  if (!(await authorizeCrm(actor, "read"))) notFound();
  const detail = await getOpportunityDetail(actor, opportunityId).catch((error) => {
    if (error instanceof CrmNotFoundError) notFound();
    throw error;
  });
  const [canWrite, owners, history, projects] = await Promise.all([
    authorizeCrm(actor, "write"),
    listCrmOwners(actor),
    listOpportunityActivity(actor, opportunityId),
    getCrmRelatedProjects(actor, "opportunity", opportunityId),
  ]);
  const { opportunity: deal, organization, ownerName } = detail;
  const archived = Boolean(deal.archivedAt || organization.archivedAt);
  const editable = canWrite && !archived;
  const activity = (await searchParams)?.tab === "activity";
  const path = `/deals/${deal.id}`;

  return (
    <WorkspaceRecord
      title={deal.title}
      backHref="/deals"
      backLabel="Deals"
      badges={archived ? <Badge tone="warning">Archived</Badge> : undefined}
      action={editable ? <EditDealForm record={deal} owners={owners} /> : undefined}
      tabs={[
        { label: "Overview", href: path, active: !activity },
        {
          label: "Activity",
          href: `${path}?tab=activity`,
          active: activity,
          count: history.length,
        },
      ]}
      properties={[
        {
          label: "Organization",
          value: <Link href={`/organizations/${organization.id}`}>{organization.name}</Link>,
        },
        {
          label: "Stage",
          value: editable ? <StageForm record={deal} /> : <Badge>{label(deal.stage)}</Badge>,
        },
        {
          label: "Next follow-up",
          value: (
            <DueDate
              value={deal.nextFollowUp}
              complete={archived || INACTIVE_STAGES.includes(deal.stage)}
            />
          ),
        },
        { label: "Owner", value: <Owner name={ownerName} /> },
        { label: "Type", value: label(deal.kind) },
      ]}
      management={editable ? <ArchiveForm kind="deal" id={deal.id} name={deal.title} /> : undefined}
    >
      {activity ? (
        <RecordSection title="Activity">
          <ActivityTimeline
            entries={history.map((entry) => ({
              id: entry.id,
              actor: { name: entry.actorName },
              verb: entry.verb,
              target: { kind: "this deal" },
              fields: entry.payload.fields,
              occurredAt: entry.occurredAt,
            }))}
          />
        </RecordSection>
      ) : (
        <>
          <NextStep
            deal={deal}
            closed={archived || INACTIVE_STAGES.includes(deal.stage)}
            editable={editable}
          />
          <RecordSection title="Description">
            <p className="relationship-description long-text">
              {deal.description || "No description yet."}
            </p>
          </RecordSection>
          <RecordSection title="Notes">
            <p className="relationship-description long-text">{deal.notes || "No notes yet."}</p>
          </RecordSection>
          <CrmRelatedProjects data={projects} />
        </>
      )}
    </WorkspaceRecord>
  );
}
