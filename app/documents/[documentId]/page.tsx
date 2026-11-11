import { ArchiveWorkspace, DocumentForm } from "@/app/components/workspace-forms";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { recordOr404 } from "@/lib/workspace/page";
import { date, label } from "@/lib/workspace/presentation";
import { getContent } from "@/lib/workspace/service";
import { ArrowTopRightIcon } from "@radix-ui/react-icons";
export default async function DocumentPage({
  params,
}: { params: Promise<{ documentId: string }> }) {
  const p = await requirePagePrincipal();
  const { documentId } = await params;
  const detail = await recordOr404(() => getContent(p.memberId, "document", documentId));
  if (detail.kind !== "document") return null;
  const { record, teamName, ownerName, canEdit } = detail;
  return (
    <WorkspaceRecord
      title={record.title}
      description="A linked team resource."
      backHref="/documents"
      backLabel="Documents"
      action={canEdit ? <DocumentForm teams={[]} record={record} /> : undefined}
      properties={[
        { label: "Type", value: label(record.kind) },
        { label: "Team", value: teamName },
        { label: "Owner", value: ownerName ?? "Unavailable" },
        { label: "Updated", value: date(record.updatedAt) },
        { label: "Visibility", value: "Team members and leadership" },
      ]}
    >
      <RecordSection title="Document">
        <p className="record-body">{record.description || "No description provided."}</p>
        <a
          className="button button-primary"
          href={record.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open document <ArrowTopRightIcon aria-hidden="true" />
        </a>
        <p className="relationship-empty document-url">{record.url}</p>
      </RecordSection>
      {canEdit ? (
        <RecordSection title="Record management">
          <ArchiveWorkspace id={record.id} kind="document" />
        </RecordSection>
      ) : null}
    </WorkspaceRecord>
  );
}
