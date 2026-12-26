import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress, zeroAddress, type Address, type Hex } from "viem";
import { isHiddenToken } from "@/config/tokenBadges";
import { inkMainnetV4Deployment } from "@/contracts/v4/inkMainnetDeployment";
import {
  EXTERNAL_SWAP_CHAIN_ID,
  getCrossChainOption,
  getLiFiDiamondForChain,
  isSupportedCrossChainId,
  type ExternalSwapQuote,
} from "@/lib/externalSwap";

export const dynamic = "force-dynamic";

const PREVIEW_FROM_ADDRESS: Address = "0x000000000000000000000000000000000000dEaD";
const INK_MAINNET_ID = EXTERNAL_SWAP_CHAIN_ID;
const CACHE_TTL_MS = 8_000;
const MAX_CACHE_ENTRIES = 250;

const ALLOWED_INK_MAINNET_QUOTES = new Set<string>([
  ...Object.values(inkMainnetV4Deployment.quoteTokens).map((a) => a.toLowerCase()),
  inkMainnetV4Deployment.external.weth9.toLowerCase(),
  "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98", // kBTC
  "0xad09cd20e513e4d8cb78036f77ab9afde8555929", // kHYPE
]);

interface LifiQuoteRaw {
  tool?: string;
  toolDetails?: { name?: string };
  estimate?: {
    toAmount?: string;
    toAmountMin?: string;
    fromAmountUSD?: string;
    toAmountUSD?: string;
    approvalAddress?: string;
    executionDuration?: number;
    feeCosts?: Array<{ percentage?: string; included?: boolean }>;
  };
  transactionRequest?: {
    to?: string;
    data?: string;
    value?: string;
    chainId?: number | string;
    gasLimit?: string;
  };
  message?: string;
}

const quoteCache = new Map<string, { data: ExternalSwapQuote; at: number }>();

