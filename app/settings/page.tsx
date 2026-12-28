import { Badge, PageHeader } from "@/app/components/ui";
import { WorkspaceForm } from "@/app/components/workspace-form";
import { db } from "@/db/client";
import { member, team, teamMembership, walletIdentity } from "@/db/schema";
import { listDevices } from "@/lib/auth/devices";
import { getSession } from "@/lib/auth/session";
import { canManageMembers, resolvePrincipal } from "@/lib/authz/policy";
import { label, timestamp } from "@/lib/workspace/presentation";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getAddress } from "viem";
import { revokeDeviceAction } from "./actions";
import { LookPicker, ProfileForm, SettingsActions } from "./settings-actions";

function Section({
  id,
  title,
  hint,
  children,
}: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="settings-section" aria-labelledby={`${id}-title`}>
      <div>
        <h2 id={`${id}-title`}>{title}</h2>
        <p className="muted">{hint}</p>
      </div>
      <div>{children}</div>
    </section>
  );
}

export default async function SettingsPage() {
  const authenticated = await getSession();
  if (!authenticated) redirect("/login?next=/settings");
  const principal = await resolvePrincipal(authenticated.memberId);
  if (!principal) redirect("/login?next=/settings");

  const [[profile], [wallet], memberships, devices] = await Promise.all([
    db
      .select({ name: member.displayName })
      .from(member)
      .where(eq(member.personId, authenticated.memberId)),
    db
      .select({ address: walletIdentity.address })
      .from(walletIdentity)
      .where(eq(walletIdentity.id, authenticated.walletIdentityId)),
    db
      .select({ name: team.name, role: teamMembership.role })
      .from(teamMembership)
      .innerJoin(team, eq(team.id, teamMembership.teamId))
      .where(eq(teamMembership.memberId, authenticated.memberId)),
    listDevices(authenticated.memberId, authenticated.id),
  ]);
  const name = profile?.name ?? "";

  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader title="Settings" description={name} />
        <div className="settings-sections">
          <Section id="you" title="You" hint="How others see you.">
            <ProfileForm key={name} name={name} />
          </Section>
          <Section id="look" title="Look" hint="Only changes this device.">
            <LookPicker />
          </Section>
          <Section id="sessions" title="Signing in" hint="Where you are logged in now.">
            <ul className="settings-list">
              <li>
                <span>
                  <strong>Wallet</strong>
                  <small className="wallet-address">
                    {wallet ? getAddress(wallet.address as `0x${string}`) : "Wallet unavailable"}
                  </small>
                </span>
                <span className="muted">Connected</span>
              </li>
              {devices.map((device) => (
                <li key={device.key}>
                  <span>
                    <strong>{device.name}</strong>
                    <small>
                      {device.current ? "Now" : `Last active ${timestamp(device.lastSeenAt)}`}
                    </small>
                  </span>
                  {device.current ? (
                    <Badge tone="success">This device</Badge>
                  ) : (
                    <WorkspaceForm
                      action={revokeDeviceAction}
                      label="Log out"
                      submitLabel={`Log out ${device.name}`}
                      className="inline-workspace-form"
                    >
                      <input type="hidden" name="device" value={device.key} />
                    </WorkspaceForm>
                  )}
                </li>
              ))}
            </ul>
            <SettingsActions />
          </Section>
          <Section
            id="access"
            title="Your access"
            hint="What you can open. Administrators change this."
          >
            <ul className="settings-list">
              <li>
                <strong>Workspace</strong>
                <Badge tone="accent">{label(principal.orgPermission)}</Badge>
              </li>
              {memberships.map((membership) => (
                <li key={membership.name}>
                  <strong>{membership.name}</strong>
                  <Badge>{membership.role}</Badge>
                </li>
              ))}
            </ul>
            {memberships.length ? null : <p className="muted">You are not in a vertical yet.</p>}
            {canManageMembers(principal) ? (
              <Link className="button button-secondary" href="/admin/access">
                Manage access
              </Link>
            ) : null}
          </Section>
        </div>
      </div>
    </main>
  );
}
