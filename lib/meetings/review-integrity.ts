import { meetingTaskReview, projectTask } from "@/db/schema";
import type { PolicyTransaction } from "@/lib/authz/policy";
import { eq } from "drizzle-orm";

export class MeetingReviewDateError extends Error {
  constructor() {
    super("The meeting date is part of recorded task review history.");
  }
}

/** Keep meeting dates used to establish recorded review chronology stable. */
export async function assertReviewDateEditable(tx: PolicyTransaction, meetingId: string) {
  const [reviewHere] = await tx
    .select({ id: meetingTaskReview.taskId })
    .from(meetingTaskReview)
    .where(eq(meetingTaskReview.meetingId, meetingId))
    .limit(1);
  const [originHere] = await tx
    .select({ id: projectTask.id })
    .from(projectTask)
    .innerJoin(meetingTaskReview, eq(meetingTaskReview.taskId, projectTask.id))
    .where(eq(projectTask.meetingId, meetingId))
    .limit(1);
  if (reviewHere || originHere) throw new MeetingReviewDateError();
}