function pruneCache() {
  if (quoteCache.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of quoteCache) {
    if (now - v.at >= CACHE_TTL_MS) quoteCache.delete(k);
  }
  while (quoteCache.size > MAX_CACHE_ENTRIES) {
    const oldest = quoteCache.keys().next().value;
    if (oldest) quoteCache.delete(oldest);
    else break;
  }
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const legacyChainId = Number(sp.get("chainId") ?? String(INK_MAINNET_ID));
  const fromChainId = Number(sp.get("fromChainId") ?? String(legacyChainId));
  const toChainId = Number(sp.get("toChainId") ?? String(INK_MAINNET_ID));
  const rawFrom = (sp.get("fromToken") ?? "").trim();
  const rawTo = (sp.get("toToken") ?? "").trim();
  const rawAmount = (sp.get("fromAmount") ?? "").trim();
  const rawSlippage = Number(sp.get("slippage") ?? "0.01");
  const rawUser = (sp.get("fromAddress") ?? "").trim();
  const fresh = sp.get("fresh") === "1";
  const scope = (sp.get("scope") ?? "quote").trim().toLowerCase();

  if (toChainId !== INK_MAINNET_ID || !isSupportedCrossChainId(fromChainId)) {
    return NextResponse.json(
      {
        error:
          "LI.FI routing supports Ink Mainnet (57073) swaps and cross-chain bridges from supported EVM chains (Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche, Linea, Scroll, Blast) to Ink.",
        code: "UNSUPPORTED_CHAIN",
      },
      { status: 400 },
    );
  }

  const expectedDiamond = getLiFiDiamondForChain(fromChainId);
  if (!expectedDiamond) {
    return NextResponse.json(
      { error: "Unsupported source chain.", code: "UNSUPPORTED_CHAIN" },
      { status: 400 },
    );
  }

  if (!isAddress(rawFrom) || !isAddress(rawTo)) {
    return NextResponse.json({ error: "Invalid token address.", code: "INVALID_TOKEN" }, { status: 400 });
  }

  const fromLower = rawFrom.toLowerCase();
  const toLower = rawTo.toLowerCase();
  const isCrossChain = fromChainId !== toChainId;

  if (!isCrossChain && fromLower === toLower) {
    return NextResponse.json(
      { error: "Input and output tokens must differ.", code: "SAME_TOKEN" },
      { status: 400 },
    );
  }

  if (isHiddenToken(toLower) || (!isCrossChain && isHiddenToken(fromLower))) {
    return NextResponse.json(
      { error: "This token is not available for swap routing.", code: "TOKEN_UNAVAILABLE" },
      { status: 400 },
    );
  }

  if (isCrossChain) {
    const srcChain = getCrossChainOption(fromChainId);
    const allowedSourceToken = srcChain?.tokens.some(
      (t) => t.address.toLowerCase() === fromLower,
    );
    if (!allowedSourceToken) {
      return NextResponse.json(
        {
          error: "Only canonical native or stablecoin (USDC/USDT/USDB) source tokens are supported for cross-chain bridges.",
          code: "TOKEN_NOT_ALLOWLISTED",
        },
        { status: 400 },
      );
    }
  } else if (
    scope !== "dex" &&
    (!ALLOWED_INK_MAINNET_QUOTES.has(fromLower) || !ALLOWED_INK_MAINNET_QUOTES.has(toLower))
  ) {
    return NextResponse.json(
      {
        error: "Only allowlisted Ink Mainnet quote/stock assets are supported by this route.",
        code: "TOKEN_NOT_ALLOWLISTED",
      },
      { status: 400 },
    );
  }

  let amountBig: bigint;
  try {
    amountBig = BigInt(rawAmount);
    if (amountBig <= 0n) throw new Error("non-positive");
  } catch {
    return NextResponse.json({ error: "Invalid swap amount.", code: "INVALID_AMOUNT" }, { status: 400 });
  }

  const slippage = Number.isFinite(rawSlippage) ? Math.min(0.15, Math.max(0.001, rawSlippage)) : 0.01;
  const hasRealUser = isAddress(rawUser) && rawUser.toLowerCase() !== zeroAddress;
  const fromAddress: Address = hasRealUser ? getAddress(rawUser) : PREVIEW_FROM_ADDRESS;
  const fromToken = getAddress(rawFrom);
  const toToken = getAddress(rawTo);

  const cacheKey = `${fromChainId}:${toChainId}:${fromLower}:${toLower}:${amountBig.toString()}:${slippage.toFixed(4)}:${fromAddress.toLowerCase()}`;
  const hit = quoteCache.get(cacheKey);
  if (!fresh && hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json(hit.data, { headers: { "Cache-Control": "no-store" } });
  }

  const params = new URLSearchParams({
    fromChain: String(fromChainId),
    toChain: String(toChainId),
    fromToken,
    toToken,
    fromAmount: amountBig.toString(),
    fromAddress,
    slippage: slippage.toString(),
  });

  const headers: Record<string, string> = { Accept: "application/json" };
  const apiKey = process.env.LIFI_API_KEY?.trim();
  if (apiKey) headers["x-lifi-api-key"] = apiKey;

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(`https://li.quest/v1/quote?${params.toString()}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return NextResponse.json(
      { error: "Quote provider timed out. Try again shortly.", code: "UPSTREAM_TIMEOUT" },
      { status: 504 },
    );
  }

  let body: LifiQuoteRaw;
  try {
    body = (await upstreamRes.json()) as LifiQuoteRaw;
  } catch {
    return NextResponse.json(
      { error: "Invalid response from quote provider.", code: "UPSTREAM_INVALID" },
      { status: 502 },
    );
  }

  if (upstreamRes.status === 429) {
    return NextResponse.json(
      { error: "Quote rate limit reached. Try again shortly.", code: "RATE_LIMITED" },
      { status: 429 },
    );
  }

  if (!upstreamRes.ok || !body.estimate || !body.transactionRequest) {
    const srcName = getCrossChainOption(fromChainId)?.name ?? `chain ${fromChainId}`;
    const msg =
      body.message && body.message.includes("/fromChain")
        ? `Bridge routing from ${srcName} to Ink is currently unavailable on LI.FI.`
        : body.message || "No route found for this amount.";
    return NextResponse.json(
      { error: msg, code: "NO_ROUTE" },
      { status: upstreamRes.status === 404 || body.message?.includes("/fromChain") ? 404 : 502 },
    );
  }

  const txToRaw = body.transactionRequest.to ?? "";
  const txDataRaw = body.transactionRequest.data ?? "";
  const txChainId =
    body.transactionRequest.chainId !== undefined
      ? Number(body.transactionRequest.chainId)
      : fromChainId;
  const approvalRaw = body.estimate.approvalAddress ?? "";

  // Strict router & approval target verification against official verified LiFiDiamond for the source chain.
  if (
    !isAddress(txToRaw) ||
    txToRaw.toLowerCase() !== expectedDiamond.toLowerCase() ||
    txChainId !== fromChainId ||
    !txDataRaw.startsWith("0x") ||
    txDataRaw.length <= 10
  ) {
    return NextResponse.json(
      { error: "Router address verification failed.", code: "UNVERIFIED_ROUTER" },
      { status: 502 },
    );
  }

  const isNativeIn = fromLower === zeroAddress;
  if (!isNativeIn) {
    if (!isAddress(approvalRaw) || approvalRaw.toLowerCase() !== expectedDiamond.toLowerCase()) {
      return NextResponse.json(
        { error: "Approval target verification failed.", code: "UNVERIFIED_APPROVAL" },
        { status: 502 },
      );
    }
  }

  const toAmount = body.estimate.toAmount ?? "0";
  const toAmountMin = body.estimate.toAmountMin ?? toAmount;
  try {
    if (BigInt(toAmount) <= 0n || BigInt(toAmountMin) < 0n) {
      return NextResponse.json({ error: "Zero output quote returned.", code: "NO_ROUTE" }, { status: 404 });
    }
  } catch {
    return NextResponse.json({ error: "Malformed quote amount returned.", code: "UPSTREAM_INVALID" }, { status: 502 });
  }

  const rawFeeSum = (body.estimate.feeCosts ?? []).reduce((sum, f) => {
    const p = Number(f.percentage ?? 0);
    return Number.isFinite(p) && p > 0 ? sum + p : sum;
  }, 0);
  const feePct = Math.round(rawFeeSum * 10_000) / 100; // e.g. 0.0025 -> 0.25 (%)
  const execDuration =
    typeof body.estimate.executionDuration === "number" &&
    Number.isFinite(body.estimate.executionDuration)
      ? body.estimate.executionDuration
      : null;

  const payload: ExternalSwapQuote = {
    provider: "lifi",
    tool: body.tool ?? "lifi",
    toolName: body.toolDetails?.name || body.tool || "LI.FI",
    fromChainId,
    toChainId,
    fromToken,
    toToken,
    fromAmount: amountBig.toString(),
    toAmount,
    toAmountMin,
    fromAmountUSD: body.estimate.fromAmountUSD ?? null,
    toAmountUSD: body.estimate.toAmountUSD ?? null,
    feePct,
    executionDurationSec: execDuration,
    approvalAddress: expectedDiamond,
    isPreview: !hasRealUser,
    tx: {
      to: expectedDiamond,
      data: txDataRaw as Hex,
      value: body.transactionRequest.value ?? "0x0",
      chainId: fromChainId,
      gasLimit: body.transactionRequest.gasLimit,
    },
  };

  pruneCache();
  quoteCache.set(cacheKey, { data: payload, at: Date.now() });

  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
