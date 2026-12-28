import { db } from "@/db/client";
import { activity, projectTask } from "@/db/schema";
import { and, countDistinct, eq, gte, or, sql } from "drizzle-orm";

/** Monday, 00:00 UTC, of the current week. Dates in the workspace are UTC throughout. */
export function weekStart(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return start;
}

/**
 * How many tasks this person finished and deals they followed up on this week. Reads only their own
 * recorded actions. A task that was reopened no longer counts, and each record counts once.
 */
export async function finishedThisWeek(memberId: string, now = new Date()): Promise<number> {
  const [row] = await db
    .select({ total: countDistinct(activity.subjectId) })
    .from(activity)
    .leftJoin(
      projectTask,
      and(eq(activity.subjectType, "task"), eq(projectTask.id, activity.subjectId)),
    )
    .where(
      and(
        eq(activity.actorId, memberId),
        gte(activity.occurredAt, weekStart(now)),
        or(
          and(
            eq(activity.subjectType, "task"),
            eq(projectTask.status, "done"),
            sql`${activity.payload} -> 'changes' -> 'status' ->> 'next' = 'done'`,
          ),
          and(eq(activity.subjectType, "opportunity"), eq(activity.verb, "followed_up")),
        ),
      ),
    );
  return row?.total ?? 0;
}
