import { date, label } from "@/lib/workspace/presentation";
import type { getCrmRelatedProjects, getProjectRelationships } from "@/lib/workspace/project-crm";
import Link from "next/link";
import { projectRelationshipAction } from "../project-relationship-actions";
import { FormDialog } from "./form-dialog";
import { Badge } from "./ui";
import { WorkspaceForm } from "./workspace-form";
import { RecordSection } from "./workspace-record";

function TypeChoice({
  name = "relationshipType",
  value = "partner",
}: { name?: string; value?: string }) {
  return (
    <label>
      Relationship type
      <select aria-label="Relationship type" name={name} defaultValue={value} required>
        {["partner", "sponsor", "host"].map((type) => (
          <option key={type} value={type}>
            {label(type)}
          </option>
        ))}
      </select>
    </label>
  );
}
function Scope({ projectId, operation }: { projectId: string; operation: string }) {
  return (
    <>
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="operation" value={operation} />
    </>
  );
}
export function ProjectRelationships({
  projectId,
  data,
}: { projectId: string; data: Awaited<ReturnType<typeof getProjectRelationships>> }) {
  if (!data) return null;
  return (
    <RecordSection title="Relationships">
      <p className="relationship-empty">
        Links reference existing CRM records. An opportunity link does not establish a partner,
        sponsor or host relationship.
      </p>
      <div className="project-crm-heading">
        <h3>Organizations</h3>
        {data.canManage && data.organizationChoices.length ? (
          <FormDialog
            title="Link organization"
            trigger="Link organization"
            description="Choose an existing organization and its explicit relationship to this project."
          >
            <WorkspaceForm action={projectRelationshipAction} label="Link organization">
              <Scope projectId={projectId} operation="link_organization" />
              <label>
                Organization
                <select aria-label="Organization" name="organizationId" required>
                  <option value="">Choose an organization</option>
                  {data.organizationChoices.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
              <TypeChoice />
            </WorkspaceForm>
          </FormDialog>
        ) : null}
      </div>
      {data.organizations.length ? (
        <ul className="relationship-records project-crm-records">
          {data.organizations.map((row) => (
            <li key={`${row.id}-${row.relationshipType}`}>
              <div>
                <Link href={`/crm/${row.id}`}>
                  <strong>{row.name}</strong>
                </Link>
                <small>
                  Relationship owner: {row.ownerName ?? "Unassigned"}
                  {row.archivedAt ? " · Archived" : ""}
                </small>
              </div>
              <Badge>{label(row.relationshipType)}</Badge>
              {data.canManage ? (
                <FormDialog
                  title={`Manage ${row.name} relationship`}
                  trigger={`Manage ${label(row.relationshipType).toLowerCase()} link`}
                  description="Change this association or remove the link. The organization record is preserved."
                >
                  {!row.archivedAt ? (
                    <WorkspaceForm action={projectRelationshipAction} label="Save relationship">
                      <Scope projectId={projectId} operation="change_type" />
                      <input type="hidden" name="organizationId" value={row.id} />
                      <input type="hidden" name="relationshipType" value={row.relationshipType} />
                      <TypeChoice name="nextType" value={row.relationshipType} />
                    </WorkspaceForm>
                  ) : null}
                  <WorkspaceForm
                    action={projectRelationshipAction}
                    label="Remove organization link"
                  >
                    <Scope projectId={projectId} operation="unlink_organization" />
                    <input type="hidden" name="organizationId" value={row.id} />
                    <input type="hidden" name="relationshipType" value={row.relationshipType} />
                  </WorkspaceForm>
                </FormDialog>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="relationship-empty">No organizations linked.</p>
      )}
      <div className="project-crm-heading">
        <h3>Opportunities</h3>
        {data.canManage && data.opportunityChoices.length ? (
          <FormDialog
            title="Link opportunity"
            trigger="Link opportunity"
            description="Link an existing opportunity. Its stage, owner, notes and follow-up remain in CRM."
          >
            <WorkspaceForm action={projectRelationshipAction} label="Link opportunity">
              <Scope projectId={projectId} operation="link_opportunity" />
              <label>
                Opportunity
                <select aria-label="Opportunity" name="opportunityId" required>
                  <option value="">Choose an opportunity</option>
                  {data.opportunityChoices.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} · {row.organizationName}
                    </option>
                  ))}
                </select>
              </label>
            </WorkspaceForm>
          </FormDialog>
        ) : null}
      </div>
      {data.opportunities.length ? (
        <ul className="relationship-records project-crm-records">
          {data.opportunities.map((row) => (
            <li key={row.id}>
              <div>
                <Link href={`/crm/opportunities/${row.id}`}>
                  <strong>{row.title}</strong>
                </Link>
                <small>
                  {row.organizationName} · {row.ownerName ?? "Unassigned"}
                </small>
                <small>
                  Follow-up: {date(row.nextFollowUp)}
                  {row.archivedAt || row.organizationArchivedAt ? " · Archived" : ""}
                </small>
              </div>
              <Badge>{label(row.stage)}</Badge>
              {data.canManage ? (
                <FormDialog
                  title={`Remove ${row.title} link`}
                  trigger="Remove opportunity link"
                  description="Remove only this project association. The opportunity and organization records remain intact."
                >
                  <WorkspaceForm action={projectRelationshipAction} label="Remove opportunity link">
                    <Scope projectId={projectId} operation="unlink_opportunity" />
                    <input type="hidden" name="opportunityId" value={row.id} />
                  </WorkspaceForm>
                </FormDialog>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="relationship-empty">No opportunities linked.</p>
      )}
    </RecordSection>
  );
}
export function CrmRelatedProjects({
  data,
}: { data: Awaited<ReturnType<typeof getCrmRelatedProjects>> }) {
  return (
    <RecordSection title="Related projects">
      <ul className="relationship-records project-crm-records">
        {data.organizations.map((row) => (
          <li key={`${row.id}-${row.relationshipType}`}>
            <Link href={`/projects/${row.id}`}>
              <strong>{row.name}</strong>
              <small>
                {label(row.relationshipType)} · {label(row.status)}
              </small>
            </Link>
          </li>
        ))}
        {data.opportunities.map((row) => (
          <li key={`${row.id}-${row.opportunityId}`}>
            <div>
              <Link href={`/projects/${row.id}`}>
                <strong>{row.name}</strong>
              </Link>
              <small>
                Via{" "}
                <Link href={`/crm/opportunities/${row.opportunityId}`}>{row.opportunityTitle}</Link>{" "}
                · {label(row.status)}
              </small>
            </div>
          </li>
        ))}
      </ul>
      {!data.organizations.length && !data.opportunities.length ? (
        <p className="relationship-empty">No related projects available to you.</p>
      ) : null}
    </RecordSection>
  );
}
