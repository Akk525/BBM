import { http, createConfig } from "wagmi";
import { mainnet } from "wagmi/chains";
import { coinbaseWallet } from "wagmi/connectors/coinbaseWallet";
import { injected } from "wagmi/connectors/injected";

export const wagmiConfig = createConfig({
  chains: [mainnet],
  connectors: [injected({ shimDisconnect: true }), coinbaseWallet({ appName: "BoilerBlockchain" })],
  transports: {
    [mainnet.id]: http(),
  },
  ssr: true,
});
