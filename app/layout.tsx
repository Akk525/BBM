import { db } from "@/db/client";
import { member, team, teamMembership, walletIdentity } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { eq } from "drizzle-orm";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import "./workspace-design.css";
import { authorizeCrm, canManageMembers, resolvePrincipal } from "@/lib/authz/policy";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { AppShell, type ShellIdentity } from "./components/app-shell";
import { Providers } from "./providers";

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

export const metadata = {
  title: "BoilerBlockchain Workspace",
  icons: { icon: "/boiler-blockchain.webp", apple: "/boiler-blockchain.webp" },
  description: "The internal operating system for BoilerBlockchain.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  const [wallet] = session
    ? await db
        .select({ address: walletIdentity.address })
        .from(walletIdentity)
        .where(eq(walletIdentity.id, session.walletIdentityId))
    : [];
  let identity: ShellIdentity | null = null;
  if (session) {
    const principal = await resolvePrincipal(session.memberId);
    if (principal) {
      const [[profile], teams, crm] = await Promise.all([
        db
          .select({ name: member.displayName })
          .from(member)
          .where(eq(member.personId, principal.memberId)),
        db
          .select({ name: team.name, role: teamMembership.role })
          .from(teamMembership)
          .innerJoin(team, eq(team.id, teamMembership.teamId))
          .where(eq(teamMembership.memberId, principal.memberId)),
        authorizeCrm(principal.memberId, "read"),
      ]);
      identity = {
        name: profile?.name ?? "Member",
        permission: principal.orgPermission,
        admin: canManageMembers(principal),
        crm,
        teams,
      };
    }
  }
  return (
    <html lang="en" className={`${plex.variable} ${plexMono.variable}`} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Static trusted script applies appearance before styles paint; no user content is interpolated. */}
        <script id="workspace-theme" dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <Providers authenticatedAddress={wallet?.address ?? null}>
          <AppShell identity={identity}>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
