import { NextRequest, NextResponse } from "next/server";
import { OrderRequest } from "@nktkas/hyperliquid/api/exchange";
import { canonicalize, createL1ActionHash } from "@nktkas/hyperliquid/signing";
import { formatPrice as formatHlPrice, formatSize as formatHlSize } from "@nktkas/hyperliquid/utils";
import {
  encodeFunctionData,
  formatUnits,
  getAddress,
  isAddress,
  parseAbi,
  parseUnits,
  zeroAddress,
  type Address,
} from "viem";
import { GET as getDexTokensHandler } from "@/app/api/dex-tokens/route";
import { GET as getPricesHandler, type LivePricesResponse } from "@/app/api/prices/route";
import { GET as getSwapQuoteHandler } from "@/app/api/swap-quote/route";
import { isHiddenToken } from "@/config/tokenBadges";
import { inkMainnetV4Deployment } from "@/contracts/v4/inkMainnetDeployment";
import { resolveDexSymbolLogo, type DexTokensResponse, type TokenLookupResult } from "@/lib/dexTokens";
import {
  buildUniswapSwapUrl,
  EXTERNAL_SWAP_CHAIN_ID,
  LIFI_DIAMOND_INK,
  type ExternalSwapQuote,
} from "@/lib/externalSwap";
import {
  getHlCoinForPriceKey,
  HL_BUILDER_ADDRESS,
  HL_BUILDER_FEE_TENTHS_BPS,
  loadHlAssetCatalog,
} from "@/lib/hyperliquid";
import {
  MCP_ENDPOINT_URL,
  MCP_PRINCIPLE,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MCP_SUPPORTED_PROTOCOL_VERSIONS,
  MCP_TOOLS,
} from "@/lib/mcpCatalog";
import { PERP_MARKETS } from "@/lib/showcaseMarkets";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;
const INK_CHAIN_ID = EXTERNAL_SWAP_CHAIN_ID; // 57073
const ERC20_APPROVE_ABI = parseAbi([
  "function approve(address spender, uint256 value) returns (bool)",
]);

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Authorization",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

// Reject any attempt to pass signing material or credentials to this non-custodial MCP server.
const FORBIDDEN_SECRET_KEYS = new Set([
  "privatekey",
  "private_key",
  "privkey",
  "secretkey",
  "secret_key",
  "seed",
  "seedphrase",
  "seed_phrase",
  "mnemonic",
  "signature",
  "signedtx",
  "signed_tx",
  "rawsignedtransaction",
]);

interface CoreInkToken {
  symbol: string;
  name: string;
  address: Address;
  decimals: number;
  isNative: boolean;
  priceKey: string;
  category: "Native" | "Stablecoin" | "Wrapped" | "xStocks";
}

const CORE_INK_TOKENS: readonly CoreInkToken[] = [
  {
    symbol: "ETH",
    name: "Ether",
    address: zeroAddress,
    decimals: 18,
    isNative: true,
    priceKey: "ETH",
    category: "Native",
  },
  {
    symbol: "WETH",
    name: "Wrapped Ether",
    address: inkMainnetV4Deployment.external.weth9,
    decimals: 18,
    isNative: false,
    priceKey: "ETH",
    category: "Wrapped",
  },
  {
    symbol: "USDC",
    name: "USD Coin",
    address: inkMainnetV4Deployment.quoteTokens.USDC,
    decimals: 6,
    isNative: false,
    priceKey: "USDC",
    category: "Stablecoin",
  },
  {
    symbol: "USDT0",
    name: "Tether USD0",
    address: inkMainnetV4Deployment.quoteTokens.USDT0,
    decimals: 6,
    isNative: false,
    priceKey: "USDT0",
    category: "Stablecoin",
  },
  {
    symbol: "USDG",
    name: "Global Dollar",
    address: inkMainnetV4Deployment.quoteTokens.USDG,
    decimals: 6,
    isNative: false,
    priceKey: "USDG",
    category: "Stablecoin",
  },
  {
    symbol: "kBTC",
    name: "Kraken Wrapped Bitcoin",
    address: "0x73E0C0d45E048D25Fc26Fa3159b0aA04Bfa4Db98",
    decimals: 8,
    isNative: false,
    priceKey: "BTC",
    category: "Wrapped",
  },
  {
    symbol: "kHYPE",
    name: "Kraken Wrapped HYPE",
    address: "0xaD09CD20E513e4D8cB78036f77AB9afde8555929",
    decimals: 18,
    isNative: false,
    priceKey: "HYPE",
    category: "Wrapped",
  },
  {
    symbol: "wSPYx",
    name: "Wrapped S&P 500 xStock",
    address: inkMainnetV4Deployment.quoteTokens.wSPYx,
    decimals: 18,
    isNative: false,
    priceKey: "SPY",
    category: "xStocks",
  },
  {
    symbol: "wNVDAx",
    name: "Wrapped NVIDIA xStock",
    address: inkMainnetV4Deployment.quoteTokens.wNVDAx,
    decimals: 18,
    isNative: false,
    priceKey: "NVDA",
    category: "xStocks",
  },
  {
    symbol: "wTSLAx",
    name: "Wrapped Tesla xStock",
    address: inkMainnetV4Deployment.quoteTokens.wTSLAx,
    decimals: 18,
    isNative: false,
    priceKey: "TSLA",
    category: "xStocks",
  },
  {
    symbol: "wAAPLx",
    name: "Wrapped Apple xStock",
    address: inkMainnetV4Deployment.quoteTokens.wAAPLx,
    decimals: 18,
    isNative: false,
    priceKey: "AAPL",
    category: "xStocks",
  },
  {
    symbol: "wSPCXx",
    name: "Wrapped SpaceX xStock",
    address: inkMainnetV4Deployment.quoteTokens.wSPCXx,
    decimals: 18,
    isNative: false,
    priceKey: "SPCX",
    category: "xStocks",
  },
  {
    symbol: "wPLTRx",
    name: "Wrapped Palantir xStock",
    address: inkMainnetV4Deployment.quoteTokens.wPLTRx,
    decimals: 18,
    isNative: false,
    priceKey: "PLTR",
    category: "xStocks",
  },
  {
    symbol: "wNFLXx",
    name: "Wrapped Netflix xStock",
    address: inkMainnetV4Deployment.quoteTokens.wNFLXx,
    decimals: 18,
    isNative: false,
    priceKey: "NFLX",
    category: "xStocks",
  },
] as const;

