"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { CheckIcon, Cross2Icon } from "@radix-ui/react-icons";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState, useTransition } from "react";
type Role = "none" | "member" | "lead";
export function MembershipControl({
  memberId,
  memberName,
  teamId,
  teamName,
  initialRole,
  onBusyChange,
}: {
  memberId: string;
  memberName: string;
  teamId: string;
  teamName: string;
  initialRole: Role;
  onBusyChange?: (teamId: string, busy: boolean) => void;
}) {
  const [role, setRole] = useState<Role>(initialRole);
  const [saved, setSaved] = useState(initialRole);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const busy = pending || refreshing;
  useEffect(() => {
    onBusyChange?.(teamId, busy);
    return () => onBusyChange?.(teamId, false);
  }, [busy, onBusyChange, teamId]);
  useEffect(() => {
    setRole(initialRole);
    setSaved(initialRole);
  }, [initialRole]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || role === saved) return;
    if (role === "none" && saved !== "none" && !confirmed.current) {
      setConfirm(true);
      return;
    }
    confirmed.current = false;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/team-memberships", {
        method: "POST",
        body: new FormData(event.currentTarget),
      });
      if (
        !response.ok ||
        (response.redirected && new URL(response.url).pathname !== "/admin/access")
      )
        throw new Error(
          response.status === 403
            ? "Your access has changed. Refresh before trying again."
            : "Could not save this assignment. Try again.",
        );
      setSaved(role);
      setNotice(role === "none" ? "Access revoked" : "Saved");
      startRefresh(() => router.refresh());
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save this assignment. Try again.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="membership-cell">
      <form
        ref={form}
        className="membership-form"
        action="/api/admin/team-memberships"
        method="post"
        onSubmit={submit}
        aria-busy={busy}
        aria-label={`${memberName}: ${teamName}`}
      >
        <input type="hidden" name="memberId" value={memberId} />
        <input type="hidden" name="teamId" value={teamId} />
        <select
          aria-label={`Role for ${memberName} in ${teamName}`}
          name="role"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          value={role}
          disabled={busy}
          className={saved === "none" ? "role-select unassigned" : "role-select"}
          onChange={(event) => {
            setRole(event.target.value as Role);
            setError("");
            setNotice("");
          }}
        >
          <option value="none">No access</option>
          <option value="member">Member</option>
          <option value="lead">Lead</option>
        </select>
        <button
          className="icon-button save-role"
          type="submit"
          disabled={busy || role === saved}
          aria-label={`Save ${memberName}'s ${teamName} role`}
          title="Save role"
        >
          {busy ? <span className="pending-dot" /> : <CheckIcon />}
        </button>
      </form>
      {notice ? <output className="save-notice">{notice}</output> : null}
      {error ? (
        <span id={errorId} className="field-error" role="alert">
          {error}
        </span>
      ) : null}
      <Dialog.Root open={confirm} onOpenChange={setConfirm}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancel.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              form.current?.querySelector<HTMLButtonElement>("button")?.focus();
            }}
          >
            <div className="dialog-header">
              <Dialog.Title>Revoke vertical access?</Dialog.Title>
              <Dialog.Close asChild>
                <button className="icon-button" type="button" aria-label="Close confirmation">
                  <Cross2Icon />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Description>
              Remove {memberName} from {teamName}? Other vertical assignments and organization
              permissions will remain unchanged.
            </Dialog.Description>
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button ref={cancel} className="button button-secondary" type="button">
                  Cancel
                </button>
              </Dialog.Close>
              <button
                className="button button-danger"
                type="button"
                onClick={() => {
                  confirmed.current = true;
                  setConfirm(false);
                  form.current?.requestSubmit();
                }}
              >
                Revoke access
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
