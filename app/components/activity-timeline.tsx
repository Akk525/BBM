import { Avatar } from "./ui";

/** The actor is a plain descriptor, so later non-member actors need no change here. */
export type TimelineEntry = {
  id: string;
  actor: { name: string };
  verb: string;
  /** What changed, such as "deal" and its name. */
  target: { kind: string; name?: string };
  fields?: string[];
  occurredAt: Date;
};

const VERBS: Record<string, string> = {
  created: "added",
  followed_up: "followed up on",
};
const FIELDS: Record<string, string> = {
  displayName: "Name",
  relationshipOwnerId: "Owner",
  ownerId: "Owner",
  nextFollowUp: "Next follow-up",
  nextStep: "Next step",
  mainContactId: "Main contact",
  kind: "Type",
};
const fieldLabel = (field: string) =>
  FIELDS[field] ?? field.charAt(0).toUpperCase() + field.slice(1).replaceAll("_", " ");

/** Older entries also list the record's own ID, which was never an edit. */
const isEdit = (field: string) => !["opportunityId", "organizationId", "contactId"].includes(field);

/** Who changed what, and when. Changed fields are named; their values are never shown. */
export function ActivityTimeline({ entries }: { entries: TimelineEntry[] }) {
  if (!entries.length) return <p className="relationship-empty">No activity recorded yet.</p>;
  return (
    <ol className="relationship-activity-list">
      {entries.map((entry) => {
        const fields = (entry.fields ?? []).filter(isEdit).map(fieldLabel);
        return (
          <li key={entry.id}>
            <Avatar name={entry.actor.name} />
            <div>
              <p>
                <strong>{entry.actor.name}</strong> {VERBS[entry.verb] ?? entry.verb}{" "}
                {entry.target.kind}
                {entry.target.name ? (
                  <>
                    {" "}
                    <strong>{entry.target.name}</strong>
                  </>
                ) : null}
              </p>
              {fields.length ? <small>{fields.join(", ")}</small> : null}
              <time dateTime={entry.occurredAt.toISOString()}>
                {entry.occurredAt.toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                  timeZone: "UTC",
                })}{" "}
                UTC
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