const CORE_BY_SYMBOL = new Map<string, CoreInkToken>(
  CORE_INK_TOKENS.map((t) => [t.symbol.toLowerCase(), t]),
);
const CORE_BY_ADDRESS = new Map<string, CoreInkToken>(
  CORE_INK_TOKENS.map((t) => [t.address.toLowerCase(), t]),
);

type JsonRpcId = string | number | null;

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcSuccess {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result: unknown;
}

interface JsonRpcError {
  jsonrpc: "2.0";
  id: JsonRpcId;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

class InvalidParamsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidParamsError";
  }
}

interface ToolCallOutcome {
  data: Record<string, unknown>;
  isError?: boolean;
}

function jsonResponse(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

function rpcSuccess(id: JsonRpcId, result: unknown): JsonRpcSuccess {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcError {
  return {
    jsonrpc: "2.0",
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

function toMcpToolResult(outcome: ToolCallOutcome) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(outcome.data, null, 2),
      },
    ],
    structuredContent: outcome.data,
    isError: Boolean(outcome.isError),
  };
}

function containsForbiddenSecretKeys(value: unknown, depth = 0): string | null {
  if (depth > 6 || value === null || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsForbiddenSecretKeys(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) {
      return key;
    }
    const hit = containsForbiddenSecretKeys(nested, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asOptionalString(v: unknown, fieldName: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") {
    throw new InvalidParamsError(`Parameter "${fieldName}" must be a string.`);
  }
  return v.trim();
}

function asRequiredString(v: unknown, fieldName: string): string {
  if (typeof v !== "string" || !v.trim()) {
    throw new InvalidParamsError(`Parameter "${fieldName}" is required and must be a non-empty string.`);
  }
  return v.trim();
}

function asPositiveNumberOrString(v: unknown, fieldName: string): string {
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v <= 0) {
      throw new InvalidParamsError(`Parameter "${fieldName}" must be a positive number.`);
    }
    return String(v);
  }
  if (typeof v === "string" && v.trim()) {
    const clean = v.trim();
    const num = Number(clean);
    if (!Number.isFinite(num) || num <= 0) {
      throw new InvalidParamsError(`Parameter "${fieldName}" must be a positive decimal number.`);
    }
    return clean;
  }
  throw new InvalidParamsError(`Parameter "${fieldName}" is required and must be a positive number.`);
}

async function fetchLivePricesInternal(): Promise<LivePricesResponse | null> {
  try {
    const res = await getPricesHandler();
    if (!res.ok) return null;
    return (await res.json()) as LivePricesResponse;
  } catch {
    return null;
  }
}

async function fetchDexTokensInternal(): Promise<DexTokensResponse | null> {
  try {
    const req = new NextRequest("https://www.inktus.xyz/api/dex-tokens");
    const res = await getDexTokensHandler(req);
    if (!res.ok) return null;
    return (await res.json()) as DexTokensResponse;
  } catch {
    return null;
  }
}

async function lookupTokenInternal(
  address: string,
): Promise<{ ok: true; token: TokenLookupResult } | { ok: false; status: number; error: string }> {
  try {
    const req = new NextRequest(
      `https://www.inktus.xyz/api/dex-tokens?address=${encodeURIComponent(address)}`,
    );
    const res = await getDexTokensHandler(req);
    const body = (await res.json().catch(() => null)) as
      | TokenLookupResult
      | { error?: string }
      | null;
    if (!res.ok || !body || ("error" in body && typeof body.error === "string")) {
      return {
        ok: false,
        status: res.status,
        error:
          (body && "error" in body && typeof body.error === "string" && body.error) ||
          "Token not found on Ink Mainnet (57073).",
      };
    }
    return { ok: true, token: body as TokenLookupResult };
  } catch {
    return {
      ok: false,
      status: 502,
      error: "Failed to query Ink Mainnet token metadata.",
    };
  }
}

/* ============================================================================
 * Tool 1: list_ink_tokens
 * ========================================================================== */
