import { ArchiveForm, EditDealForm } from "@/app/components/crm-forms";
import { CrmRelatedProjects } from "@/app/components/project-relationships";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import {
  CrmNotFoundError,
  getOpportunityDetail,
  listCrmOwners,
  listOpportunityActivity,
} from "@/lib/crm/service";
import { getCrmRelatedProjects } from "@/lib/workspace/project-crm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

export default async function OpportunityPage({
  params,
}: {
  params: Promise<{ opportunityId: string }>;
}) {
  const principal = await requirePagePrincipal();
  const { opportunityId } = await params;
  if (!z.string().uuid().safeParse(opportunityId).success) notFound();
  if (!(await authorizeCrm(principal.memberId, "read"))) notFound();

  let detail: Awaited<ReturnType<typeof getOpportunityDetail>>;
  try {
    detail = await getOpportunityDetail(principal.memberId, opportunityId);
  } catch (error) {
    if (error instanceof CrmNotFoundError) notFound();
    throw error;
  }
  const [canWrite, owners, history] = await Promise.all([
    authorizeCrm(principal.memberId, "write"),
    listCrmOwners(principal.memberId),
    listOpportunityActivity(principal.memberId, opportunityId),
  ]);
  const relatedProjects = await getCrmRelatedProjects(
    principal.memberId,
    "opportunity",
    opportunityId,
  );
  const { opportunity, organization, ownerName } = detail;
  const editable = canWrite && !opportunity.archivedAt && !organization.archivedAt;

  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <Link className="back-link" href={`/organizations/${organization.id}`}>
          ← {organization.name}
        </Link>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">Deal · {organization.name}</p>
            <h1>{opportunity.title}</h1>
            <p>{opportunity.description || "No description yet"}</p>
          </div>
          <span className="stage-chip">
            {opportunity.archivedAt ? "Archived" : opportunity.stage.replaceAll("_", " ")}
          </span>
        </div>
        <CrmRelatedProjects data={relatedProjects} />
        <div className="crm-grid">
          <section className="crm-panel">
            <h2>Follow-up</h2>
            <dl className="crm-facts">
              <div>
                <dt>Kind</dt>
                <dd>{opportunity.kind.replaceAll("_", " ")}</dd>
              </div>
              <div>
                <dt>Stage</dt>
                <dd>{opportunity.stage.replaceAll("_", " ")}</dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd>{ownerName ?? "Unassigned"}</dd>
              </div>
              <div>
                <dt>Next follow-up</dt>
                <dd>{opportunity.nextFollowUp ?? "Not scheduled"}</dd>
              </div>
              <div>
                <dt>Notes</dt>
                <dd>{opportunity.notes || "No notes yet"}</dd>
              </div>
            </dl>
            {editable ? (
              <div className="row-actions">
                <EditDealForm record={opportunity} owners={owners} />
                <ArchiveForm kind="deal" id={opportunity.id} name={opportunity.title} />
              </div>
            ) : null}
          </section>
          <section className="crm-panel">
            <h2>Activity</h2>
            {history.length === 0 ? (
              <p className="empty-copy">No activity yet.</p>
            ) : (
              <ol className="activity-list">
                {history.map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.actorName}</strong> {entry.verb} this deal
                    {entry.payload.fields?.length ? (
                      <span> · {entry.payload.fields.join(", ")}</span>
                    ) : null}
                    <time dateTime={entry.occurredAt.toISOString()}>
                      {entry.occurredAt.toLocaleDateString("en-US")}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
