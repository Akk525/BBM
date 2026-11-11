import { ArchiveWorkspace, EventForm } from "@/app/components/workspace-forms";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { recordOr404 } from "@/lib/workspace/page";
import { timestamp } from "@/lib/workspace/presentation";
import { getContent } from "@/lib/workspace/service";
export default async function EventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const p = await requirePagePrincipal();
  const { eventId } = await params;
  const detail = await recordOr404(() => getContent(p.memberId, "event", eventId));
  if (detail.kind !== "event") return null;
  const { record, canEdit, teamName, ownerName } = detail;
  return (
    <WorkspaceRecord
      title={record.title}
      description="Event details and schedule."
      backHref="/calendar"
      backLabel="Calendar"
      action={canEdit ? <EventForm teams={[]} record={record} /> : undefined}
      properties={[
        { label: "Team", value: teamName },
        { label: "Owner", value: ownerName ?? "Unavailable" },
        { label: "Starts", value: timestamp(record.startsAt) },
        { label: "Ends", value: timestamp(record.endsAt) },
        { label: "Location", value: record.location || "Not specified" },
      ]}
    >
      <RecordSection title="About">
        <p className="record-body">{record.description || "No description provided."}</p>
      </RecordSection>
      {canEdit ? (
        <RecordSection title="Record management">
          <ArchiveWorkspace kind="event" id={record.id} />
        </RecordSection>
      ) : null}
    </WorkspaceRecord>
  );
}