async function toolListInkTokens(args: Record<string, unknown>): Promise<ToolCallOutcome> {
  const sourceFilter = asOptionalString(args.sourceFilter, "sourceFilter") || "all";
  const allowedFilters = new Set(["all", "core", "dex", "Sentry", "Hookit", "Krakt", "Ink DEX"]);
  if (!allowedFilters.has(sourceFilter)) {
    throw new InvalidParamsError(
      'Parameter "sourceFilter" must be one of: all, core, dex, Sentry, Hookit, Krakt, Ink DEX.',
    );
  }

  const search = (asOptionalString(args.search, "search") ?? "").toLowerCase();

  let limit = 25;
  if (args.limit !== undefined) {
    if (typeof args.limit !== "number" || !Number.isInteger(args.limit) || args.limit < 1 || args.limit > 50) {
      throw new InvalidParamsError('Parameter "limit" must be an integer between 1 and 50.');
    }
    limit = args.limit;
  }

  const [dexResp, pricesResp] = await Promise.all([
    fetchDexTokensInternal(),
    fetchLivePricesInternal(),
  ]);

  const livePrices = pricesResp?.prices ?? {};

  const includeCore = sourceFilter === "all" || sourceFilter === "core";
  const includeDex = sourceFilter !== "core";

  const coreTokens = includeCore
    ? CORE_INK_TOKENS.filter((t) => {
        if (!search) return true;
        return (
          t.symbol.toLowerCase().includes(search) ||
          t.name.toLowerCase().includes(search) ||
          t.address.toLowerCase().includes(search)
        );
      }).map((t) => {
        const priceUsd =
          t.category === "Stablecoin"
            ? 1.0
            : livePrices[t.priceKey]?.price ?? null;
        const change24h =
          t.category === "Stablecoin"
            ? 0
            : livePrices[t.priceKey]?.change24h ?? null;
        const logoMeta = resolveDexSymbolLogo(t.symbol);
        return {
          symbol: t.symbol,
          name: t.name,
          address: t.address,
          decimals: t.decimals,
          isNative: t.isNative,
          category: t.category,
          sourceTag: "Core Ink" as const,
          logoUrl: logoMeta.logo ?? null,
          logoPadded: Boolean(logoMeta.padded),
          priceUsd,
          change24h,
          marketCapUsd: null,
          hasDexPool: true,
        };
      })
    : [];

  const rawDexPairs = dexResp?.pairs ?? [];
  const graduatedDexTokens = includeDex
    ? rawDexPairs
        .filter((p) => {
          const tag = p.sourceTag ?? "Ink DEX";
          if (
            sourceFilter === "Sentry" ||
            sourceFilter === "Hookit" ||
            sourceFilter === "Krakt" ||
            sourceFilter === "Ink DEX"
          ) {
            if (tag !== sourceFilter) return false;
          }
          if (!search) return true;
          return (
            p.baseSymbol.toLowerCase().includes(search) ||
            p.baseName.toLowerCase().includes(search) ||
            p.pair.toLowerCase().includes(search) ||
            p.baseAddress.toLowerCase().includes(search) ||
            p.dexName.toLowerCase().includes(search) ||
            tag.toLowerCase().includes(search)
          );
        })
        .slice(0, limit)
        .map((p) => ({
          symbol: p.baseSymbol,
          name: p.baseName,
          address: p.baseAddress,
          decimals: p.baseDecimals ?? null,
          pair: p.pair,
          quoteSymbol: p.quoteSymbol,
          quoteAddress: p.quoteAddress,
          pairAddress: p.pairAddress,
          dexName: p.dexName,
          sourceTag: p.sourceTag ?? "Ink DEX",
          venueTag: p.venueTag ?? null,
          logoUrl: p.logo ?? null,
          logoPadded: Boolean(p.logoPadded),
          priceUsd: p.priceUsd > 0 ? p.priceUsd : null,
          change24h: p.priceUsd > 0 ? p.change24h : null,
          volume24hUsd: p.volume24hUsd > 0 ? p.volume24hUsd : null,
          liquidityUsd: p.liquidityUsd > 0 ? p.liquidityUsd : null,
          marketCapUsd: p.marketCapUsd ?? p.fdvUsd ?? null,
          fdvUsd: p.fdvUsd ?? null,
          hasDexPool: true,
          explorerUrl: p.explorerUrl,
        }))
    : [];

  return {
    data: {
      chain: "ink",
      chainId: INK_CHAIN_ID,
      network: "Ink Mainnet",
      dexDataSource: dexResp?.source ?? "unavailable",
      stale: dexResp?.stale ?? true,
      updatedAt: new Date(dexResp?.updatedAt ?? Date.now()).toISOString(),
      coreTokens,
      graduatedDexTokens,
      counts: {
        core: coreTokens.length,
        graduatedDex: graduatedDexTokens.length,
      },
    },
  };
}

/* ============================================================================
 * Tool 2: lookup_token
 * ========================================================================== */
async function toolLookupToken(args: Record<string, unknown>): Promise<ToolCallOutcome> {
  const rawAddress = asRequiredString(args.address, "address");
  if (!isAddress(rawAddress)) {
    throw new InvalidParamsError(
      'Parameter "address" must be a valid 20-byte EVM contract address (0x...).',
    );
  }
  const checksumAddr = getAddress(rawAddress);

  if (checksumAddr === zeroAddress) {
    const pricesResp = await fetchLivePricesInternal();
    const eth = pricesResp?.prices?.ETH;
    return {
      data: {
        chain: "ink",
        chainId: INK_CHAIN_ID,
        address: zeroAddress,
        name: "Ether",
        symbol: "ETH",
        decimals: 18,
        sourceTag: "Core Ink",
        logoUrl: "/pairs/eth.png",
        logoPadded: true,
        hasDexPool: true,
        graduated: true,
        priceUsd: eth?.price ?? null,
        change24h: eth?.change24h ?? null,
        marketCapUsd: null,
        fdvUsd: null,
        explorerUrl: "https://explorer.inkonchain.com",
        source: "native",
      },
    };
  }

  const lookup = await lookupTokenInternal(checksumAddr);
  if (!lookup.ok) {
    return {
      isError: true,
      data: {
        error: lookup.error,
        code: lookup.status === 404 ? "TOKEN_NOT_FOUND" : "LOOKUP_FAILED",
        address: checksumAddr,
        chainId: INK_CHAIN_ID,
      },
    };
  }

  const t = lookup.token;
  return {
    data: {
      chain: t.chain,
      chainId: t.chainId,
      address: t.address,
      name: t.name,
      symbol: t.symbol,
      decimals: t.decimals,
      logoUrl: t.logo ?? null,
      logoPadded: Boolean(t.logoPadded),
      sourceTag: t.sourceTag,
      venueTag: t.venueTag ?? null,
      hasDexPool: t.hasDexPool,
      graduated: t.graduated,
      ...(t.hasDexPool
        ? {}
        : { notice: "No DEX pool yet (bonding curve / ungraduated)" }),
      priceUsd: t.priceUsd,
      change24h: t.change24h,
      volume24hUsd: t.volume24hUsd,
      liquidityUsd: t.liquidityUsd,
      marketCapUsd: t.marketCapUsd ?? t.fdvUsd ?? null,
      fdvUsd: t.fdvUsd ?? null,
      dexName: t.dexName ?? null,
      pairAddress: t.pairAddress ?? null,
      quoteSymbol: t.quoteSymbol ?? null,
      quoteAddress: t.quoteAddress ?? null,
      explorerUrl: t.explorerUrl,
      source: t.source,
    },
  };
}

