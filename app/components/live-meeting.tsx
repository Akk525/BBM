"use client";
import { finishMeetingAction, meetingNoteAction } from "@/app/meeting-actions";
import { saveDecisionAction, saveTaskAction } from "@/app/workspace-actions";
import { plural } from "@/lib/workspace/presentation";
import { ArrowLeftIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { type FormResult, WorkspaceForm } from "./workspace-form";

type Choice = { id: string; name: string };
type Kind = "Decision" | "Action" | "Note";
type Entry = { id: string; kind: Kind; text: string; who?: string };

/**
 * The meeting while it happens: one agenda item, one box to write in. Every entry goes through the
 * same saving rules as the meeting page. Where you are in the agenda lives only in the address.
 */
export function LiveMeeting({
  meetingId,
  title,
  when,
  isBoard,
  agenda,
  written,
  projects,
  teams,
  people,
  canAddActions,
}: {
  meetingId: string;
  title: string;
  when: string;
  isBoard: boolean;
  agenda: string[];
  written: Entry[];
  projects: Choice[];
  teams: Choice[];
  people: Choice[];
  canAddActions: boolean;
}) {
  const items = agenda.length ? agenda : ["Open discussion"];
  const params = useSearchParams();
  const requested = Number.parseInt(params?.get("item") ?? "1", 10) - 1;
  const at = Math.min(items.length, Math.max(0, Number.isNaN(requested) ? 0 : requested));
  const over = at === items.length;
  const go = (index: number) =>
    window.history.replaceState(null, "", `/meetings/${meetingId}?live=1&item=${index + 1}`);
  // A vertical meeting's tasks belong to a project, so without one there is nowhere to put them.
  const kinds: Kind[] =
    canAddActions && (isBoard ? teams.length : projects.length)
      ? ["Decision", "Action", "Note"]
      : ["Decision", "Note"];
  const [kind, setKind] = useState<Kind>("Note");
  const count = (value: Kind) => written.filter((entry) => entry.kind === value).length;

  const finish = async (state: FormResult, form: FormData) => {
    const result = await finishMeetingAction(state, form);
    if (!result.error) go(items.length);
    return result;
  };

  return (
    <main className="workspace-shell live-meeting">
      <div className="workspace-content">
        <header className="page-heading">
          <div className="page-heading-copy">
            <Link className="back-link" href={`/meetings/${meetingId}`}>
              <ArrowLeftIcon aria-hidden="true" />
              Leave the live view
            </Link>
            <h1>{title}</h1>
            <p>
              {when}.{" "}
              {isBoard ? "Only the board can see this." : "Everyone in this vertical can see this."}
            </p>
          </div>
          {over ? (
            <button type="button" className="button button-primary" onClick={() => go(0)}>
              Back to the start
            </button>
          ) : at === items.length - 1 ? (
            <WorkspaceForm
              action={finish}
              label="Finish meeting"
              className="inline-workspace-form"
              tone="primary"
            >
              <input type="hidden" name="meetingId" value={meetingId} />
            </WorkspaceForm>
          ) : (
            <button type="button" className="button button-primary" onClick={() => go(at + 1)}>
              Next item
            </button>
          )}
          <div className="agenda-bars" aria-hidden="true">
            {items.map((item, index) => (
              <i
                // biome-ignore lint/suspicious/noArrayIndexKey: Agenda lines are positions.
                key={index}
                data-state={index < at ? "done" : index === at ? "now" : undefined}
              />
            ))}
          </div>
        </header>
        <div className="live-columns">
          <nav className="live-agenda" aria-label="Agenda">
            <h2>Agenda</h2>
            {items.map((item, index) => (
              <button
                type="button"
                // biome-ignore lint/suspicious/noArrayIndexKey: Agenda lines are positions.
                key={index}
                aria-current={index === at ? "step" : undefined}
                data-done={index < at || undefined}
                onClick={() => go(index)}
              >
                <span aria-hidden="true">{index < at ? "✓" : index + 1}</span>
                {item}
              </button>
            ))}
          </nav>
          <div>
            {over ? (
              <section className="wrap-card">
                <h2>That’s a wrap</h2>
                <p>
                  {plural(count("Decision"), "decision")} and {plural(count("Action"), "action")}{" "}
                  written down.
                  {isBoard && count("Action")
                    ? " Actions stay with the board until you publish them on the meeting page."
                    : ""}
                </p>
                <Link className="button button-secondary" href={`/meetings/${meetingId}`}>
                  Open the full record
                </Link>
              </section>
            ) : (
              <section>
                <p className="muted">Now talking about</p>
                <h2 className="live-now" aria-live="polite">
                  {items[at]}
                </h2>
                <div className="live-entry">
                  <fieldset className="live-kinds">
                    <legend className="sr-only">What are you adding?</legend>
                    {kinds.map((value) => (
                      <label key={value} data-kind={value}>
                        <input
                          type="radio"
                          name="kind"
                          value={value}
                          checked={kind === value}
                          onChange={() => setKind(value)}
                        />
                        {value}
                      </label>
                    ))}
                  </fieldset>
                  {kind === "Decision" ? (
                    <WorkspaceForm
                      key="decision"
                      action={saveDecisionAction}
                      label="Add decision"
                      className="live-form"
                    >
                      <input type="hidden" name="meetingId" value={meetingId} />
                      <label>
                        What was decided?
                        <input name="title" required maxLength={160} />
                      </label>
                      <label>
                        Why?
                        <input name="rationale" required maxLength={2000} />
                      </label>
                    </WorkspaceForm>
                  ) : kind === "Action" ? (
                    <WorkspaceForm
                      key="action"
                      action={saveTaskAction}
                      label="Add action"
                      className="live-form"
                    >
                      <input type="hidden" name="meetingId" value={meetingId} />
                      <input type="hidden" name="status" value="todo" />
                      <input type="hidden" name="priority" value="medium" />
                      <input type="hidden" name="description" value="" />
                      <label>
                        What needs doing?
                        <input name="title" required maxLength={160} />
                      </label>
                      {isBoard ? (
                        <>
                          <input type="hidden" name="projectId" value="" />
                          <Pick
                            label="Who will do it?"
                            name="assigneeId"
                            choices={people}
                            empty="Decide later"
                          />
                          <Pick label="Which vertical?" name="teamId" choices={teams} />
                        </>
                      ) : (
                        <>
                          <input type="hidden" name="assigneeId" value="" />
                          <Pick label="Which project?" name="projectId" choices={projects} />
                        </>
                      )}
                      <label>
                        By when?
                        <input type="date" name="dueDate" />
                      </label>
                    </WorkspaceForm>
                  ) : (
                    <WorkspaceForm
                      key="note"
                      action={meetingNoteAction}
                      label="Add note"
                      className="live-form"
                    >
                      <input type="hidden" name="meetingId" value={meetingId} />
                      <label>
                        What should people remember?
                        <input name="note" required maxLength={2000} />
                      </label>
                    </WorkspaceForm>
                  )}
                </div>
              </section>
            )}
            <section className="live-log" aria-live="polite">
              <h2>{over ? "Everything from this meeting" : "Written down so far"}</h2>
              {written.length ? (
                <ul>
                  {written.map((entry) => (
                    <li key={entry.id}>
                      <span data-kind={entry.kind}>{entry.kind}</span>
                      <p>{entry.text}</p>
                      {entry.who ? <small>{entry.who}</small> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Nothing written down yet.</p>
              )}
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}

function Pick({
  label,
  name,
  choices,
  empty,
}: { label: string; name: string; choices: Choice[]; empty?: string }) {
  return (
    <label>
      {label}
      <select name={name} required={!empty}>
        {empty ? <option value="">{empty}</option> : null}
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name}
          </option>
        ))}
      </select>
    </label>
  );
}
