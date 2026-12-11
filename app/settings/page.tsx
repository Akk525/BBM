import { ThemeSelector } from "@/app/components/theme-selector";
import { db } from "@/db/client";
import { team, teamMembership, walletIdentity } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { canManageMembers, resolvePrincipal } from "@/lib/authz/policy";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAddress } from "viem";
import { SettingsActions } from "./settings-actions";

export default async function SettingsPage() {
  const authenticated = await getSession();
  if (!authenticated) redirect("/login?next=/settings");
  const principal = await resolvePrincipal(authenticated.memberId);
  if (!principal) redirect("/login?next=/settings");

  const [[wallet], memberships] = await Promise.all([
    db
      .select({ address: walletIdentity.address })
      .from(walletIdentity)
      .where(eq(walletIdentity.id, authenticated.walletIdentityId)),
    db
      .select({ name: team.name, role: teamMembership.role })
      .from(teamMembership)
      .innerJoin(team, eq(team.id, teamMembership.teamId))
      .where(eq(teamMembership.memberId, authenticated.memberId)),
  ]);

  return (
    <main className="settings-shell">
      <div className="settings-layout">
        <section className="settings-intro" aria-labelledby="settings-title">
          <h1 id="settings-title">Workspace settings</h1>
          <p>Review the wallet used for this session and manage where you are signed in.</p>
        </section>

        <div className="settings-sections">
          <section className="settings-section" aria-labelledby="appearance-title">
            <h2 id="appearance-title">Appearance</h2>
            <p className="empty-copy">Choose a theme, or follow your device’s appearance.</p>
            <ThemeSelector />
          </section>
          <section className="settings-section" aria-labelledby="wallet-title">
            <h2 id="wallet-title">Connected wallet</h2>
            <p className="wallet-address">
              {wallet ? getAddress(wallet.address as `0x${string}`) : "Wallet unavailable"}
            </p>
          </section>

          <section className="settings-section" aria-labelledby="teams-title">
            <h2 id="teams-title">Vertical memberships</h2>
            {memberships.length === 0 ? (
              <p className="empty-copy">You do not have a vertical membership yet.</p>
            ) : (
              <ul className="settings-team-list">
                {memberships.map((membership) => (
                  <li key={membership.name}>
                    <span>{membership.name}</span>
                    <span>{membership.role}</span>
                  </li>
                ))}
              </ul>
            )}
            {canManageMembers(principal) ? (
              <Link className="settings-admin-link" href="/admin/access">
                Manage vertical access →
              </Link>
            ) : null}
          </section>

          <section className="settings-section" aria-labelledby="sessions-title">
            <h2 id="sessions-title">Sessions</h2>
            <p className="empty-copy">
              Log out here, or revoke every active Workspace session if a device is lost.
            </p>
            <SettingsActions />
          </section>
        </div>
      </div>
    </main>
  );
}