/* ============================================================================
 * Tool 3: get_perp_markets
 * ========================================================================== */
async function toolGetPerpMarkets(args: Record<string, unknown>): Promise<ToolCallOutcome> {
  const category = asOptionalString(args.category, "category") || "all";
  if (category !== "all" && category !== "Crypto" && category !== "xStocks") {
    throw new InvalidParamsError('Parameter "category" must be one of: all, Crypto, xStocks.');
  }

  const symbolFilter = (asOptionalString(args.symbol, "symbol") ?? "")
    .toUpperCase()
    .replace(/-(USDC|PERP)$/, "");

  const [pricesResp, catalog] = await Promise.all([
    fetchLivePricesInternal(),
    loadHlAssetCatalog().catch(() => null),
  ]);

  const livePrices = pricesResp?.prices ?? {};

  const markets = PERP_MARKETS.filter((m) => {
    if (category !== "all" && m.category !== category) return false;
    if (!symbolFilter) return true;
    return (
      m.base.toUpperCase() === symbolFilter ||
      m.priceKey.toUpperCase() === symbolFilter ||
      m.pair.toUpperCase().includes(symbolFilter) ||
      m.name.toUpperCase().includes(symbolFilter)
    );
  }).map((m) => {
    const live = livePrices[m.priceKey];
    const hlCoin = getHlCoinForPriceKey(m.priceKey, catalog);
    const meta = catalog?.get(hlCoin);

    return {
      id: m.id,
      pair: m.pair,
      symbol: m.base,
      hlCoin,
      assetId: meta?.assetId ?? null,
      name: m.name,
      category: m.category,
      markPrice: live?.price ?? null,
      change24hPct: live?.change24h ?? null,
      fundingRate8hPct: live?.funding ?? null,
      volume24hUsd: live?.volume24h ?? null,
      openInterestUsd: live?.openInterest ?? null,
      maxLeverage: meta?.maxLeverage ?? m.maxLeverage,
      szDecimals: meta?.szDecimals ?? m.sizeDecimals,
      priceSource: live?.source ?? null,
    };
  });

  return {
    data: {
      venue: "Hyperliquid L1",
      source: pricesResp?.source ?? "fallback",
      updatedAt: pricesResp?.updatedAt ?? new Date().toISOString(),
      count: markets.length,
      markets,
    },
  };
}

/* ============================================================================
 * Tool 4: prepare_swap
 * ========================================================================== */
interface ResolvedSwapToken {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  isNative: boolean;
  hasDexPool: boolean;
  sourceTag: string;
  logoUrl?: string | null;
  logoPadded?: boolean;
}

async function resolveSwapToken(
  input: string,
  fieldName: string,
): Promise<
  | { ok: true; token: ResolvedSwapToken }
  | { ok: false; code: string; error: string; token?: Partial<ResolvedSwapToken> }
> {
  const bySymbol = CORE_BY_SYMBOL.get(input.toLowerCase());
  if (bySymbol) {
    const logoMeta = resolveDexSymbolLogo(bySymbol.symbol);
    return {
      ok: true,
      token: {
        address: bySymbol.address,
        symbol: bySymbol.symbol,
        name: bySymbol.name,
        decimals: bySymbol.decimals,
        isNative: bySymbol.isNative,
        hasDexPool: true,
        sourceTag: "Core Ink",
        logoUrl: logoMeta.logo ?? null,
        logoPadded: Boolean(logoMeta.padded),
      },
    };
  }

  if (!isAddress(input)) {
    throw new InvalidParamsError(
      `Parameter "${fieldName}" must be a known Ink symbol (${CORE_INK_TOKENS.map((t) => t.symbol).join(", ")}) or a valid 0x... Ink Mainnet address.`,
    );
  }

  const checksum = getAddress(input);
  if (isHiddenToken(checksum)) {
    return {
      ok: false,
      code: "TOKEN_UNAVAILABLE",
      error: "This token is not available on Inktus.",
    };
  }

  const byCoreAddr = CORE_BY_ADDRESS.get(checksum.toLowerCase());
  if (byCoreAddr) {
    const logoMeta = resolveDexSymbolLogo(byCoreAddr.symbol);
    return {
      ok: true,
      token: {
        address: byCoreAddr.address,
        symbol: byCoreAddr.symbol,
        name: byCoreAddr.name,
        decimals: byCoreAddr.decimals,
        isNative: byCoreAddr.isNative,
        hasDexPool: true,
        sourceTag: "Core Ink",
        logoUrl: logoMeta.logo ?? null,
        logoPadded: Boolean(logoMeta.padded),
      },
    };
  }

  const lookup = await lookupTokenInternal(checksum);
  if (!lookup.ok) {
    return {
      ok: false,
      code: lookup.status === 404 ? "TOKEN_NOT_FOUND" : "LOOKUP_FAILED",
      error: lookup.error,
    };
  }

  const t = lookup.token;
  return {
    ok: true,
    token: {
      address: getAddress(t.address),
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      isNative: false,
      hasDexPool: t.hasDexPool,
      sourceTag: t.sourceTag,
      logoUrl: t.logo ?? null,
      logoPadded: Boolean(t.logoPadded),
    },
  };
}

