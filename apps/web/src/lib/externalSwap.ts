import { zeroAddress, type Address, type Hex } from "viem";
import { inkMainnet } from "@/lib/chains";
import { inkMainnetV4Deployment } from "@/contracts/v4/inkMainnetDeployment";

/** Official verified EIP-2535 LiFiDiamond router on Ink Mainnet (57073). */
export const LIFI_DIAMOND_INK: Address = "0x864b314D4C5a0399368609581d3E8933a63b9232";

/** Official verified EIP-2535 LiFiDiamond router on Ethereum (1), Base (8453), Arbitrum (42161), and Optimism (10). */
export const LIFI_DIAMOND_STANDARD: Address = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";

export const EXTERNAL_SWAP_CHAIN_ID = inkMainnet.id;

export type CrossChainId = 57073 | 1 | 8453 | 42161 | 10;

export const LIFI_DIAMOND_BY_CHAIN: Record<CrossChainId, Address> = {
  57073: LIFI_DIAMOND_INK,
  1: LIFI_DIAMOND_STANDARD,
  8453: LIFI_DIAMOND_STANDARD,
  42161: LIFI_DIAMOND_STANDARD,
  10: LIFI_DIAMOND_STANDARD,
};

export interface ChainPaymentToken {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  isNative: boolean;
  logo?: string;
  logoPadded?: boolean;
}

export interface CrossChainOption {
  id: CrossChainId;
  name: string;
  shortLabel: string;
  isDestination?: boolean;
  diamond: Address;
  tokens: readonly ChainPaymentToken[];
}

export const CROSS_CHAIN_OPTIONS: readonly CrossChainOption[] = [
  {
    id: 57073,
    name: "Ink",
    shortLabel: "Ink",
    isDestination: true,
    diamond: LIFI_DIAMOND_INK,
    tokens: [
      {
        address: zeroAddress,
        symbol: "ETH",
        name: "Ether",
        decimals: 18,
        isNative: true,
        logo: "/pairs/eth.png",
        logoPadded: true,
      },
      {
        address: inkMainnetV4Deployment.quoteTokens.USDC,
        symbol: "USDC",
        name: "USD Coin",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdc.png",
      },
      {
        address: inkMainnetV4Deployment.quoteTokens.USDT0,
        symbol: "USDT0",
        name: "Tether USD0",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdt0.jpg",
      },
      {
        address: inkMainnetV4Deployment.quoteTokens.USDG,
        symbol: "USDG",
        name: "Global Dollar",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdg.png",
      },
    ],
  },
  {
    id: 1,
    name: "Ethereum",
    shortLabel: "ETH",
    diamond: LIFI_DIAMOND_STANDARD,
    tokens: [
      {
        address: zeroAddress,
        symbol: "ETH",
        name: "Ether",
        decimals: 18,
        isNative: true,
        logo: "/pairs/eth.png",
        logoPadded: true,
      },
      {
        address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
        symbol: "USDC",
        name: "USD Coin",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdc.png",
      },
      {
        address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
        symbol: "USDT",
        name: "Tether USD",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdt0.jpg",
      },
    ],
  },
  {
    id: 8453,
    name: "Base",
    shortLabel: "Base",
    diamond: LIFI_DIAMOND_STANDARD,
    tokens: [
      {
        address: zeroAddress,
        symbol: "ETH",
        name: "Ether",
        decimals: 18,
        isNative: true,
        logo: "/pairs/eth.png",
        logoPadded: true,
      },
      {
        address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        symbol: "USDC",
        name: "USD Coin",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdc.png",
      },
    ],
  },
  {
    id: 42161,
    name: "Arbitrum",
    shortLabel: "Arb",
    diamond: LIFI_DIAMOND_STANDARD,
    tokens: [
      {
        address: zeroAddress,
        symbol: "ETH",
        name: "Ether",
        decimals: 18,
        isNative: true,
        logo: "/pairs/eth.png",
        logoPadded: true,
      },
      {
        address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
        symbol: "USDC",
        name: "USD Coin",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdc.png",
      },
      {
        address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
        symbol: "USDT",
        name: "Tether USD",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdt0.jpg",
      },
    ],
  },
  {
    id: 10,
    name: "Optimism",
    shortLabel: "OP",
    diamond: LIFI_DIAMOND_STANDARD,
    tokens: [
      {
        address: zeroAddress,
        symbol: "ETH",
        name: "Ether",
        decimals: 18,
        isNative: true,
        logo: "/pairs/eth.png",
        logoPadded: true,
      },
      {
        address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
        symbol: "USDC",
        name: "USD Coin",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdc.png",
      },
      {
        address: "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58",
        symbol: "USDT",
        name: "Tether USD",
        decimals: 6,
        isNative: false,
        logo: "/pairs/usdt0.jpg",
      },
    ],
  },
] as const;

