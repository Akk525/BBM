"use client";
import { HopDots } from "@/app/components/blocks";
import { Door, DoorSteps } from "@/app/components/door";
import { Opening } from "@/app/components/opening";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRightIcon, Cross2Icon } from "@radix-ui/react-icons";
import { useState } from "react";
import { createSiweMessage } from "viem/siwe";
import { useConnect, useSignMessage } from "wagmi";
import type { Connector } from "wagmi";

const ERROR_MESSAGES: Record<string, string> = {
  bad_signature: "The wallet could not verify this sign-in request. Please try again.",
  nonce_unknown: "This sign-in request is no longer valid. Please start again.",
  nonce_expired: "This sign-in request expired. Please start again.",
  nonce_consumed: "This sign-in request was already used. Please start again.",
  domain_mismatch: "The sign-in request came from an unexpected domain.",
  message_expired: "The wallet message expired. Please start again.",
  access_removed: "Your BoilerBlockchain access has been removed.",
  rate_limited: "Too many sign-in attempts. Wait a minute and try again.",
};

type Stage = "ready" | "connecting" | "signing" | "verifying" | "opening" | "no_member";

export function LoginExperience({
  destination,
  devBypassEnabled,
}: {
  /** Validated by the server (lib/http/origin.ts). Never read it from the address here. */
  destination: string;
  devBypassEnabled: boolean;
}) {
  const { connectors, connectAsync } = useConnect();
  const { signMessageAsync } = useSignMessage();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [stage, setStage] = useState<Stage>("ready");
  const [error, setError] = useState<string | null>(null);

  async function signIn(connector: Connector) {
    setError(null);
    setStage("connecting");
    try {
      const connection = await connectAsync({ connector });
      const address = connection.accounts[0];
      if (!address) throw new Error("Wallet did not provide an account.");

      setStage("signing");
      const nonceResponse = await fetch("/api/auth/nonce", { cache: "no-store" });
      const nonceBody = (await nonceResponse.json()) as { nonce?: string; code?: string };
      if (!nonceResponse.ok || !nonceBody.nonce) {
        throw new Error(ERROR_MESSAGES[nonceBody.code ?? ""] ?? "Could not start sign-in.");
      }

      const issuedAt = new Date();
      const message = createSiweMessage({
        address,
        chainId: 1,
        domain: window.location.host,
        uri: window.location.origin,
        version: "1",
        nonce: nonceBody.nonce,
        statement:
          "Sign in to BoilerBlockchain. This request will not trigger a blockchain transaction or cost gas.",
        issuedAt,
        expirationTime: new Date(issuedAt.getTime() + 10 * 60 * 1000),
      });
      const signature = await signMessageAsync({ account: address, message });

      setStage("verifying");
      const response = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, signature }),
      });
      if (response.status === 204) {
        setStage("opening");
        window.location.assign(destination);
        return;
      }

      const result = (await response.json()) as { status?: string; code?: string };
      if (response.status === 200 && result.status === "no_member") {
        setDialogOpen(false);
        setStage("no_member");
        return;
      }
      throw new Error(ERROR_MESSAGES[result.code ?? ""] ?? "Sign-in failed. Please try again.");
    } catch (caught) {
      setStage("ready");
      setError(caught instanceof Error ? caught.message : "Sign-in failed. Please try again.");
    }
  }

  async function devSignIn() {
    setError(null);
    setStage("verifying");
    try {
      const response = await fetch("/api/auth/dev-login", { method: "POST" });
      if (!response.ok) {
        const result = (await response.json()) as { message?: string };
        throw new Error(result.message ?? "Local sign-in is unavailable.");
      }
      setStage("opening");
      window.location.assign(destination);
    } catch (caught) {
      setStage("ready");
      setError(caught instanceof Error ? caught.message : "Local sign-in is unavailable.");
    }
  }

  const busy = stage === "connecting" || stage === "signing" || stage === "verifying";
  const buttonLabel =
    stage === "connecting"
      ? "Connecting wallet"
      : stage === "signing"
        ? "Check your wallet"
        : stage === "verifying"
          ? "Verifying signature"
          : "Connect wallet to sign in";

  if (stage === "opening") return <Opening />;

  return (
    <Door>
      {stage === "no_member" ? (
        <>
          <h2>Almost there</h2>
          <p>
            This wallet is not linked to a member yet. Request access, then sign in again after
            approval.
          </p>
          <div className="no-member-actions">
            <a className="button button-primary" href="/access-request">
              Request access
            </a>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setStage("ready")}
            >
              Use another wallet
            </button>
          </div>
          <DoorSteps current={2} />
        </>
      ) : (
        <>
          <h2>Come on in</h2>
          <p>Projects, partners, meetings and people, all in one place for club members.</p>
          <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}>
            <Dialog.Trigger asChild>
              <button className="button button-primary" type="button" disabled={busy}>
                {busy ? <HopDots /> : null}
                {buttonLabel}
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="dialog-overlay" />
              <Dialog.Content className="dialog-content" aria-describedby="wallet-dialog-copy">
                <div className="dialog-header">
                  <div>
                    <Dialog.Title>Choose a wallet</Dialog.Title>
                    <Dialog.Description id="wallet-dialog-copy">
                      Use a browser wallet or Coinbase Wallet.
                    </Dialog.Description>
                  </div>
                  <Dialog.Close className="icon-button" aria-label="Close wallet choices">
                    <Cross2Icon aria-hidden="true" />
                  </Dialog.Close>
                </div>
                <div className="wallet-list">
                  {connectors.map((connector) => (
                    <button
                      className="wallet-option"
                      type="button"
                      key={connector.uid}
                      disabled={busy}
                      onClick={() => signIn(connector)}
                    >
                      <span>{connector.name}</span>
                      <ArrowRightIcon aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <p className="door-note">
            {stage === "signing"
              ? "Open your wallet and approve the message. It is not a payment."
              : "You will sign a short message. It proves the wallet is yours. It is not a payment and costs nothing."}
          </p>
          {error ? (
            <p className="error-message" role="alert">
              {error}
            </p>
          ) : null}
          {devBypassEnabled ? (
            <div className="dev-login">
              <span>Local development</span>
              <button
                className="button button-secondary dev-login-button"
                type="button"
                disabled={busy}
                onClick={devSignIn}
              >
                Continue as local admin
              </button>
            </div>
          ) : null}
          <DoorSteps />
        </>
      )}
    </Door>
  );
}