async function toolPrepareSwap(args: Record<string, unknown>): Promise<ToolCallOutcome> {
  const rawTokenIn = asRequiredString(args.tokenIn, "tokenIn");
  const rawTokenOut = asRequiredString(args.tokenOut, "tokenOut");
  const rawAmountIn = asPositiveNumberOrString(args.amountIn, "amountIn");
  const amountInIsRaw = Boolean(args.amountInIsRaw);

  let slippageBps = 100;
  if (args.slippageBps !== undefined) {
    if (
      typeof args.slippageBps !== "number" ||
      !Number.isFinite(args.slippageBps) ||
      args.slippageBps < 10 ||
      args.slippageBps > 1500
    ) {
      throw new InvalidParamsError(
        'Parameter "slippageBps" must be a number between 10 (0.1%) and 1500 (15%).',
      );
    }
    slippageBps = Math.round(args.slippageBps);
  }

  const rawUserAddress = asOptionalString(args.userAddress, "userAddress");
  let userAddress: Address | undefined;
  if (rawUserAddress) {
    if (!isAddress(rawUserAddress) || rawUserAddress.toLowerCase() === zeroAddress) {
      throw new InvalidParamsError(
        'Parameter "userAddress" must be a valid non-zero EVM address (0x...).',
      );
    }
    userAddress = getAddress(rawUserAddress);
  }

  const [inRes, outRes] = await Promise.all([
    resolveSwapToken(rawTokenIn, "tokenIn"),
    resolveSwapToken(rawTokenOut, "tokenOut"),
  ]);

  if (!inRes.ok) {
    return {
      isError: true,
      data: { prepared: false, code: inRes.code, error: inRes.error },
    };
  }
  if (!outRes.ok) {
    return {
      isError: true,
      data: { prepared: false, code: outRes.code, error: outRes.error },
    };
  }

  const tokenIn = inRes.token;
  const tokenOut = outRes.token;

  if (tokenIn.address.toLowerCase() === tokenOut.address.toLowerCase()) {
    throw new InvalidParamsError('Parameters "tokenIn" and "tokenOut" must be different tokens.');
  }

  // Graceful ungraduated / bonding-curve guard before attempting DEX routing
  if (!tokenIn.hasDexPool || !tokenOut.hasDexPool) {
    const ungraduated = !tokenIn.hasDexPool ? tokenIn : tokenOut;
    return {
      data: {
        prepared: false,
        signed: false,
        code: "NO_DEX_POOL",
        notice: "No DEX pool yet (bonding curve / ungraduated)",
        token: {
          address: ungraduated.address,
          symbol: ungraduated.symbol,
          name: ungraduated.name,
          decimals: ungraduated.decimals,
          sourceTag: ungraduated.sourceTag,
          hasDexPool: false,
        },
      },
    };
  }

  let amountInWei: bigint;
  try {
    amountInWei = amountInIsRaw
      ? BigInt(rawAmountIn)
      : parseUnits(rawAmountIn, tokenIn.decimals);
    if (amountInWei <= 0n) throw new Error("non-positive");
  } catch {
    throw new InvalidParamsError(
      `Invalid "amountIn" ("${rawAmountIn}") for ${tokenIn.symbol} (${tokenIn.decimals} decimals).`,
    );
  }

  const params = new URLSearchParams({
    chainId: String(INK_CHAIN_ID),
    fromToken: tokenIn.address,
    toToken: tokenOut.address,
    fromAmount: amountInWei.toString(),
    slippage: (slippageBps / 10_000).toString(),
    scope: "dex",
    fresh: "1",
  });
  if (userAddress) params.set("fromAddress", userAddress);

  const quoteRes = await getSwapQuoteHandler(
    new NextRequest(`https://www.inktus.xyz/api/swap-quote?${params.toString()}`),
  );
  const quoteBody = (await quoteRes.json().catch(() => null)) as
    | ExternalSwapQuote
    | { error?: string; code?: string }
    | null;

  if (!quoteRes.ok || !quoteBody || ("error" in quoteBody && quoteBody.error)) {
    const code =
      quoteBody && "code" in quoteBody && typeof quoteBody.code === "string"
        ? quoteBody.code
        : quoteRes.status === 429
          ? "RATE_LIMITED"
          : "NO_ROUTE";
    const errMsg =
      quoteBody && "error" in quoteBody && typeof quoteBody.error === "string"
        ? quoteBody.error
        : "Unable to find an Ink Mainnet swap route for this pair and amount.";

    return {
      isError: true,
      data: {
        prepared: false,
        signed: false,
        code,
        error: errMsg,
        chainId: INK_CHAIN_ID,
        uniswapFallbackUrl: buildUniswapSwapUrl(tokenIn, tokenOut),
      },
    };
  }

  const quote = quoteBody as ExternalSwapQuote;

  // Defense-in-depth verification against official LiFiDiamond on Ink Mainnet (57073)
  if (quote.tx.to.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase()) {
    return {
      isError: true,
      data: {
        prepared: false,
        signed: false,
        code: "UNVERIFIED_ROUTER",
        error: "Swap router verification failed.",
      },
    };
  }

  const approvalRequired = !tokenIn.isNative
    ? {
        required: true,
        token: tokenIn.address,
        symbol: tokenIn.symbol,
        spender: LIFI_DIAMOND_INK,
        amountRaw: amountInWei.toString(),
        unsignedApproveTransaction: {
          to: tokenIn.address,
          data: encodeFunctionData({
            abi: ERC20_APPROVE_ABI,
            functionName: "approve",
            args: [LIFI_DIAMOND_INK, amountInWei],
          }),
          value: "0x0",
          chainId: INK_CHAIN_ID,
        },
      }
    : { required: false };

  return {
    data: {
      prepared: true,
      signed: false,
      principle: MCP_PRINCIPLE,
      note: quote.isPreview
        ? "Preview unsigned transaction prepared (pass userAddress for recipient-bound executable calldata). Sign and broadcast with your own wallet."
        : "Unsigned Ink Mainnet (57073) swap transaction prepared. Sign and broadcast with your own wallet.",
      chainId: INK_CHAIN_ID,
      network: "Ink Mainnet",
      preparedFor: userAddress ?? null,
      quote: {
        provider: quote.provider,
        routeTool: quote.toolName,
        tokenIn: {
          address: tokenIn.address,
          symbol: tokenIn.symbol,
          decimals: tokenIn.decimals,
          sourceTag: tokenIn.sourceTag,
          logoUrl: tokenIn.logoUrl ?? null,
          logoPadded: Boolean(tokenIn.logoPadded),
        },
        tokenOut: {
          address: tokenOut.address,
          symbol: tokenOut.symbol,
          decimals: tokenOut.decimals,
          sourceTag: tokenOut.sourceTag,
          logoUrl: tokenOut.logoUrl ?? null,
          logoPadded: Boolean(tokenOut.logoPadded),
        },
        amountInRaw: amountInWei.toString(),
        amountInFormatted: formatUnits(amountInWei, tokenIn.decimals),
        amountOutRaw: quote.toAmount,
        amountOutFormatted: formatUnits(BigInt(quote.toAmount), tokenOut.decimals),
        amountOutMinRaw: quote.toAmountMin,
        amountOutMinFormatted: formatUnits(BigInt(quote.toAmountMin), tokenOut.decimals),
        fromAmountUSD: quote.fromAmountUSD,
        toAmountUSD: quote.toAmountUSD,
        slippageBps,
        feePct: quote.feePct,
        isPreview: quote.isPreview,
      },
      approval: approvalRequired,
      unsignedTransaction: {
        to: quote.tx.to,
        data: quote.tx.data,
        value: quote.tx.value,
        chainId: INK_CHAIN_ID,
        ...(quote.tx.gasLimit ? { gasLimit: quote.tx.gasLimit } : {}),
      },
    },
  };
}

