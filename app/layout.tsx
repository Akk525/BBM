import { db } from "@/db/client";
import { walletIdentity } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { eq } from "drizzle-orm";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata = {
  title: "BUM | BoilerBlockchain",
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
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body>
        <Providers authenticatedAddress={wallet?.address ?? null}>{children}</Providers>
      </body>
    </html>
  );
}
