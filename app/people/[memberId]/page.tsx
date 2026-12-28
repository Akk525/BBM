import { MoreActions } from "@/app/components/more-actions";
import {
  AppointmentForm,
  ArchiveMemberForm,
  CorrectAppointmentForm,
  CorrectPeriodForm,
  DeleteInErrorForm,
  LifecycleForm,
  ProfileForm,
  RecordPeriodForm,
  RecordRoleForm,
} from "@/app/components/progression-forms";
import { Badge, EmptyState } from "@/app/components/ui";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { getMemberProfile, getProgressionChoices } from "@/lib/progression/read";
import { formatBoundary } from "@/lib/progression/temporal";
import { seasonLabel } from "@/lib/progression/terms";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";
import type { ReactNode } from "react";

type Profile = Awaited<ReturnType<typeof getMemberProfile>>;
type Period = Profile["verticalHistory"][number] | Profile["projectHistory"][number];

const SOURCE: Record<string, string> = {
  live: "Recorded automatically",
  migration: "Imported",
  manual: "Entered manually",
};
const roleLabel = (role: string) => role.charAt(0).toUpperCase() + role.slice(1);

function Provenance({
  source,
  corrected,
  incomplete,
}: { source: string; corrected: boolean; incomplete: boolean }) {
  return (
    <span className="history-provenance">
      <small>{SOURCE[source] ?? source}</small>
      {corrected ? <Badge tone="info">Corrected</Badge> : null}
      {incomplete ? <Badge tone="warning">Dates incomplete</Badge> : null}
    </span>
  );
}

