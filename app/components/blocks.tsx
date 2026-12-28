import { DEAL_STAGES, INACTIVE_STAGES } from "@/lib/crm/presentation";
import { label } from "@/lib/workspace/presentation";
import { CheckIcon } from "@radix-ui/react-icons";
import type { CSSProperties } from "react";

const OPEN_STAGES: readonly string[] = DEAL_STAGES.filter(
  (stage) => !INACTIVE_STAGES.includes(stage),
);

/** A 5 by 5 mirrored badge drawn from the name, so the same name always looks the same. */
const COLORS = ["#9d7bf5", "#f2b84b", "#e8754a", "#5fb8a8", "#d98ad0", "#7fa6f0"];

function hash(name: string) {
  let value = 7;
  for (const char of name) value = (Math.imul(value, 31) + char.charCodeAt(0)) >>> 0;
  return value;
}

export function badgeFor(name: string) {
  const value = hash(name.trim() || "?");
  let path = "";
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if (!((value >>> (y * 3 + x)) & 1) && !(x === 2 && y === 2)) continue;
      path += `M${x} ${y}h1v1h-1z`;
      if (x < 2) path += `M${4 - x} ${y}h1v1h-1z`;
    }
  }
  return { path, color: COLORS[(value >>> 16) % COLORS.length] };
}

export function PixelBadge({ name, className = "" }: { name: string; className?: string }) {
  const { path, color } = badgeFor(name);
  return (
    <svg
      className={`avatar ${className}`.trim()}
      viewBox="-1 -1 7 7"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path fill={color} d={path} />
    </svg>
  );
}

/** Three hopping squares beside the words that say what is happening. */
export function HopDots() {
  return (
    <span className="hop-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** Progress as blocks. The words beside it carry the meaning; this is only the picture. */
export function BlockRow({
  total,
  filled,
  tone = "violet",
  className = "",
}: {
  total: number;
  filled: number;
  tone?: "violet" | "stage" | "gold";
  className?: string;
}) {
  return (
    <span className={`block-row ${className}`.trim()} data-tone={tone} aria-hidden="true">
      {Array.from({ length: total }, (_, index) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: The blocks are positions, not records.
          key={index}
          data-on={index < filled || undefined}
          style={{ "--n": index, "--filled": filled } as CSSProperties}
        />
      ))}
    </span>
  );
}

/** Six blocks for the six open stages. Dormant and closed deals show none. */
export function StageBlocks({ stage }: { stage: string }) {
  const position = OPEN_STAGES.indexOf(stage);
  return (
    <span className="stage-blocks">
      {position < 0 ? null : (
        <BlockRow total={OPEN_STAGES.length} filled={position + 1} tone="stage" />
      )}
      <span>{label(stage)}</span>
    </span>
  );
}

type Cube = "violet" | "gold" | "dark" | "ghost";
/** One isometric block from the artwork folder. Decorative: the text beside it says the same. */
export function CubeArt({ kind, className = "" }: { kind: Cube; className?: string }) {
  return (
    <img
      className={`cube ${className}`.trim()}
      src={`/blocks/${kind}.svg`}
      alt=""
      width={32}
      height={32}
      aria-hidden="true"
    />
  );
}

/** Finished blocks sit on a line; the ones still to come are outlines. The last one is gold. */
export function BlockChain({ total, filled }: { total: number; filled: number }) {
  return (
    <span className="block-chain" aria-hidden="true">
      {Array.from({ length: total }, (_, index) => (
        <CubeArt
          // biome-ignore lint/suspicious/noArrayIndexKey: The blocks are positions, not records.
          key={index}
          kind={index >= filled ? "ghost" : index === total - 1 ? "gold" : "violet"}
          className={index === filled - 1 ? "is-newest" : ""}
        />
      ))}
    </span>
  );
}

export type MilestoneStep = { title: string; status: string };

/** One block per milestone. Cancelled ones are not work to do, so they do not count. */
export function MilestoneProgress({ milestones }: { milestones: MilestoneStep[] }) {
  const counted = milestones.filter((row) => row.status !== "cancelled");
  const done = counted.filter((row) => row.status === "completed").length;
  const next = counted.find((row) => row.status !== "completed");
  if (!counted.length) return <span className="muted">No milestones yet</span>;
  return (
    <span className="milestone-progress">
      <BlockRow total={counted.length} filled={done} tone={next ? "violet" : "gold"} />
      <small>
        {done} of {counted.length}
        {next ? ` · Next: ${next.title}` : " · All done"}
      </small>
    </span>
  );
}

/** A square that fills in when the task is done. The status is also given in words. */
export function TaskTick({ status }: { status: string }) {
  return (
    <span className="task-tick" data-status={status}>
      {status === "done" ? <CheckIcon aria-hidden="true" /> : null}
      {["done", "todo"].includes(status) ? (
        <span className="sr-only">{label(status)}: </span>
      ) : null}
    </span>
  );
}
