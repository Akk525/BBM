import { AppointmentForm } from "@/app/components/progression-forms";
import { Badge } from "@/app/components/ui";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { getPositionHistory, getProgressionChoices } from "@/lib/progression/read";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";

export default async function PositionHistoryPage({
  params,
}: { params: Promise<{ positionId: string }> }) {
  const p = await requirePagePrincipal();
  const { positionId } = await params;
  const { position, appointments, canManage } = await recordOr404(() =>
    getPositionHistory(p.memberId, positionId),
  );
  const choices =
    canManage && !position.archived
      ? await recordOr404(() => getProgressionChoices(p.memberId))
      : null;
  return (
    <WorkspaceRecord
      title={position.title}
      description="Position history"
      backHref="/members/positions"
      backLabel="Positions"
      properties={[
        { label: "Vertical", value: position.teamName ?? "Organization-wide" },
        { label: "Seats", value: position.seatLimit === null ? "Unlimited" : position.seatLimit },
        {
          label: "Status",
          value: position.archived ? <Badge tone="warning">Archived</Badge> : "Active",
        },
      ]}
    >
      <RecordSection
        title="Holders"
        action={
          choices ? (
            <AppointmentForm positionId={position.id} members={choices.members} />
          ) : undefined
        }
      >
        {appointments.length ? (
          <ol className="history-list">
            {appointments.map((entry) => (
              <li className="history-item" key={entry.id}>
                <div className="history-item-main">
                  <strong>
                    <Link href={`/members/${entry.memberId}`}>{entry.displayName}</Link>
                  </strong>
                  <span className="history-dates">{entry.display}</span>
                  {entry.title !== position.title ? <small>Titled {entry.title}</small> : null}
                  {entry.uncertainOverlap ? (
                    <Badge tone="info">Dates may overlap another holder</Badge>
                  ) : null}
                  {entry.datesIncomplete ? <Badge tone="warning">Dates incomplete</Badge> : null}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">No one has held this position yet.</p>
        )}
      </RecordSection>
    </WorkspaceRecord>
  );
}
