import { db } from "@/db/client";
import { member, person, walletIdentity } from "@/db/schema";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

const ADDRESS = "0x1111111111111111111111111111111111111111";

describe("identity schema", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("inserts and reads a person, member, and wallet identity", async () => {
    const [createdPerson] = await db
      .insert(person)
      .values({ kind: "member" })
      .returning({ id: person.id });

    expect(createdPerson).toBeDefined();
    const personId = createdPerson?.id as string;

    await db.insert(member).values({
      personId,
      displayName: "Test Administrator",
      orgPermission: "administrator",
    });
    await db.insert(walletIdentity).values({ memberId: personId, address: ADDRESS });

    const [identity] = await db
      .select({
        personId: person.id,
        kind: person.kind,
        displayName: member.displayName,
        permission: member.orgPermission,
        address: walletIdentity.address,
      })
      .from(person)
      .innerJoin(member, eq(member.personId, person.id))
      .innerJoin(walletIdentity, eq(walletIdentity.memberId, member.personId));

    expect(identity).toEqual({
      personId,
      kind: "member",
      displayName: "Test Administrator",
      permission: "administrator",
      address: ADDRESS,
    });
  });

  it("rejects a duplicate wallet address", async () => {
    const people = await db
      .insert(person)
      .values([{ kind: "member" }, { kind: "member" }])
      .returning({ id: person.id });
    const [first, second] = people;

    expect(first).toBeDefined();
    expect(second).toBeDefined();

    await db.insert(member).values([
      { personId: first?.id as string, displayName: "First", orgPermission: "member" },
      { personId: second?.id as string, displayName: "Second", orgPermission: "member" },
    ]);
    await db.insert(walletIdentity).values({ memberId: first?.id as string, address: ADDRESS });

    await expect(
      db.insert(walletIdentity).values({ memberId: second?.id as string, address: ADDRESS }),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("rejects a non-lowercase Ethereum address", async () => {
    const [createdPerson] = await db
      .insert(person)
      .values({ kind: "member" })
      .returning({ id: person.id });
    const personId = createdPerson?.id as string;
    await db
      .insert(member)
      .values({ personId, displayName: "Test Member", orgPermission: "member" });

    await expect(
      db
        .insert(walletIdentity)
        .values({ memberId: personId, address: "0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
