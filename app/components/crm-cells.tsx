import { ArrowTopRightIcon } from "@radix-ui/react-icons";
import { Avatar } from "./ui";

export function Owner({ name }: { name: string | null }) {
  return name ? (
    <span className="owner-cell">
      <Avatar name={name} />
      {name}
    </span>
  ) : (
    <span className="muted">Unassigned</span>
  );
}

/** Links only to web addresses; anything else stays plain text. */
export function Website({ value }: { value: string | null }) {
  if (!value) return <span className="muted">Not provided</span>;
  if (!/^https?:\/\//.test(value) || !URL.canParse(value)) return <span>{value}</span>;
  return (
    <a className="website-link" href={value} target="_blank" rel="noopener noreferrer">
      {new URL(value).hostname}
      <ArrowTopRightIcon aria-hidden="true" />
    </a>
  );
}

export function Email({ value }: { value: string | null }) {
  return value ? (
    <a className="website-link" href={`mailto:${value}`}>
      {value}
    </a>
  ) : (
    <span className="muted">Not provided</span>
  );
}
