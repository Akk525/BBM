"use client";

import { isMutationForm, walletAccountMismatch } from "@/lib/auth/wallet-account-guard";
import * as Dialog from "@radix-ui/react-dialog";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";

export function WalletAccountGuard({
  authenticatedAddress,
}: { authenticatedAddress: string | null }) {
  const { address, status } = useAccount();
  const pathname = usePathname();
  const mismatch =
    pathname !== "/login" && walletAccountMismatch(authenticatedAddress, address, status);
  const [logoutError, setLogoutError] = useState(false);

  useEffect(() => {
    if (!mismatch) return;
    function blockMutation(event: Event) {
      const form = event.target;
      if (form instanceof HTMLFormElement && isMutationForm(form)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    document.addEventListener("submit", blockMutation, true);
    return () => document.removeEventListener("submit", blockMutation, true);
  }, [mismatch]);

  async function logout() {
    setLogoutError(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Logout failed");
      window.location.assign("/login");
    } catch {
      setLogoutError(true);
    }
  }

  return (
    <Dialog.Root open={mismatch}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content"
          aria-describedby="wallet-switch-description"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <Dialog.Title>Wallet changed</Dialog.Title>
          <Dialog.Description id="wallet-switch-description">
            This session was signed in with a different wallet. Sign in again to make changes, or
            reconnect the original wallet. Disconnecting your wallet keeps this session active.
          </Dialog.Description>
          <div className="wallet-switch-actions">
            <a className="primary-button" href="/login">
              Sign in again
            </a>
            <button className="secondary-button" type="button" onClick={logout}>
              Log out
            </button>
          </div>
          {logoutError ? (
            <p className="error-message" role="alert">
              Could not log out. Please try again.
            </p>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
