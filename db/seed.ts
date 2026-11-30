import { db } from "@/db/client";
import { member, person, team, walletIdentity } from "@/db/schema";
import { requireStage2Checkout } from "@/lib/testing/worktree-profile";

const ADMIN_PERSON_ID = "00000000-0000-4000-8000-000000000001";
const ADMIN_WALLET_ID = "00000000-0000-4000-8000-000000000002";
const ADMIN_WALLET_ADDRESS = "0x0000000000000000000000000000000000000001";

requireStage2Checkout();

async function seed(): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(team)
      .values([
        { name: "Development", slug: "development" },
        { name: "Research", slug: "research" },
        { name: "Education", slug: "education" },
        { name: "Operations / Partnerships", slug: "operations-partnerships" },
      ])
      .onConflictDoNothing();
    await tx.insert(person).values({ id: ADMIN_PERSON_ID, kind: "member" }).onConflictDoNothing();
    await tx
      .insert(member)
      .values({
        personId: ADMIN_PERSON_ID,
        displayName: "Local Administrator",
        orgPermission: "administrator",
      })
      .onConflictDoNothing();
    await tx
      .insert(walletIdentity)
      .values({
        id: ADMIN_WALLET_ID,
        memberId: ADMIN_PERSON_ID,
        address: ADMIN_WALLET_ADDRESS,
      })
      .onConflictDoNothing();
  });

  console.log(`Seeded local administrator (${ADMIN_WALLET_ADDRESS}).`);
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