function HistoryList({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length ? (
    <ol className="history-list">{children}</ol>
  ) : (
    <p className="muted">{empty}</p>
  );
}

function PeriodItem({
  scope,
  period,
  name,
  href,
  canManage,
}: {
  scope: "team" | "project";
  period: Period;
  name: string;
  href?: string;
  canManage: boolean;
}) {
  const context = `${name} membership (${period.display})`;
  return (
    <li className="history-item">
      <div className="history-item-main">
        <strong>{href ? <Link href={href}>{name}</Link> : name}</strong>
        <span className="history-dates">{period.display}</span>
        <Provenance
          source={period.source}
          corrected={period.corrected}
          incomplete={period.datesIncomplete}
        />
      </div>
      {period.roles.length ? (
        <ul className="history-roles" aria-label={`Roles in ${name}`}>
          {period.roles.map((role) => (
            <li key={role.id}>
              <span>{roleLabel(role.role)}</span>
              <span className="history-dates">{role.display}</span>
              <Provenance
                source={role.source}
                corrected={role.corrected}
                incomplete={role.datesIncomplete}
              />
              {canManage ? (
                <span className="history-actions">
                  <CorrectPeriodForm
                    scope={scope}
                    kind="role"
                    id={role.id}
                    interval={role.interval}
                    context={`${roleLabel(role.role)} role in ${name}`}
                  />
                  {role.source === "manual" ? (
                    <MoreActions label={`More actions for the ${role.role} role in ${name}`}>
                      <DeleteInErrorForm
                        operation="delete_period"
                        hidden={{ scope, kind: "role", id: role.id }}
                        context={`the ${role.role} role in ${name}`}
                      />
                    </MoreActions>
                  ) : null}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canManage ? (
        <div className="history-actions">
          {period.source === "manual" ? (
            <RecordRoleForm scope={scope} periodId={period.id} context={context} />
          ) : null}
          <CorrectPeriodForm
            scope={scope}
            kind="period"
            id={period.id}
            interval={period.interval}
            context={context}
          />
          {period.source === "manual" ? (
            <MoreActions label={`More actions for ${context}`}>
              <DeleteInErrorForm
                operation="delete_period"
                hidden={{ scope, kind: "period", id: period.id }}
                context={context}
              />
            </MoreActions>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export default async function MemberProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ memberId: string }>;
  searchParams?: Promise<{ tab?: string | string[] }>;
}) {
  const p = await requirePagePrincipal();
  const { memberId } = await params;
  const profile = await recordOr404(() => getMemberProfile(p.memberId, memberId));
  const tabIds = ["overview", "positions", "history", ...(profile.personal ? ["lifecycle"] : [])];
  const rawTab = (await searchParams)?.tab;
  const requestedTab = typeof rawTab === "string" ? rawTab : "overview";
  const tab = tabIds.includes(requestedTab) ? requestedTab : "overview";
  const base = `/people/${profile.member.id}`;
  const ongoing = (entry: { interval: { end: { state: string } } }) =>
    entry.interval.end.state === "ongoing";
  const tabs = [
    { id: "overview", label: "Overview", count: undefined },
    { id: "positions", label: "Positions", count: profile.appointments.length },
    {
      id: "history",
      label: "History",
      count: profile.verticalHistory.length + profile.projectHistory.length,
    },
    ...(profile.personal ? [{ id: "lifecycle", label: "Lifecycle", count: undefined }] : []),
  ].map((entry) => ({
    label: entry.label,
    count: entry.count,
    href: entry.id === "overview" ? base : `${base}?tab=${entry.id}`,
    active: entry.id === tab,
  }));
  const choices = profile.canManage
    ? await recordOr404(() => getProgressionChoices(p.memberId))
    : null;
  const term = (value: { year: number; season: string } | null) =>
    value ? seasonLabel(value.year, value.season as "spring" | "summer" | "fall") : "Not recorded";
  const current = profile.appointments.filter((entry) => entry.interval.end.state === "ongoing");
  const properties: { label: string; value: ReactNode }[] = [
    {
      label: "Current positions",
      value: current.length
        ? current.map((entry) => <Badge key={entry.id}>{entry.title}</Badge>)
        : "None",
    },
  ];
  if (profile.personal) {
    const latest = profile.personal.lifecycle.at(-1);
    properties.push(
      { label: "Lifecycle", value: latest ? roleLabel(latest.stage) : "Not recorded" },
      { label: "Joined cohort", value: term(profile.personal.cohort) },
      { label: "Expected graduation", value: term(profile.personal.expectedGraduation) },
    );
  }
  if (profile.account?.archived)
    properties.push({ label: "Account", value: <Badge tone="warning">Archived</Badge> });
  return (
    <WorkspaceRecord
      title={profile.member.displayName}
      backHref="/people"
      backLabel="People"
      description="Member"
      tabs={tabs}
      management={
        profile.account && !profile.account.archived ? (
          <ArchiveMemberForm memberId={profile.member.id} name={profile.member.displayName} />
        ) : undefined
      }
      properties={properties}
    >
      {tab === "overview" ? (
        <>
          <RecordSection title="Current positions">
            {current.length ? (
              <ul className="history-list">
                {current.map((entry) => (
                  <li key={entry.id}>
                    <Link href={`/people/positions/${entry.positionId}`}>{entry.title}</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No current positions.</p>
            )}
          </RecordSection>
          <RecordSection title="Current verticals">
            {profile.verticalHistory.filter(ongoing).length ? (
              <ul className="history-list">
                {profile.verticalHistory.filter(ongoing).map((entry) => (
                  <li key={entry.id}>
                    <Link href={`/teams/${entry.teamId}`}>{entry.teamName}</Link>
                    {entry.roles.find(ongoing) ? (
                      <span className="history-dates">
                        {" "}
                        {roleLabel(entry.roles.find(ongoing)?.role ?? "")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="relationship-empty">No current verticals.</p>
            )}
          </RecordSection>
          <RecordSection title="Current projects">
            {profile.projectHistory.filter(ongoing).length ? (
              <ul className="history-list">
                {profile.projectHistory.filter(ongoing).map((entry) => (
                  <li key={entry.id}>
                    <Link href={`/projects/${entry.projectId}`}>{entry.projectName}</Link>
                    {entry.roles.find(ongoing) ? (
                      <span className="history-dates">
                        {" "}
                        {roleLabel(entry.roles.find(ongoing)?.role ?? "")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="relationship-empty">No current projects.</p>
            )}
          </RecordSection>
        </>
      ) : null}
      {tab === "positions" ? (
        <RecordSection
          title="Positions"
          action={
            choices ? (
              <AppointmentForm
                memberId={profile.member.id}
                positions={choices.positions.map((entry) => ({ id: entry.id, name: entry.title }))}
              />
            ) : undefined
          }
        >
          <HistoryList empty="No positions recorded.">
            {profile.appointments.map((entry) => (
              <li className="history-item" key={entry.id}>
                <div className="history-item-main">
                  <strong>
                    <Link href={`/people/positions/${entry.positionId}`}>{entry.title}</Link>
                  </strong>
                  <span className="history-dates">{entry.display}</span>
                  {entry.title !== entry.positionTitle ? (
                    <small>Now titled {entry.positionTitle}</small>
                  ) : null}
                  <Provenance
                    source={entry.source}
                    corrected={entry.corrected}
                    incomplete={entry.datesIncomplete}
                  />
                </div>
                {profile.canManage ? (
                  <div className="history-actions">
                    <CorrectAppointmentForm
                      id={entry.id}
                      title={entry.title}
                      interval={entry.interval}
                      context={`${entry.title} appointment`}
                    />
                    <MoreActions label={`More actions for ${entry.title}`}>
                      <DeleteInErrorForm
                        operation="delete_appointment"
                        hidden={{ id: entry.id }}
                        context={`the ${entry.title} appointment`}
                      />
                    </MoreActions>
                  </div>
                ) : null}
              </li>
            ))}
          </HistoryList>
        </RecordSection>
      ) : null}
      {tab === "history" ? (
        <>
          <RecordSection
            title="Vertical history"
            action={
              choices ? (
                <RecordPeriodForm
                  scope="team"
                  memberId={profile.member.id}
                  choices={choices.teams.map((entry) => ({ id: entry.id, name: entry.name }))}
                />
              ) : undefined
            }
          >
            <HistoryList empty="No vertical history recorded.">
              {profile.verticalHistory.map((period) => (
                <PeriodItem
                  key={period.id}
                  scope="team"
                  period={period}
                  name={period.teamName}
                  href={`/teams/${period.teamId}`}
                  canManage={profile.canManage}
                />
              ))}
            </HistoryList>
          </RecordSection>
          <RecordSection
            title="Project history"
            action={
              choices ? (
                <RecordPeriodForm
                  scope="project"
                  memberId={profile.member.id}
                  choices={choices.projects.map((entry) => ({ id: entry.id, name: entry.name }))}
                />
              ) : undefined
            }
          >
            <HistoryList empty="No project history you can view.">
              {profile.projectHistory.map((period) => (
                <PeriodItem
                  key={period.id}
                  scope="project"
                  period={period}
                  name={period.projectName}
                  href={`/projects/${period.projectId}`}
                  canManage={profile.canManage}
                />
              ))}
            </HistoryList>
          </RecordSection>
        </>
      ) : null}
      {tab === "lifecycle" && profile.personal ? (
        <RecordSection
          title="Lifecycle and cohort"
          action={
            profile.canManage ? (
              <span className="history-actions">
                <LifecycleForm memberId={profile.member.id} />
                <ProfileForm
                  memberId={profile.member.id}
                  cohort={profile.personal.cohort}
                  expectedGraduation={profile.personal.expectedGraduation}
                />
              </span>
            ) : undefined
          }
        >
          <p className="field-hint">
            Visible only to this member, leadership and administrators. Lifecycle never changes
            access.
          </p>
          {profile.personal.lifecycle.length ? (
            <ol className="history-list">
              {profile.personal.lifecycle.map((entry) => (
                <li className="history-item" key={entry.id}>
                  <div className="history-item-main">
                    <strong>{roleLabel(entry.stage)}</strong>
                    <span className="history-dates">from {formatBoundary(entry.effective)}</span>
                  </div>
                  {profile.canManage ? (
                    <div className="history-actions">
                      <LifecycleForm memberId={profile.member.id} record={entry} />
                      <MoreActions label={`More actions for the ${entry.stage} lifecycle entry`}>
                        <DeleteInErrorForm
                          operation="delete_lifecycle"
                          hidden={{ id: entry.id }}
                          context={`the ${entry.stage} lifecycle entry`}
                        />
                      </MoreActions>
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState
              title="No lifecycle stages recorded"
              description="Stages are entered by administrators."
              subject="member"
            />
          )}
        </RecordSection>
      ) : null}
    </WorkspaceRecord>
  );
}
