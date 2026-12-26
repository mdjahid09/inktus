import { defineChain } from "viem";
import {
  arbitrum,
  avalanche,
  base,
  blast,
  bsc,
  linea,
  mainnet,
  optimism,
  polygon,
  scroll,
} from "viem/chains";

export const inkSepolia = defineChain({
  id: 763373,
  name: "Ink Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc-gel-sepolia.inkonchain.com"] },
  },
  blockExplorers: {
    default: { name: "Ink Sepolia Explorer", url: "https://explorer-sepolia.inkonchain.com" },
  },
  contracts: {
    // OP Stack preinstall
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
  testnet: true,
});

export const inkMainnet = defineChain({
  id: 57073,
  name: "Ink",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc-gel.inkonchain.com"] },
  },
  blockExplorers: {
    default: { name: "Ink Explorer", url: "https://explorer.inkonchain.com" },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
});

export const supportedChains = [inkMainnet, inkSepolia] as const;
export type SupportedChainId = (typeof supportedChains)[number]["id"];

export const bridgeSourceChains = [
  mainnet,
  base,
  arbitrum,
  optimism,
  polygon,
  bsc,
  avalanche,
  linea,
  scroll,
  blast,
] as const;
export type BridgeSourceChainId = (typeof bridgeSourceChains)[number]["id"];

export const allWagmiChains = [
  inkMainnet,
  inkSepolia,
  mainnet,
  base,
  arbitrum,
  optimism,
  polygon,
  bsc,
  avalanche,
  linea,
  scroll,
  blast,
] as const;
export type WagmiChainId = (typeof allWagmiChains)[number]["id"];

export const DEFAULT_CHAIN_ID: SupportedChainId =
  Number(process.env.NEXT_PUBLIC_DEFAULT_CHAIN_ID) === inkSepolia.id ? inkSepolia.id : inkMainnet.id;

export function isSupportedChain(id: number | undefined): id is SupportedChainId {
  return id === inkSepolia.id || id === inkMainnet.id;
}

export function getChain(id: SupportedChainId) {
  return id === inkMainnet.id ? inkMainnet : inkSepolia;
}

export function getAnyChain(id: number) {
  return allWagmiChains.find((c) => c.id === id) ?? inkMainnet;
}

export function explorerTx(chainId: number, hash: string) {
  const url = getAnyChain(chainId).blockExplorers?.default?.url ?? inkMainnet.blockExplorers.default.url;
  return `${url}/tx/${hash}`;
}

export function explorerAddress(chainId: number, address: string) {
  const url = getAnyChain(chainId).blockExplorers?.default?.url ?? inkMainnet.blockExplorers.default.url;
  return `${url}/address/${address}`;
}
