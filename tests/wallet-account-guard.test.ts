import { isMutationForm, walletAccountMismatch } from "@/lib/auth/wallet-account-guard";
import { describe, expect, it } from "vitest";

describe("wallet account guard", () => {
  const authenticated = "0xAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const other = "0xBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbBb";

  it("blocks only a connected address mismatch", () => {
    expect(walletAccountMismatch(authenticated, other, "connected")).toBe(true);
    expect(walletAccountMismatch(authenticated, authenticated.toLowerCase(), "connected")).toBe(
      false,
    );
    expect(walletAccountMismatch(authenticated, undefined, "disconnected")).toBe(false);
    expect(walletAccountMismatch(authenticated, other, "reconnecting")).toBe(false);
    expect(walletAccountMismatch(null, other, "connected")).toBe(false);
  });

  it("allows read forms and identifies mutation forms", () => {
    expect(isMutationForm({ method: "get" } as HTMLFormElement)).toBe(false);
    expect(isMutationForm({ method: "post" } as HTMLFormElement)).toBe(true);
  });
});
