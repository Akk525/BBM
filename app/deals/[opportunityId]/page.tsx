import { ConfirmSubmit } from "@/app/components/confirm-submit";
import { FormDialog } from "@/app/components/form-dialog";
import { PendingSubmit } from "@/app/components/pending-submit";
import { CrmRelatedProjects } from "@/app/components/project-relationships";
import { archiveOpportunityAction, updateOpportunityAction } from "@/app/crm-actions";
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
const KINDS = [
  "sponsorship",
  "collaboration",
  "workshop",
  "grant",
  "technical_partnership",
  "event",
] as const;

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
            <p className="eyebrow">Opportunity · {organization.name}</p>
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
              <FormDialog
                title="Edit opportunity"
                description="Update ownership, pipeline stage and the next follow-up."
                trigger="Edit opportunity"
              >
                <form className="crm-form" action={updateOpportunityAction}>
                  <input type="hidden" name="opportunityId" value={opportunity.id} />
                  <label>
                    Title{" "}
                    <input name="title" defaultValue={opportunity.title} maxLength={160} required />
                  </label>
                  <label>
                    Kind
                    <select name="kind" defaultValue={opportunity.kind}>
                      {KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {kind.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Stage
                    <select name="stage" defaultValue={opportunity.stage}>
                      {STAGES.map((stage) => (
                        <option key={stage} value={stage}>
                          {stage.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Owner
                    <select name="ownerId" defaultValue={opportunity.ownerId ?? ""}>
                      <option value="">Unassigned</option>
                      {owners.map((owner) => (
                        <option key={owner.id} value={owner.id}>
                          {owner.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Next follow-up{" "}
                    <input
                      name="nextFollowUp"
                      type="date"
                      defaultValue={opportunity.nextFollowUp ?? ""}
                    />
                  </label>
                  <label>
                    Description{" "}
                    <textarea
                      name="description"
                      rows={3}
                      maxLength={4000}
                      defaultValue={opportunity.description}
                    />
                  </label>
                  <label>
                    Notes{" "}
                    <textarea
                      name="notes"
                      rows={5}
                      maxLength={4000}
                      defaultValue={opportunity.notes}
                    />
                  </label>
                  <PendingSubmit className="primary-button">Save opportunity</PendingSubmit>
                </form>
              </FormDialog>
            ) : null}
            {editable ? (
              <details className="archive-control">
                <summary>Archive opportunity</summary>
                <p>It will leave the active pipeline and remain in the organization history.</p>
                <form action={archiveOpportunityAction}>
                  <input type="hidden" name="opportunityId" value={opportunity.id} />
                  <ConfirmSubmit description="This record will leave active views and remain available in history.">
                    Archive opportunity
                  </ConfirmSubmit>
                </form>
              </details>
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
                    <strong>{entry.actorName}</strong> {entry.verb} this opportunity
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
