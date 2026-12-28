import { db } from "@/db/client";
import { member } from "@/db/schema";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { and, eq, isNull } from "drizzle-orm";

export const NAME_LIMIT = 120;

export class ProfileInputError extends Error {}

/**
 * A member changes their own display name. There is no parameter for anyone else's. The record says
 * that the name changed, not what it was or became.
 */
export async function renameSelf(memberId: string, input: string): Promise<void> {
  // Invisible and direction-changing characters could make one name pass for another.
  const name = input
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!name) throw new ProfileInputError("Enter your name.");
  if (name.length > NAME_LIMIT)
    throw new ProfileInputError(`Keep your name to ${NAME_LIMIT} characters or fewer.`);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({ name: member.displayName })
      .from(member)
      .where(and(eq(member.personId, memberId), isNull(member.archivedAt)))
      .for("update");
    if (!before) throw new ProfileInputError("Your account is no longer active.");
    if (before.name === name) return;
    await tx.update(member).set({ displayName: name }).where(eq(member.personId, memberId));
    await recordWorkspaceActivity(tx, memberId, "member", memberId, "renamed", {}, ["displayName"]);
  });
}
