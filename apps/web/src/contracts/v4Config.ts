import { type Address, zeroAddress } from "viem";
import type { SupportedChainId } from "@/lib/chains";
import { inkMainnetV4Deployment, isInkMainnetDeployed } from "./v4/inkMainnetDeployment";
import { inkSepoliaV4Deployment } from "./v4/inkSepoliaDeployment";

export type PairCategory = "core" | "xstock";

export interface QuoteCurrencyOption {
  id: string;
  symbol: string;
  name: string;
  address: Address;
  decimals: number;
  isNative: boolean;
  logo: string;
  logoPadded?: boolean;
  /** Presets shown in Swap / QuickBuy / DevBuy inputs. */
  presets: string[];
}

export interface LaunchPairCatalogItem {
  id: string;
  symbol: string;
  /** Short subtitle displayed on the pair card (e.g. "Ether", "NVIDIA", "S&P 500"). */
  subtitle: string;
  /** Local official logo asset path under `/pairs/...`. */
  logo: string;
  /** True for non-full-bleed transparent marks (e.g. Ethereum diamond) that need subtle circular padding. */
  logoPadded?: boolean;
  /** Short 1-2 char fallback label. */
  emblem: string;
  category: PairCategory;
  /** On-chain address on the active chain if deployed; undefined means coming soon. */
  address?: Address;
  decimals: number;
  isNative: boolean;
  description: string;
  presets: string[];
  /** Optional subtle note shown on testnet mocks. */
  networkNote?: string;
}

export interface V4ChainConfig {
  chainId: SupportedChainId;
  deployBlock: bigint;
  factory: Address;
  taxHook: Address;
  swapRouter: Address;
  poolManager: Address;
  quoter: Address;
  stateView: Address;
  quoteCurrencies: QuoteCurrencyOption[];
  launchPairs: LaunchPairCatalogItem[];
}

const SEPOLIA_WNVDAX = inkSepoliaV4Deployment.contracts.MockXStock.address;

