import { FollowUpForm } from "@/app/components/crm-forms";
import type { opportunity } from "@/db/schema";
import Link from "next/link";
import { StageBlocks } from "./blocks";
import { DueDate } from "./ui";

/** What happens next on a deal, with the one button that finishes it. */
export function NextStep({
  deal,
  closed,
  editable,
  showDeal = false,
}: {
  deal: Pick<
    typeof opportunity.$inferSelect,
    "id" | "title" | "stage" | "nextStep" | "nextFollowUp"
  >;
  closed: boolean;
  editable: boolean;
  /** On an organization, name the deal this belongs to. */
  showDeal?: boolean;
}) {
  return (
    <section className="next-step" aria-label="Next step">
      <div>
        <p className="next-step-label">
          {showDeal ? <Link href={`/deals/${deal.id}`}>{deal.title}</Link> : "Next step"}
        </p>
        <p className="next-step-text">
          {deal.nextStep ||
            (closed
              ? "Nothing left to do here"
              : deal.nextFollowUp
                ? "Follow up"
                : "No next step yet")}
        </p>
        <DueDate value={deal.nextFollowUp} complete={closed} />
      </div>
      <StageBlocks stage={deal.stage} />
      {editable && !closed ? <FollowUpForm record={deal} /> : null}
    </section>
  );
}
