import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { fallback, http } from "wagmi";
import { BRAND } from "@/config/brand";
import { inkMainnet, inkSepolia } from "./chains";

const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || "00000000000000000000000000000000";

export const wagmiConfig = getDefaultConfig({
  appName: BRAND.name,
  projectId,
  // Ink Sepolia first => default network for connect / switch prompts
  chains: [inkSepolia, inkMainnet],
  transports: {
    [inkSepolia.id]: fallback([
      http(inkSepolia.rpcUrls.default.http[0]),
      http("https://rpc-qnd-sepolia.inkonchain.com"),
    ]),
    [inkMainnet.id]: http(inkMainnet.rpcUrls.default.http[0]),
  },
  // Ink produces 1s blocks
  pollingInterval: 1_500,
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