const SEPOLIA_LAUNCH_PAIRS: LaunchPairCatalogItem[] = [
  // Group 1: ETH and stablecoins
  {
    id: "ETH",
    symbol: "ETH",
    subtitle: "Native Ether",
    logo: "/pairs/eth.png",
    logoPadded: true,
    emblem: "Ξ",
    category: "core",
    address: zeroAddress,
    decimals: 18,
    isNative: true,
    description:
      "Your token trades against native ETH — Buyers pay in ETH, the native gas and settlement asset on Ink.",
    presets: ["0.01", "0.05", "0.1", "0.25"],
  },
  {
    id: "USDC",
    symbol: "USDC",
    subtitle: "USD Coin",
    logo: "/pairs/usdc.png",
    emblem: "$",
    category: "core",
    decimals: 6,
    isNative: false,
    description:
      "Your token trades against USDC — Buyers pay in USDC for dollar-denominated pricing and liquidity.",
    presets: ["25", "100", "250", "500"],
  },
  {
    id: "USDT0",
    symbol: "USDT0",
    subtitle: "Tether USD0",
    logo: "/pairs/usdt0.jpg",
    emblem: "₮",
    category: "core",
    decimals: 6,
    isNative: false,
    description:
      "Your token trades against USDT0 — Buyers pay in omnichain Tether stablecoin liquidity on Ink.",
    presets: ["25", "100", "250", "500"],
  },
  {
    id: "USDG",
    symbol: "USDG",
    subtitle: "Global Dollar",
    logo: "/pairs/usdg.png",
    emblem: "G",
    category: "core",
    decimals: 6,
    isNative: false,
    description:
      "Your token trades against USDG — Buyers pay in Global Dollar stablecoin liquidity on Ink.",
    presets: ["25", "100", "250", "500"],
  },

  // Group 2: Tokenized stocks (xStocks)
  {
    id: "wSPYx",
    symbol: "wSPYx",
    subtitle: "S&P 500",
    logo: "/pairs/wspyx.png",
    emblem: "SP",
    category: "xstock",
    decimals: 18,
    isNative: false,
    description:
      "Your token trades against wSPYx — Buyers pay in wSPYx, so your token's value tracks the S&P 500.",
    presets: ["1", "5", "10", "50"],
  },
  {
    id: "wNVDAx",
    symbol: "wNVDAx",
    subtitle: "NVIDIA",
    logo: "/pairs/wnvdax.png",
    emblem: "NV",
    category: "xstock",
    address: SEPOLIA_WNVDAX,
    decimals: 18,
    isNative: false,
    description:
      "Your token trades against wNVDAx — Buyers pay in wNVDAx, so your token's value tracks NVIDIA.",
    presets: ["1", "5", "10", "50"],
    networkNote: "Live testnet mock on Ink Sepolia",
  },
  {
    id: "wTSLAx",
    symbol: "wTSLAx",
    subtitle: "Tesla",
    logo: "/pairs/wtslax.png",
    emblem: "TS",
    category: "xstock",
    decimals: 18,
    isNative: false,
    description:
      "Your token trades against wTSLAx — Buyers pay in wTSLAx, so your token's value tracks Tesla.",
    presets: ["1", "5", "10", "50"],
  },
  {
    id: "wAAPLx",
    symbol: "wAAPLx",
    subtitle: "Apple",
    logo: "/pairs/waaplx.png",
    emblem: "AA",
    category: "xstock",
    decimals: 18,
    isNative: false,
    description:
      "Your token trades against wAAPLx — Buyers pay in wAAPLx, so your token's value tracks Apple.",
    presets: ["1", "5", "10", "50"],
  },
  {
    id: "wSPCXx",
    symbol: "wSPCXx",
    subtitle: "SpaceX",
    logo: "/pairs/wspcxx.png",
    emblem: "SX",
    category: "xstock",
    decimals: 18,
    isNative: false,
    description:
      "Your token trades against wSPCXx — Buyers pay in wSPCXx, so your token's value tracks SpaceX.",
    presets: ["1", "5", "10", "50"],
  },
  {
    id: "wPLTRx",
    symbol: "wPLTRx",
    subtitle: "Palantir",
    logo: "/pairs/wpltrx.png",
    emblem: "PL",
    category: "xstock",
    decimals: 18,
    isNative: false,
    description:
      "Your token trades against wPLTRx — Buyers pay in wPLTRx, so your token's value tracks Palantir.",
    presets: ["1", "5", "10", "50"],
  },
  {
    id: "wNFLXx",
    symbol: "wNFLXx",
    subtitle: "Netflix",
    logo: "/pairs/wnflxx.png",
    emblem: "NF",
    category: "xstock",
    decimals: 18,
    isNative: false,
    description:
      "Your token trades against wNFLXx — Buyers pay in wNFLXx, so your token's value tracks Netflix.",
    presets: ["1", "5", "10", "50"],
  },
];

const SEPOLIA_CONFIG: V4ChainConfig = {
  chainId: 763373,
  deployBlock: BigInt(inkSepoliaV4Deployment.deployBlock),
  factory: inkSepoliaV4Deployment.contracts.InktusFactory.address,
  taxHook: inkSepoliaV4Deployment.contracts.InktusTaxHook.address,
  swapRouter: inkSepoliaV4Deployment.contracts.InktusSwapRouter.address,
  poolManager: inkSepoliaV4Deployment.external.poolManager,
  quoter: inkSepoliaV4Deployment.external.quoter,
  stateView: inkSepoliaV4Deployment.external.stateView,
  quoteCurrencies: [
    {
      id: "ETH",
      symbol: "ETH",
      name: "Ether (Native)",
      address: zeroAddress,
      decimals: 18,
      isNative: true,
      logo: "/pairs/eth.png",
      logoPadded: true,
      presets: ["0.01", "0.05", "0.1", "0.25"],
    },
    {
      id: "wNVDAx",
      symbol: "wNVDAx",
      name: "Wrapped NVDAx (Mock)",
      address: SEPOLIA_WNVDAX,
      decimals: 18,
      isNative: false,
      logo: "/pairs/wnvdax.png",
      presets: ["1", "5", "10", "50"],
    },
  ],
  launchPairs: SEPOLIA_LAUNCH_PAIRS,
};

