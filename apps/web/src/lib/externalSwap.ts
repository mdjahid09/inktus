import type { Address, Hex } from "viem";
import { inkMainnet } from "@/lib/chains";

/** Official verified EIP-2535 LiFiDiamond router on Ink Mainnet (57073). */
export const LIFI_DIAMOND_INK: Address = "0x864b314D4C5a0399368609581d3E8933a63b9232";

export const EXTERNAL_SWAP_CHAIN_ID = inkMainnet.id;

export interface ExternalSwapQuote {
  provider: "lifi";
  tool: string;
  toolName: string;
  fromToken: Address;
  toToken: Address;
  fromAmount: string;
  toAmount: string;
  toAmountMin: string;
  fromAmountUSD: string | null;
  toAmountUSD: string | null;
  feePct: number;
  approvalAddress: Address;
  isPreview: boolean;
  tx: {
    to: Address;
    data: Hex;
    value: string;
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
  const qs = new URLSearchParams({
    chainId: String(params.chainId),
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

  if (!res.ok || !body || "error" in body && body.error) {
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