export const BRIDGE_SOURCE_OPTIONS: readonly CrossChainOption[] = CROSS_CHAIN_OPTIONS.filter(
  (c) => c.id !== EXTERNAL_SWAP_CHAIN_ID,
);

export function getCrossChainOption(chainId: number): CrossChainOption | undefined {
  return CROSS_CHAIN_OPTIONS.find((c) => c.id === chainId);
}

export function isSupportedCrossChainId(chainId: number): chainId is CrossChainId {
  return chainId === 57073 || chainId === 1 || chainId === 8453 || chainId === 42161 || chainId === 10;
}

export function getLiFiDiamondForChain(chainId: number): Address | undefined {
  return isSupportedCrossChainId(chainId) ? LIFI_DIAMOND_BY_CHAIN[chainId] : undefined;
}

export interface ExternalSwapQuote {
  provider: "lifi";
  tool: string;
  toolName: string;
  fromChainId: number;
  toChainId: number;
  fromToken: Address;
  toToken: Address;
  fromAmount: string;
  toAmount: string;
  toAmountMin: string;
  fromAmountUSD: string | null;
  toAmountUSD: string | null;
  feePct: number;
  executionDurationSec?: number | null;
  approvalAddress: Address;
  isPreview: boolean;
  tx: {
    to: Address;
    data: Hex;
    value: string;
    chainId: number;
    gasLimit?: string;
  };
}

export class ExternalSwapFetchError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = "QUOTE_FAILED", status = 500) {
    super(message);
    this.name = "ExternalSwapFetchError";
    this.code = code;
    this.status = status;
  }
}

export async function fetchExternalSwapQuote(
  params: {
    chainId: number;
    fromChainId?: number;
    toChainId?: number;
    fromToken: Address;
    toToken: Address;
    fromAmount: bigint;
    slippageBps: number;
    fromAddress?: Address;
    fresh?: boolean;
    scope?: "quote" | "dex";
  },
  signal?: AbortSignal,
): Promise<ExternalSwapQuote> {
  const fromChain = params.fromChainId ?? params.chainId;
  const toChain = params.toChainId ?? EXTERNAL_SWAP_CHAIN_ID;
  const qs = new URLSearchParams({
    chainId: String(params.chainId),
    fromChainId: String(fromChain),
    toChainId: String(toChain),
    fromToken: params.fromToken,
    toToken: params.toToken,
    fromAmount: params.fromAmount.toString(),
    slippage: (params.slippageBps / 10_000).toString(),
  });
  if (params.fromAddress) qs.set("fromAddress", params.fromAddress);
  if (params.fresh) qs.set("fresh", "1");
  if (params.scope) qs.set("scope", params.scope);

  const res = await fetch(`/api/swap-quote?${qs.toString()}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  const body = (await res.json().catch(() => null)) as
    | (ExternalSwapQuote & { error?: undefined })
    | { error?: string; code?: string }
    | null;

  if (!res.ok || !body || ("error" in body && body.error)) {
    const msg = (body && "error" in body && body.error) || "Unable to fetch swap quote.";
    const code = (body && "code" in body && body.code) || "QUOTE_FAILED";
    throw new ExternalSwapFetchError(msg, code, res.status);
  }

  return body as ExternalSwapQuote;
}

/** Build a direct Uniswap web app fallback URL pre-filled with Ink chain and token pair. */
export function buildUniswapSwapUrl(
  from: { address: Address; isNative: boolean },
  to: { address: Address; isNative: boolean },
): string {
  const inputCurrency = from.isNative ? "NATIVE" : from.address;
  const outputCurrency = to.isNative ? "NATIVE" : to.address;
  const qs = new URLSearchParams({
    chain: "ink",
    inputCurrency,
    outputCurrency,
  });
  return `https://app.uniswap.org/swap?${qs.toString()}`;
}

/** Format a decimal USD string from LI.FI (e.g. "12.345") cleanly for input/output subtitles. */
export function formatUsdString(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n < 0.01) return "<$0.01";
  if (n >= 1_000_000) return `~$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `~$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  return `~$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Format LI.FI estimated bridge duration in seconds (e.g. `~15s` or `~2m`). */
export function formatBridgeEta(sec: number | null | undefined): string | null {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return null;
  const rounded = Math.max(1, Math.round(sec));
  if (rounded < 60) return `~${rounded}s`;
  const mins = Math.ceil(rounded / 60);
  return `~${mins}m`;
}