const MAINNET_QUOTES = inkMainnetV4Deployment.quoteTokens;

const MAINNET_LAUNCH_PAIRS: LaunchPairCatalogItem[] = SEPOLIA_LAUNCH_PAIRS.map((item) => {
  const mainnetAddr = MAINNET_QUOTES[item.id as keyof typeof MAINNET_QUOTES];
  const { networkNote: _dropTestnetNote, ...rest } = item;
  return {
    ...rest,
    address: mainnetAddr,
  };
});

const MAINNET_CONFIG: V4ChainConfig = {
  chainId: 57073,
  deployBlock: BigInt(inkMainnetV4Deployment.deployBlock),
  factory: inkMainnetV4Deployment.contracts.InktusFactory.address,
  taxHook: inkMainnetV4Deployment.contracts.InktusTaxHook.address,
  swapRouter: inkMainnetV4Deployment.contracts.InktusSwapRouter.address,
  poolManager: inkMainnetV4Deployment.external.poolManager,
  quoter: inkMainnetV4Deployment.external.quoter,
  stateView: inkMainnetV4Deployment.external.stateView,
  quoteCurrencies: MAINNET_LAUNCH_PAIRS.filter(
    (p): p is LaunchPairCatalogItem & { address: Address } => !!p.address,
  ).map((p) => ({
    id: p.id,
    symbol: p.symbol,
    name: p.isNative ? "Ether (Native)" : `${p.symbol} (${p.subtitle})`,
    address: p.address,
    decimals: p.decimals,
    isNative: p.isNative,
    logo: p.logo,
    logoPadded: p.logoPadded,
    presets: p.presets,
  })),
  launchPairs: MAINNET_LAUNCH_PAIRS,
};

export function getV4Config(chainId: SupportedChainId): V4ChainConfig | undefined {
  if (chainId === 57073) return isInkMainnetDeployed ? MAINNET_CONFIG : undefined;
  if (chainId === 763373) return SEPOLIA_CONFIG;
  return undefined;
}

export function findQuoteCurrency(
  config: V4ChainConfig | undefined,
  address: string,
): QuoteCurrencyOption {
  const lower = address.toLowerCase();
  const found = config?.quoteCurrencies.find((q) => q.address.toLowerCase() === lower);
  if (found) return found;
  if (lower === zeroAddress) {
    return {
      id: "ETH",
      symbol: "ETH",
      name: "Ether",
      address: zeroAddress,
      decimals: 18,
      isNative: true,
      logo: "/pairs/eth.png",
      logoPadded: true,
      presets: ["0.01", "0.05", "0.1", "0.25"],
    };
  }
  return {
    id: address,
    symbol: "QUOTE",
    name: "Quote Token",
    address: address as Address,
    decimals: 18,
    isNative: false,
    logo: "",
    presets: ["1", "5", "10", "50"],
  };
}

/** Look up local official pair logo & padding flag by symbol (`ETH`, `wNVDAx`, `USDC`, etc.). */
export function getPairLogoMeta(symbol: string): { logo?: string; padded?: boolean } {
  const lower = symbol.toLowerCase();
  const match = SEPOLIA_LAUNCH_PAIRS.find(
    (p) => p.symbol.toLowerCase() === lower || p.id.toLowerCase() === lower,
  );
  return match ? { logo: match.logo, padded: match.logoPadded } : {};
}
