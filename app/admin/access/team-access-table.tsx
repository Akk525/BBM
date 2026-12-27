"use client";

import {
  Avatar,
  Badge,
  DirectorySearch,
  DirectorySort,
  EmptyState,
  ScrollRegion,
} from "@/app/components/ui";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon, Cross2Icon } from "@radix-ui/react-icons";
import { useCallback, useRef, useState } from "react";
import { MembershipControl } from "./membership-control";
import { type OrgPermission, PermissionForm } from "./permission-form";

type Member = { id: string; displayName: string; orgPermission: OrgPermission; wallets?: string[] };
type Team = { id: string; name: string };
type Membership = { teamId: string; memberId: string; role: "lead" | "member" };

export function TeamAccessTable({
  members,
  teams,
  memberships,
  initialTeam = "",
}: {
  initialTeam?: string;
  members: Member[];
  teams: Team[];
  memberships: Membership[];
}) {
  const [search, setSearch] = useState("");
  const [teamFilter, setTeamFilter] = useState(initialTeam);
  const [roleFilter, setRoleFilter] = useState("");
  const [descending, setDescending] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const selected = members.find((member) => member.id === selectedId);
  const visible = members
    .filter((member) => {
      const assignments = memberships.filter((entry) => entry.memberId === member.id);
      const names = teams
        .filter((team) => assignments.some((entry) => entry.teamId === team.id))
        .map((team) => team.name);
      return (
        `${member.displayName} ${member.orgPermission} ${names.join(" ")} ${member.wallets?.join(" ") ?? ""}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()) &&
        (!teamFilter || assignments.some((entry) => entry.teamId === teamFilter)) &&
        (!roleFilter || member.orgPermission === roleFilter)
      );
    })
    .sort((a, b) => (descending ? -1 : 1) * a.displayName.localeCompare(b.displayName));
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const onBusyChange = useCallback((teamId: string, busy: boolean) => {
    setSaving((previous) => {
      if (previous.has(teamId) === busy) return previous;
      const next = new Set(previous);
      if (busy) next.add(teamId);
      else next.delete(teamId);
      return next;
    });
  }, []);
  const busy = saving.size > 0;
  const clear = () => {
    setSearch("");
    setTeamFilter("");
    setRoleFilter("");
  };
  return (
    <Dialog.Root
      open={Boolean(selected)}
      onOpenChange={(open) => {
        if (!open && !busy) setSelectedId(null);
      }}
    >
      <section className="directory" aria-label="Member directory">
        <div className="directory-toolbar">
          <DirectorySearch
            label="Find a member"
            placeholder="Search members…"
            value={search}
            onChange={setSearch}
          />
          <div className="directory-filters">
            <label>
              <span className="sr-only">Filter members by vertical</span>
              <select
                aria-label="Filter members by vertical"
                value={teamFilter}
                onChange={(event) => setTeamFilter(event.target.value)}
              >
                <option value="">All verticals</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Filter organization role</span>
              <select
                aria-label="Filter organization role"
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value)}
              >
                <option value="">All roles</option>
                {Array.from(new Set(members.map((member) => member.orgPermission)))
                  .sort()
                  .map((role) => (
                    <option key={role} value={role}>
                      {role[0]?.toUpperCase()}
                      {role.slice(1)}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <DirectorySort label="Sort members" descending={descending} onChange={setDescending} />
        </div>
        <div className="data-panel">
          {visible.length === 0 ? (
            <EmptyState
              title={members.length ? "No members found" : "No active members"}
              description={
                members.length
                  ? "Try another name, team or organization role."
                  : "Active members appear here after access is approved."
              }
              action={
                members.length ? (
                  <button className="button button-secondary" type="button" onClick={clear}>
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          ) : (
            <ScrollRegion label="Organization members">
              <table className="data-table directory-table members-directory">
                <caption className="sr-only">Active members and their vertical assignments</caption>
                <thead>
                  <tr>
                    <th scope="col" aria-sort={descending ? "descending" : "ascending"}>
                      <button
                        className="sort-button"
                        type="button"
                        onClick={() => setDescending((value) => !value)}
                      >
                        Name {descending ? <ArrowDownIcon /> : <ArrowUpIcon />}
                      </button>
                    </th>
                    <th scope="col">Organization role</th>
                    <th scope="col">Verticals</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((member) => {
                    const assigned = memberships.filter((entry) => entry.memberId === member.id);
                    return (
                      <tr key={member.id} data-selected={selectedId === member.id || undefined}>
                        <th scope="row">
                          <button
                            className="directory-member-trigger person-cell"
                            type="button"
                            aria-label={`Manage access for ${member.displayName}`}
                            onClick={(event) => {
                              trigger.current = event.currentTarget;
                              setSelectedId(member.id);
                            }}
                          >
                            <Avatar name={member.displayName} />
                            <span>
                              <strong>{member.displayName}</strong>
                              <small className="admin-identity">
                                {member.wallets?.length
                                  ? member.wallets.map((address) => (
                                      <span key={address} title={address}>
                                        {address.slice(0, 8)}…{address.slice(-6)}
                                      </span>
                                    ))
                                  : "No wallet linked"}
                              </small>
                            </span>
                          </button>
                        </th>
                        <td data-label="Organization role">
                          <Badge>{member.orgPermission}</Badge>
                        </td>
                        <td data-label="Verticals">
                          <div className="team-badges">
                            {assigned.length ? (
                              teams
                                .filter((team) =>
                                  assigned.some((entry) => entry.teamId === team.id),
                                )
                                .map((team) => (
                                  <Badge key={team.id}>
                                    {team.name} ·{" "}
                                    {assigned.find((entry) => entry.teamId === team.id)?.role}
                                  </Badge>
                                ))
                            ) : (
                              <span className="muted">No verticals assigned</span>
                            )}
                          </div>
                        </td>
                        <td data-label="Status">
                          <span className="status-label" data-tone="success">
                            Active
                          </span>
                        </td>
                        <td data-label="Access">
                          <button
                            className="row-action"
                            type="button"
                            aria-label={`Edit ${member.displayName}'s access`}
                            onClick={(event) => {
                              trigger.current = event.currentTarget;
                              setSelectedId(member.id);
                            }}
                          >
                            Manage access <ChevronRightIcon aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollRegion>
          )}
        </div>
        <div className="directory-footer">
          <output>
            {visible.length} of {members.length} members
          </output>
          <span>Vertical roles are separate from organization permissions.</span>
        </div>
      </section>
      <Dialog.Portal>
        <Dialog.Overlay className="drawer-overlay" />
        <Dialog.Content
          className="record-drawer"
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (busy) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus();
          }}
        >
          <div className="record-drawer-header">
            <div>
              <span className="eyebrow">Admin</span>
              <Dialog.Title>Member access</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                className="icon-button"
                type="button"
                disabled={busy}
                aria-label="Close access editor"
              >
                <Cross2Icon />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="drawer-description">
            Manage the organization permission and vertical assignments for {selected?.displayName}.
          </Dialog.Description>
          {selected ? (
            <>
              <div className="drawer-person person-cell">
                <Avatar name={selected.displayName} />
                <span>
                  <strong>{selected.displayName}</strong>
                  <small className="capitalize">{selected.orgPermission}</small>
                </span>
              </div>
              {selected.wallets?.length ? (
                <div className="admin-wallets">
                  <h3>Wallet identities</h3>
                  {selected.wallets.map((address) => (
                    <code key={address}>{address}</code>
                  ))}
                </div>
              ) : null}
              <div className="drawer-section-heading">
                <h3>Organization permission</h3>
                <PermissionForm
                  memberId={selected.id}
                  name={selected.displayName}
                  current={selected.orgPermission}
                />
              </div>
              <div className="drawer-section-heading">
                <h3>Vertical assignments</h3>
                <span>
                  {memberships.filter((entry) => entry.memberId === selected.id).length} assigned ·{" "}
                  {teams.length} available
                </span>
              </div>
              <div className="access-editor-list">
                {teams.length ? (
                  [...teams]
                    .sort(
                      (a, b) =>
                        Number(
                          memberships.some(
                            (entry) => entry.memberId === selected.id && entry.teamId === b.id,
                          ),
                        ) -
                        Number(
                          memberships.some(
                            (entry) => entry.memberId === selected.id && entry.teamId === a.id,
                          ),
                        ),
                    )
                    .map((team) => (
                      <div className="access-editor-row" key={team.id}>
                        <span>{team.name}</span>
                        <MembershipControl
                          key={`${selected.id}:${team.id}`}
                          memberId={selected.id}
                          memberName={selected.displayName}
                          teamId={team.id}
                          teamName={team.name}
                          initialRole={
                            memberships.find(
                              (entry) => entry.memberId === selected.id && entry.teamId === team.id,
                            )?.role ?? "none"
                          }
                          onBusyChange={onBusyChange}
                        />
                      </div>
                    ))
                ) : (
                  <p className="muted">No verticals have been configured.</p>
                )}
              </div>
              <p className="drawer-help">
                Select a role, then save that assignment. Revoking access removes only the selected
                vertical membership.
              </p>
              <p className="drawer-help">
                Education is the vertical of internal instructors and teaching assistants.
              </p>
            </>
          ) : null}
          <div className="record-drawer-footer">
            <output>{busy ? "Saving changes…" : "Changes are saved per team."}</output>
            <Dialog.Close asChild>
              <button className="button button-secondary" type="button" disabled={busy}>
                Done
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
