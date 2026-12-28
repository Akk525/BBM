import { db } from "@/db/client";
import { walletIdentity } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { eq } from "drizzle-orm";
import { Bai_Jamjuree, Changa, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import "./workspace-design.css";
import "./workspace-structure.css";
import "./workspace-look.css";
import "./workspace-components.css";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { loadShellIdentity } from "@/lib/workspace/shell-identity";
import { AppShell } from "./components/app-shell";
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
const bai = Bai_Jamjuree({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-ui",
});
const changa = Changa({ subsets: ["latin"], weight: ["800"], variable: "--font-display" });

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
  const identity = session ? await loadShellIdentity(session.memberId) : null;
  return (
    <html
      lang="en"
      className={`${plex.variable} ${plexMono.variable} ${bai.variable} ${changa.variable}`}
      suppressHydrationWarning
    >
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
