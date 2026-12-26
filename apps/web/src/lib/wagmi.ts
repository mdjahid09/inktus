import { connectorsForWallets, type Wallet } from "@rainbow-me/rainbowkit";
import {
  coinbaseWallet,
  injectedWallet,
  krakenWallet,
  metaMaskWallet,
  okxWallet,
  phantomWallet,
  rabbyWallet,
  rainbowWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { createConfig, createConnector, fallback, http, type CreateConnectorFn } from "wagmi";
import { injected } from "wagmi/connectors";
import { arbitrum, base, mainnet, optimism } from "viem/chains";
import { BRAND } from "@/config/brand";
import { inkMainnet, inkSepolia } from "./chains";

const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || "00000000000000000000000000000000";

/**
 * Browser Wallet using `injected({ shimDisconnect: false })` so connecting only calls
 * `eth_requestAccounts` without an extra `wallet_requestPermissions` prompt.
 */
const browserWallet = (): Wallet => {
  const baseWallet = injectedWallet();
  return {
    ...baseWallet,
    createConnector: (walletDetails) =>
      createConnector((config) =>
        Object.assign(injected({ shimDisconnect: false })(config), walletDetails),
      ),
  };
};

/**
 * Wraps a connector so RainbowKit's auto-injected `chainId` is omitted during initial `connect()`,
 * avoiding an immediate second `wallet_switchEthereumChain` / `wallet_addEthereumChain` popup.
 * Network switching remains handled cleanly by Header, NetworkBanner, and swap/launch actions.
 */
function withSinglePopupConnect(connectorFn: CreateConnectorFn): CreateConnectorFn {
  return (config) => {
    const base = connectorFn(config);
    const originalConnect = base.connect.bind(base);
    base.connect = ((parameters) =>
      originalConnect(
        parameters ? { ...parameters, chainId: undefined } : undefined,
      )) as typeof base.connect;
    return base;
  };
}

const rawConnectors = connectorsForWallets(
  [
    {
      groupName: "Popular",
      wallets: [
        browserWallet,
        metaMaskWallet,
        rabbyWallet,
        krakenWallet,
        rainbowWallet,
        coinbaseWallet,
        phantomWallet,
        okxWallet,
        walletConnectWallet,
      ],
    },
  ],
  {
    appName: BRAND.name,
    projectId,
  },
);

const connectors = rawConnectors.map(withSinglePopupConnect);

export const wagmiConfig = createConfig({
  connectors,
  chains: [inkMainnet, inkSepolia, mainnet, base, arbitrum, optimism],
  transports: {
    [inkMainnet.id]: fallback([
      http(inkMainnet.rpcUrls.default.http[0]),
      http("https://rpc-qnd.inkonchain.com"),
    ]),
    [inkSepolia.id]: fallback([
      http(inkSepolia.rpcUrls.default.http[0]),
      http("https://rpc-qnd-sepolia.inkonchain.com"),
    ]),
    [mainnet.id]: fallback([
      http("https://ethereum-rpc.publicnode.com"),
      http("https://cloudflare-eth.com"),
    ]),
    [base.id]: fallback([
      http("https://mainnet.base.org"),
      http("https://base-rpc.publicnode.com"),
    ]),
    [arbitrum.id]: fallback([
      http("https://arb1.arbitrum.io/rpc"),
      http("https://arbitrum-one-rpc.publicnode.com"),
    ]),
    [optimism.id]: fallback([
      http("https://mainnet.optimism.io"),
      http("https://optimism-rpc.publicnode.com"),
    ]),
  },
  // Disable raw EIP-6963 auto-discovery so every connector goes through our single-popup wrapper.
  multiInjectedProviderDiscovery: false,
  // Ink produces 1s blocks
  pollingInterval: 1_500,
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
