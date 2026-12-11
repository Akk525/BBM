"use client";
import { MembershipControl } from "@/app/admin/access/membership-control";
import { useState } from "react";

export function AddTeamMember({
  teamId,
  teamName,
  candidates,
}: { teamId: string; teamName: string; candidates: { id: string; displayName: string }[] }) {
  const [id, setId] = useState("");
  const selected = candidates.find((member) => member.id === id);
  return (
    <div className="team-add-member">
      <label>
        Assign a member
        <select value={id} onChange={(event) => setId(event.target.value)}>
          <option value="">Choose an active member</option>
          {candidates.map((member) => (
            <option key={member.id} value={member.id}>
              {member.displayName}
            </option>
          ))}
        </select>
      </label>
      {selected ? (
        <MembershipControl
          key={selected.id}
          teamId={teamId}
          teamName={teamName}
          memberId={selected.id}
          memberName={selected.displayName}
          initialRole="none"
        />
      ) : null}
      {!candidates.length ? (
        <p className="muted">All active members are already assigned.</p>
      ) : null}
    </div>
  );
}
