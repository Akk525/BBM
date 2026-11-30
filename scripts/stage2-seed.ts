import { Pool } from "pg";
import { verifyWorktreeDatabase } from "../lib/testing/worktree-database";
import { getWorktreeProfile, requireWorktreeDatabaseUrl } from "../lib/testing/worktree-profile";

const profile = getWorktreeProfile();
const url = new URL(process.env.DATABASE_URL ?? "");
if (profile) {
  requireWorktreeDatabaseUrl(profile, "demo", process.env.DATABASE_URL);
} else if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "55483" ||
  url.pathname !== "/bum_stage2_demo" ||
  url.username !== "bum_stage2_demo"
)
  throw new Error("Demo seeding requires the dedicated local demo database.");
const pool = new Pool({ connectionString: url.toString() });
try {
  const marker = await pool.query("SELECT purpose FROM bum_demo_safety.marker WHERE purpose = $1", [
    "BUM synthetic Stage 2 demo only",
  ]);
  if (marker.rowCount !== 1) throw new Error("Demo database marker missing.");
  if (profile) await verifyWorktreeDatabase(pool, profile, "demo");
  const { db } = await import("../db/client");
  const { member, person, team, teamMembership, walletIdentity } = await import("../db/schema");
  await db.transaction(async (tx) => {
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
    await tx
      .insert(teamMembership)
      .values([
        { memberId: people[1]?.id ?? "", teamId: development.id, role: "member" },
        { memberId: people[2]?.id ?? "", teamId: operations.id, role: "lead" },
      ])
      .onConflictDoNothing();
  });
  console.log(
    "Seeded synthetic Stage 2 identities. Demo Casey starts without assignments on a fresh cluster.",
  );
} finally {
  await pool.end();
}
// The application's pool is intentionally process-scoped.
process.exit(0);
