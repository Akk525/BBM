import { db } from "@/db/client";
import { walletIdentity } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getAddress } from "viem";
import { SettingsActions } from "./settings-actions";

export default async function SettingsPage() {
  const authenticated = await getSession();
  if (!authenticated) redirect("/login?next=/settings");

  const [wallet] = await db
    .select({ address: walletIdentity.address })
    .from(walletIdentity)
    .where(eq(walletIdentity.id, authenticated.walletIdentityId));

  return (
    <main className="settings-shell">
      <header className="settings-header">
        <a className="wordmark settings-wordmark" href="/">
          BoilerBlockchain
        </a>
        <p>Settings</p>
      </header>

      <div className="settings-layout">
        <section className="settings-intro" aria-labelledby="settings-title">
          <h1 id="settings-title">Your BUM access</h1>
          <p>Review the wallet used for this session and manage where you are signed in.</p>
        </section>

        <div className="settings-sections">
          <section className="settings-section" aria-labelledby="wallet-title">
            <h2 id="wallet-title">Connected wallet</h2>
            <p className="wallet-address">
              {wallet ? getAddress(wallet.address as `0x${string}`) : "Wallet unavailable"}
            </p>
          </section>

          <section className="settings-section" aria-labelledby="teams-title">
            <h2 id="teams-title">Team memberships</h2>
            <p className="empty-copy">
              Team memberships will appear here when the member directory is enabled.
            </p>
          </section>

          <section className="settings-section" aria-labelledby="sessions-title">
            <h2 id="sessions-title">Sessions</h2>
            <p className="empty-copy">
              Log out here, or revoke every active BUM session if a device is lost.
            </p>
            <SettingsActions />
          </section>
        </div>
      </div>
    </main>
  );
}
