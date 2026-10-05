"use client";

import { wagmiConfig } from "@/lib/wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { WagmiProvider } from "wagmi";
import { WalletAccountGuard } from "./wallet-account-guard";

export function Providers({
  children,
  authenticatedAddress,
}: { children: ReactNode; authenticatedAddress: string | null }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <WalletAccountGuard authenticatedAddress={authenticatedAddress} />
        {children}
      </QueryClientProvider>
    </WagmiProvider>
  );
}
