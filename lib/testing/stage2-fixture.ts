import { member, person, team, teamMembership, walletIdentity } from "@/db/schema";
import type { PolicyTransaction } from "@/lib/authz/policy";
import { captureTeamMembershipChange } from "@/lib/progression/capture";

/**
 * Synthetic Stage 2 identities (membership writer 6 in lib/progression/capture.ts). Idempotent:
 * only newly inserted vertical memberships open history periods.
 */
export async function seedStage2Fixture(tx: PolicyTransaction): Promise<void> {
  const people = [
    {
      id: "34800000-0000-4000-8000-000000000001",
      name: "Demo Administrator",
      permission: "administrator" as const,
    },
    {
      id: "34800000-0000-4000-8000-000000000002",
      name: "Demo Avery",
      permission: "member" as const,
    },
    {
      id: "34800000-0000-4000-8000-000000000003",
      name: "Demo Blake",
      permission: "member" as const,
    },
    {
      id: "34800000-0000-4000-8000-000000000004",
      name: "Demo Casey",
      permission: "member" as const,
    },
  ];
  for (const entry of people) {
    await tx.insert(person).values({ id: entry.id, kind: "member" }).onConflictDoNothing();
    await tx
      .insert(member)
      .values({ personId: entry.id, displayName: entry.name, orgPermission: entry.permission })
      .onConflictDoNothing();
  }
  await tx
    .insert(walletIdentity)
    .values({
      memberId: people[0]?.id ?? "",
      address: "0x3480000000000000000000000000000000000001",
    })
    .onConflictDoNothing();
  const teams = await tx.select().from(team);
  const development = teams.find((entry) => entry.slug === "development");
  const operations = teams.find((entry) => entry.slug === "operations-partnerships");
  if (!development || !operations) throw new Error("Apply committed migrations before seeding.");
  const inserted = await tx
    .insert(teamMembership)
    .values([
      { memberId: people[1]?.id ?? "", teamId: development.id, role: "member" },
      { memberId: people[2]?.id ?? "", teamId: operations.id, role: "lead" },
    ])
    .onConflictDoNothing()
    .returning();
  for (const row of inserted)
    await captureTeamMembershipChange(tx, null, row.memberId, row.teamId, null, row.role);
}
