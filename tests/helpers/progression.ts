import { db } from "@/db/client";
import { member, person } from "@/db/schema";
import { sql } from "drizzle-orm";
import { expect } from "vitest";

export async function addPerson(
  name: string,
  permission: "administrator" | "leadership" | "member" = "member",
) {
  const [p] = await db.insert(person).values({ kind: "member" }).returning();
  if (!p) throw Error("fixture");
  await db.insert(member).values({ personId: p.id, displayName: name, orgPermission: permission });
  return p.id;
}

/**
 * The capture invariant: every live membership row has exactly one ongoing membership period and
 * one ongoing role period with the same role; no ongoing period lacks a live row.
 */
export async function assertHistoryMatchesLive() {
  for (const [live, period, role, scope] of [
    ["team_membership", "team_membership_period", "team_role_period", "team_id"],
    ["project_membership", "project_membership_period", "project_role_period", "project_id"],
  ] as const) {
    const mismatches = await db.execute(
      sql.raw(`
      select 'missing' as problem, l.member_id, l.${scope} as scope_id from ${live} l
      where (select count(*) from ${period} p join ${role} r on r.membership_period_id = p.id
             where p.member_id = l.member_id and p.${scope} = l.${scope}
               and p.end_state = 'ongoing' and r.end_state = 'ongoing' and r.role = l.role) <> 1
      union all
      select 'orphan', p.member_id, p.${scope} from ${period} p
      where p.end_state = 'ongoing' and not exists (
        select 1 from ${live} l where l.member_id = p.member_id and l.${scope} = p.${scope})
      union all
      select 'orphan-role', r.member_id, r.${scope} from ${role} r
      join ${period} p on p.id = r.membership_period_id
      where r.end_state = 'ongoing' and p.end_state <> 'ongoing'`),
    );
    expect(mismatches.rows, live).toEqual([]);
  }
}
