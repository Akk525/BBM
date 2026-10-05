import { db } from "@/db/client";
import { member, person, walletIdentity } from "@/db/schema";
import { createSession, resolveSession } from "@/lib/auth/session";
import { blockMutationForm, walletAccountMismatch } from "@/lib/auth/wallet-account-guard";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { http, createConfig } from "wagmi";
import { connect, disconnect, getAccount } from "wagmi/actions";
import { mainnet } from "wagmi/chains";
import { mock } from "wagmi/connectors/mock";
import { resetDb } from "./helpers/db";

const ORIGINAL = "0x0000000000000000000000000000000000000001";
const OTHER = "0x0000000000000000000000000000000000000002";

describe("wallet account switch against a real session", () => {
  beforeEach(async () => resetDb());

  it("blocks mutation forms on account change and preserves the session on disconnect", async () => {
    const [created] = await db
      .insert(person)
      .values({ kind: "member" })
      .returning({ id: person.id });
    if (!created) throw new Error("Failed to create member");
    await db.insert(member).values({
      personId: created.id,
      displayName: "Wallet Test",
      orgPermission: "member",
    });
    const [identity] = await db
      .insert(walletIdentity)
      .values({ memberId: created.id, address: ORIGINAL })
      .returning({ id: walletIdentity.id });
    if (!identity) throw new Error("Failed to create wallet identity");
    const currentSession = await createSession(created.id, identity.id, null, {
      cookieStore: { set: vi.fn() } as never,
    });

    const connector = mock({ accounts: [ORIGINAL] });
    const config = createConfig({
      chains: [mainnet],
      connectors: [connector],
      transports: { [mainnet.id]: http() },
      ssr: true,
    });
    const [mockConnector] = config.connectors;
    if (!mockConnector) throw new Error("Missing mock connector");
    await connect(config, { connector: mockConnector });
    let account = getAccount(config);
    expect(walletAccountMismatch(ORIGINAL, account.address, account.status)).toBe(false);

    mockConnector.onAccountsChanged([OTHER]);
    account = getAccount(config);
    expect(account.address?.toLowerCase()).toBe(OTHER);
    expect(walletAccountMismatch(ORIGINAL, account.address, account.status)).toBe(true);
    const originalFormElement = globalThis.HTMLFormElement;
    class TestForm {
      constructor(public method: string) {}
    }
    Object.assign(globalThis, { HTMLFormElement: TestForm });
    try {
      const prevented = vi.fn();
      const stopped = vi.fn();
      blockMutationForm({
        target: new TestForm("post"),
        preventDefault: prevented,
        stopImmediatePropagation: stopped,
      } as unknown as Event);
      expect(prevented).toHaveBeenCalledOnce();
      expect(stopped).toHaveBeenCalledOnce();

      blockMutationForm({
        target: new TestForm("get"),
        preventDefault: prevented,
        stopImmediatePropagation: stopped,
      } as unknown as Event);
      expect(prevented).toHaveBeenCalledOnce();
      expect(stopped).toHaveBeenCalledOnce();
    } finally {
      Object.assign(globalThis, { HTMLFormElement: originalFormElement });
    }

    await disconnect(config, { connector: mockConnector });
    account = getAccount(config);
    expect(walletAccountMismatch(ORIGINAL, account.address, account.status)).toBe(false);
    expect(await resolveSession(currentSession.id)).not.toBeNull();
  });
});