/* ============================================================================
 * Tool 5: prepare_perp_order
 * ========================================================================== */
async function toolPreparePerpOrder(args: Record<string, unknown>): Promise<ToolCallOutcome> {
  const rawSymbol = asRequiredString(args.symbol, "symbol");
  const rawSide = asRequiredString(args.side, "side").toLowerCase();
  const rawSize = asPositiveNumberOrString(args.size, "size");
  const rawOrderType = asRequiredString(args.orderType, "orderType").toLowerCase();
  const reduceOnly = Boolean(args.reduceOnly);

  if (rawSide !== "long" && rawSide !== "short" && rawSide !== "buy" && rawSide !== "sell") {
    throw new InvalidParamsError('Parameter "side" must be one of: long, short, buy, sell.');
  }
  const isBuy = rawSide === "long" || rawSide === "buy";

  if (rawOrderType !== "market" && rawOrderType !== "limit") {
    throw new InvalidParamsError('Parameter "orderType" must be either "market" or "limit".');
  }

  let limitTif: "Gtc" | "Ioc" | "Alo" = "Gtc";
  if (args.tif !== undefined) {
    const tifRaw = asRequiredString(args.tif, "tif");
    if (tifRaw !== "Gtc" && tifRaw !== "Ioc" && tifRaw !== "Alo") {
      throw new InvalidParamsError('Parameter "tif" must be one of: Gtc, Ioc, Alo.');
    }
    limitTif = tifRaw;
  }

  let userPriceNum: number | null = null;
  if (args.price !== undefined && args.price !== null && args.price !== "") {
    userPriceNum = Number(asPositiveNumberOrString(args.price, "price"));
  }
  if (rawOrderType === "limit" && userPriceNum === null) {
    throw new InvalidParamsError('Parameter "price" is required for limit orders.');
  }

  const normalizedKey = rawSymbol
    .toUpperCase()
    .replace(/-(USDC|PERP)$/, "")
    .replace(/^XYZ:/, "");

  const [catalog, pricesResp] = await Promise.all([
    loadHlAssetCatalog().catch(() => null),
    fetchLivePricesInternal(),
  ]);

  if (!catalog || catalog.size === 0) {
    return {
      isError: true,
      data: {
        prepared: false,
        signed: false,
        code: "UPSTREAM_UNAVAILABLE",
        error: "Unable to load Hyperliquid L1 asset catalog right now. Please retry shortly.",
      },
    };
  }

  const knownMarket = PERP_MARKETS.find(
    (m) =>
      m.priceKey.toUpperCase() === normalizedKey ||
      m.base.toUpperCase() === normalizedKey ||
      m.pair.toUpperCase() === rawSymbol.toUpperCase(),
  );

  const hlCoin = knownMarket
    ? getHlCoinForPriceKey(knownMarket.priceKey, catalog)
    : catalog.has(rawSymbol)
      ? rawSymbol
      : catalog.has(normalizedKey)
        ? normalizedKey
        : `xyz:${normalizedKey}`;

  const assetMeta = catalog.get(hlCoin);
  if (!assetMeta) {
    return {
      isError: true,
      data: {
        prepared: false,
        signed: false,
        code: "UNKNOWN_PERP_MARKET",
        error: `Perpetual market "${rawSymbol}" was not found in the Hyperliquid L1 asset catalog.`,
        supportedExamples: PERP_MARKETS.map((m) => m.pair),
      },
    };
  }

  const liveEntry = pricesResp?.prices?.[knownMarket?.priceKey ?? normalizedKey];
  const referenceMarkPrice = liveEntry?.price ?? null;

  let executionPrice: number;
  if (rawOrderType === "limit") {
    executionPrice = userPriceNum!;
  } else if (userPriceNum !== null) {
    executionPrice = userPriceNum;
  } else if (referenceMarkPrice && referenceMarkPrice > 0) {
    // Market orders use 5% slippage protection cap for Hyperliquid FrontendMarket execution
    executionPrice = isBuy ? referenceMarkPrice * 1.05 : referenceMarkPrice * 0.95;
  } else {
    return {
      isError: true,
      data: {
        prepared: false,
        signed: false,
        code: "PRICE_UNAVAILABLE",
        error:
          "Live mark price is temporarily unavailable for market order slippage bounds. Pass an explicit price or retry shortly.",
      },
    };
  }

  let formattedPrice: string;
  let formattedSize: string;
  try {
    formattedPrice = formatHlPrice(executionPrice, assetMeta.szDecimals, "perp");
    formattedSize = formatHlSize(Number(rawSize), assetMeta.szDecimals);
  } catch (err) {
    throw new InvalidParamsError(
      err instanceof Error
        ? err.message
        : "Order size or price does not meet Hyperliquid tick/lot size precision.",
    );
  }

  if (Number(formattedSize) <= 0 || Number(formattedPrice) <= 0) {
    throw new InvalidParamsError(
      `Order size ("${rawSize}") rounds to 0 at szDecimals=${assetMeta.szDecimals}. Increase order size.`,
    );
  }

  const rawAction = {
    type: "order" as const,
    orders: [
      {
        a: assetMeta.assetId,
        b: isBuy,
        p: formattedPrice,
        s: formattedSize,
        r: reduceOnly,
        t: {
          limit: {
            tif: rawOrderType === "market" ? ("FrontendMarket" as const) : limitTif,
          },
        },
      },
    ],
    grouping: "na" as const,
    ...(HL_BUILDER_ADDRESS
      ? { builder: { b: HL_BUILDER_ADDRESS.toLowerCase(), f: HL_BUILDER_FEE_TENTHS_BPS } }
      : {}),
  };

  const canonicalAction = canonicalize(OrderRequest.entries.action, rawAction);
  const nonce = Date.now();
  const connectionId = createL1ActionHash({ action: canonicalAction, nonce });

  const eip712TypedData = {
    domain: {
      name: "Exchange",
      version: "1",
      chainId: 1337,
      verifyingContract: zeroAddress,
    },
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      Agent: [
        { name: "source", type: "string" },
        { name: "connectionId", type: "bytes32" },
      ],
    },
    primaryType: "Agent",
    message: {
      source: "a", // "a" = Hyperliquid Mainnet
      connectionId,
    },
  };

  const notionalRefPx =
    rawOrderType === "limit" ? Number(formattedPrice) : (referenceMarkPrice ?? Number(formattedPrice));

  return {
    data: {
      prepared: true,
      signed: false,
      principle: MCP_PRINCIPLE,
      note: "Unsigned Hyperliquid L1 EIP-712 typed-data preview. Sign eip712TypedData with your wallet or approved Hyperliquid API agent and POST { action, nonce, signature } to https://api.hyperliquid.xyz/exchange.",
      venue: "Hyperliquid L1",
      exchangeEndpoint: "https://api.hyperliquid.xyz/exchange",
      orderSummary: {
        pair: knownMarket?.pair ?? `${normalizedKey}-USDC`,
        hlCoin: assetMeta.coin,
        assetId: assetMeta.assetId,
        side: isBuy ? "long" : "short",
        orderType: rawOrderType,
        size: formattedSize,
        price: formattedPrice,
        referenceMarkPrice,
        estimatedNotionalUsd: Number((Number(formattedSize) * notionalRefPx).toFixed(2)),
        reduceOnly,
        tif: rawOrderType === "market" ? "FrontendMarket" : limitTif,
        maxLeverage: assetMeta.maxLeverage,
        szDecimals: assetMeta.szDecimals,
      },
      nonce,
      action: canonicalAction,
      eip712TypedData,
      submitBodyTemplate: {
        action: canonicalAction,
        nonce,
        signature: "<USER_EIP712_SIGNATURE_REQUIRED>",
      },
    },
  };
}

async function dispatchSingleRequest(
  raw: unknown,
): Promise<JsonRpcSuccess | JsonRpcError | null> {
  if (!isPlainObject(raw)) {
    return rpcError(null, -32600, "Invalid Request: expected JSON-RPC 2.0 object.");
  }

  const hasId = Object.prototype.hasOwnProperty.call(raw, "id");
  const id: JsonRpcId =
    typeof raw.id === "string" || typeof raw.id === "number" || raw.id === null ? raw.id : null;

  if (raw.jsonrpc !== "2.0" || typeof raw.method !== "string" || !raw.method.trim()) {
    return rpcError(id, -32600, 'Invalid Request: expected jsonrpc="2.0" and string method.');
  }

  const req = raw as unknown as JsonRpcRequest;
  const method = req.method.trim();
  const params = isPlainObject(req.params) ? req.params : {};

  // JSON-RPC notifications (no id) require no response payload
  if (!hasId && method.startsWith("notifications/")) {
    return null;
  }

  // Reject any accidental private keys / seed phrases / signatures anywhere in params
  const secretKeyHit = containsForbiddenSecretKeys(params);
  if (secretKeyHit) {
    return rpcError(
      id,
      -32602,
      `Rejected forbidden parameter "${secretKeyHit}". Inktus MCP is strictly non-custodial ("Prepares, never signs") and never accepts private keys, seed phrases, or signatures.`,
    );
  }

  switch (method) {
    case "initialize": {
      const requestedVersion =
        typeof params.protocolVersion === "string" ? params.protocolVersion.trim() : "";
      const negotiatedVersion = (MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(
        requestedVersion,
      )
        ? requestedVersion
        : MCP_PROTOCOL_VERSION;

      return rpcSuccess(id, {
        protocolVersion: negotiatedVersion,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
        instructions:
          "Inktus MCP Server (Prepares, never signs). Use read-only tools for Ink Mainnet (57073) tokens and Hyperliquid L1 perpetuals, and prepare_* tools to construct unsigned EVM transactions or Hyperliquid EIP-712 payloads for local user signing. Never send private keys, seed phrases, or signatures.",
      });
    }

    case "notifications/initialized":
      return hasId ? rpcSuccess(id, {}) : null;

    case "ping":
      return rpcSuccess(id, {});

    case "resources/list":
      return rpcSuccess(id, { resources: [] });

    case "prompts/list":
      return rpcSuccess(id, { prompts: [] });

    case "tools/list":
      return rpcSuccess(id, {
        tools: MCP_TOOLS.map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      });

    case "tools/call": {
      const toolName = typeof params.name === "string" ? params.name.trim() : "";
      if (!toolName) {
        return rpcError(id, -32602, 'Invalid params: "name" is required for tools/call.');
      }
      const rawArgs = params.arguments;
      if (rawArgs !== undefined && !isPlainObject(rawArgs)) {
        return rpcError(id, -32602, 'Invalid params: "arguments" must be a JSON object.');
      }
      const toolArgs = (rawArgs ?? {}) as Record<string, unknown>;

      try {
        let outcome: ToolCallOutcome;
        switch (toolName) {
          case "list_ink_tokens":
            outcome = await toolListInkTokens(toolArgs);
            break;
          case "lookup_token":
            outcome = await toolLookupToken(toolArgs);
            break;
          case "get_perp_markets":
            outcome = await toolGetPerpMarkets(toolArgs);
            break;
          case "prepare_swap":
            outcome = await toolPrepareSwap(toolArgs);
            break;
          case "prepare_perp_order":
            outcome = await toolPreparePerpOrder(toolArgs);
            break;
          default:
            return rpcError(id, -32602, `Unknown tool: "${toolName}".`, {
              availableTools: MCP_TOOLS.map((t) => t.name),
            });
        }
        return rpcSuccess(id, toMcpToolResult(outcome));
      } catch (err) {
        if (err instanceof InvalidParamsError) {
          return rpcError(id, -32602, err.message);
        }
        return rpcSuccess(
          id,
          toMcpToolResult({
            isError: true,
            data: {
              error: "Tool execution failed due to an upstream error. Please retry shortly.",
              code: "INTERNAL_TOOL_ERROR",
            },
          }),
        );
      }
    }

    default:
      return rpcError(id, -32601, `Method not found: "${method}".`);
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  return jsonResponse({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
    protocolVersion: MCP_PROTOCOL_VERSION,
    principle: MCP_PRINCIPLE,
    custody: "non-custodial",
    status: "ok",
    transport: "stateless-http-jsonrpc-2.0",
    endpoint: MCP_ENDPOINT_URL,
    network: {
      name: "Ink Mainnet",
      chainId: INK_CHAIN_ID,
      perpsVenue: "Hyperliquid L1",
    },
    tools: MCP_TOOLS.map(({ name, category, description, inputSchema }) => ({
      name,
      category,
      description,
      inputSchema,
    })),
  });
}

export async function POST(req: NextRequest) {
  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return jsonResponse(rpcError(null, -32700, "Failed to read request body."), 400);
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
    return jsonResponse(
      rpcError(null, -32600, "Request payload exceeds 64 KB limit."),
      413,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return jsonResponse(rpcError(null, -32700, "Parse error: invalid JSON."), 400);
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return jsonResponse(rpcError(null, -32600, "Invalid Request: empty JSON-RPC batch."), 400);
    }
    if (parsed.length > 10) {
      return jsonResponse(
        rpcError(null, -32600, "Invalid Request: batch size exceeds maximum of 10 calls."),
        400,
      );
    }
    const responses = (await Promise.all(parsed.map((item) => dispatchSingleRequest(item)))).filter(
      (r): r is JsonRpcSuccess | JsonRpcError => r !== null,
    );
    if (responses.length === 0) {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }
    return jsonResponse(responses, 200);
  }

  const single = await dispatchSingleRequest(parsed);
  if (single === null) {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }
  return jsonResponse(single, 200);
}
