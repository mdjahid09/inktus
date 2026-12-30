import { formatUnits, getAddress, isAddress, parseAbi, parseUnits, zeroAddress, type Address, type Hex } from "viem";
import { inkMainnetV4Deployment } from "@/contracts/v4/inkMainnetDeployment";
import { inkMainnet } from "@/lib/chains";
import { isOfficialToken, OFFICIAL_INKTUS_TOKEN_ADDRESS } from "@/lib/officialTokens";

export const LIMIT_ORDER_CHAIN_ID = inkMainnet.id; // 57073
export const INK_WETH_ADDRESS: Address = inkMainnetV4Deployment.external.weth9;
export const DEFAULT_LIMIT_FEE_BPS = 30; // 0.30%
export const MAX_LIMIT_FEE_BPS = 500; // 5.00%
export const MIN_RECOMMENDED_LIMIT_ORDER_USD = 10;

export const LIMIT_ORDER_EXPIRY_PRESETS = [
  { id: "24h", label: "24h", seconds: 24 * 60 * 60 },
  { id: "7d", label: "7d", seconds: 7 * 24 * 60 * 60 },
  { id: "30d", label: "30d", seconds: 30 * 24 * 60 * 60 },
] as const;

export type LimitExpiryPresetId = (typeof LIMIT_ORDER_EXPIRY_PRESETS)[number]["id"];

export const LIMIT_ORDER_RELATIVE_PRESETS = [
  { pct: -10, label: "-10%" },
  { pct: -5, label: "-5%" },
  { pct: 0, label: "Market" },
  { pct: 5, label: "+5%" },
  { pct: 10, label: "+10%" },
] as const;

export const OFFICIAL_INKTUS_CA = OFFICIAL_INKTUS_TOKEN_ADDRESS;

/**
 * Resolve the Ink L2 limit-order settlement executor from `NEXT_PUBLIC_LIMIT_EXECUTOR_ADDRESS`.
 * Returns `zeroAddress` when not yet deployed/configured so the UI can run in MVP preview mode
 * without ever prompting an unsafe ERC-20 approval to an unverified address.
 */
export function getLimitExecutorAddress(): Address {
  const raw = process.env.NEXT_PUBLIC_LIMIT_EXECUTOR_ADDRESS?.trim();
  if (raw && isAddress(raw) && raw.toLowerCase() !== zeroAddress) {
    return getAddress(raw);
  }
  return zeroAddress;
}

export function isLimitExecutorConfigured(): boolean {
  return getLimitExecutorAddress() !== zeroAddress;
}

export function getLimitOrderDomain(verifyingContract: Address = getLimitExecutorAddress()) {
  return {
    name: "Inktus Limit Orders",
    version: "1",
    chainId: LIMIT_ORDER_CHAIN_ID,
    verifyingContract,
  } as const;
}

export const LIMIT_ORDER_TYPES = {
  LimitOrder: [
    { name: "maker", type: "address" },
    { name: "tokenIn", type: "address" },
    { name: "tokenOut", type: "address" },
    { name: "amountIn", type: "uint256" },
    { name: "minAmountOut", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "expiry", type: "uint256" },
    { name: "feeBps", type: "uint16" },
  ],
} as const;

export const CANCEL_LIMIT_ORDER_TYPES = {
  CancelLimitOrder: [
    { name: "orderId", type: "string" },
    { name: "maker", type: "address" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

/** Typed ABI interface for the future Ink L2 Limit Order settlement/executor contract. */
export const LIMIT_EXECUTOR_ABI = parseAbi([
  "struct LimitOrder { address maker; address tokenIn; address tokenOut; uint256 amountIn; uint256 minAmountOut; uint256 nonce; uint256 expiry; uint16 feeBps; }",
  "function fillOrder(LimitOrder order, bytes signature) external returns (uint256 amountOut)",
  "function cancelNonce(uint256 nonce) external",
  "function isNonceUsed(address maker, uint256 nonce) external view returns (bool)",
]);

export interface LimitOrderMessage {
  maker: Address;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  minAmountOut: bigint;
  nonce: bigint;
  expiry: bigint;
  feeBps: number;
}

export interface SerializedLimitOrder {
  maker: Address;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: string;
  minAmountOut: string;
  nonce: string;
  expiry: string;
  feeBps: number;
}

export interface SerializedV4PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export type LimitOrderStatus = "OPEN" | "FILLED" | "EXPIRED" | "CANCELLED";
export type LimitPriceDirection = "outPerIn" | "inPerOut";

export interface LimitOrderMetadata {
  tokenInSymbol: string;
  tokenOutSymbol: string;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  /** Human-readable target price entered by the maker. */
  targetPrice: string;
  /** How `targetPrice` is quoted: `outPerIn` (tokenOut per 1 tokenIn) or `inPerOut` (tokenIn per 1 tokenOut). */
  priceDirection: LimitPriceDirection;
  /** Optional trading side label for Spot/Token pages. */
  side?: "buy" | "sell";
  /** Optional pair label (e.g., "INKTUS / WETH"). */
  pairLabel?: string;
  /** Optional Uniswap v4 poolKey so the keeper can quote directly via V4Quoter. */
  poolKey?: SerializedV4PoolKey;
}

export interface StoredLimitOrder {
  id: string;
  order: SerializedLimitOrder;
  signature: Hex;
  verifyingContract: Address;
  status: LimitOrderStatus;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
  filledAt?: string;
  fillTxHash?: Hex;
  meta: LimitOrderMetadata;
}

export function serializeLimitOrder(msg: LimitOrderMessage): SerializedLimitOrder {
  return {
    maker: getAddress(msg.maker),
    tokenIn: getAddress(msg.tokenIn),
    tokenOut: getAddress(msg.tokenOut),
    amountIn: msg.amountIn.toString(),
    minAmountOut: msg.minAmountOut.toString(),
    nonce: msg.nonce.toString(),
    expiry: msg.expiry.toString(),
    feeBps: msg.feeBps,
  };
}

export function deserializeLimitOrder(raw: SerializedLimitOrder): LimitOrderMessage {
  return {
    maker: getAddress(raw.maker),
    tokenIn: getAddress(raw.tokenIn),
    tokenOut: getAddress(raw.tokenOut),
    amountIn: BigInt(raw.amountIn),
    minAmountOut: BigInt(raw.minAmountOut),
    nonce: BigInt(raw.nonce),
    expiry: BigInt(raw.expiry),
    feeBps: Number(raw.feeBps),
  };
}

/** Generate a collision-resistant uint256 nonce for EIP-712 limit orders. */
export function generateLimitOrderNonce(): bigint {
  const nowMs = BigInt(Date.now());
  let rand = 0n;
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(2);
    crypto.getRandomValues(buf);
    rand = (BigInt(buf[0]) << 32n) | BigInt(buf[1]);
  } else {
    rand = BigInt(Math.floor(Math.random() * 1_000_000_000));
  }
  return nowMs * 1_000_000_000_000n + (rand % 1_000_000_000_000n);
}

const PRICE_SCALE_DECIMALS = 18;
const PRICE_SCALE = 10n ** BigInt(PRICE_SCALE_DECIMALS);

/** Normalize a decimal numeric string for safe `parseUnits(..., 18)` conversion. */
function normalizeDecimalInput(raw: string): string | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned || cleaned === ".") return null;
  if (!/^\d*\.?\d*$/.test(cleaned)) return null;
  const parts = cleaned.split(".");
  if (parts.length > 2) return null;
  const whole = parts[0] || "0";
  const frac = (parts[1] || "").slice(0, PRICE_SCALE_DECIMALS);
  const combined = frac ? `${whole}.${frac}` : whole;
  const num = Number(combined);
  if (!Number.isFinite(num) || num <= 0) return null;
  return combined;
}

/**
 * Convert a user-entered `targetPrice` and exact `amountIn` into `minAmountOut`
 * using exact `viem` BigInt fixed-point math (`parseUnits`) without float precision loss.
 *
 * - `outPerIn`: `targetPrice` is tokenOut per 1 tokenIn -> `minAmountOut = amountIn * targetPrice * 10^decOut / 10^decIn`
 * - `inPerOut`: `targetPrice` is tokenIn per 1 tokenOut (e.g. Buy base priced in quote) -> `minAmountOut = amountIn * 10^decOut / (targetPrice * 10^decIn)`
 */
export function computeMinAmountOutFromTargetPrice(params: {
  amountIn: bigint;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  targetPrice: string;
  priceDirection: LimitPriceDirection;
}): bigint | undefined {
  const { amountIn, tokenInDecimals, tokenOutDecimals, targetPrice, priceDirection } = params;
  if (amountIn <= 0n) return undefined;
  const norm = normalizeDecimalInput(targetPrice);
  if (!norm) return undefined;

  let priceScaled: bigint;
  try {
    priceScaled = parseUnits(norm, PRICE_SCALE_DECIMALS);
  } catch {
    return undefined;
  }
  if (priceScaled <= 0n) return undefined;

  const inScale = 10n ** BigInt(Math.max(0, tokenInDecimals));
  const outScale = 10n ** BigInt(Math.max(0, tokenOutDecimals));

  if (priceDirection === "outPerIn") {
    const out = (amountIn * priceScaled * outScale) / (PRICE_SCALE * inScale);
    return out > 0n ? out : undefined;
  }

  const denom = priceScaled * inScale;
  if (denom <= 0n) return undefined;
  const out = (amountIn * PRICE_SCALE * outScale) / denom;
  return out > 0n ? out : undefined;
}

/**
 * Compute implied numeric price from an exact `(amountIn, amountOut)` quote using `formatUnits`.
 */
export function computeImpliedPrice(params: {
  amountIn: bigint;
  amountOut: bigint;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  priceDirection: LimitPriceDirection;
}): number | null {
  const { amountIn, amountOut, tokenInDecimals, tokenOutDecimals, priceDirection } = params;
  if (amountIn <= 0n || amountOut <= 0n) return null;
  const humanIn = Number(formatUnits(amountIn, tokenInDecimals));
  const humanOut = Number(formatUnits(amountOut, tokenOutDecimals));
  if (!Number.isFinite(humanIn) || !Number.isFinite(humanOut) || humanIn <= 0 || humanOut <= 0) {
    return null;
  }
  const price = priceDirection === "outPerIn" ? humanOut / humanIn : humanIn / humanOut;
  return Number.isFinite(price) && price > 0 ? price : null;
}

/** Format a numeric price into a clean editable input string without scientific notation. */
export function formatEditablePrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "";
  let decimals = 6;
  if (price >= 1_000) decimals = 2;
  else if (price >= 10) decimals = 4;
  else if (price >= 0.1) decimals = 6;
  else if (price >= 0.0001) decimals = 8;
  else decimals = 12;
  return price.toFixed(decimals).replace(/\.?0+$/, "");
}

/** Apply a relative percentage delta (`-10`, `-5`, `0`, `+5`, `+10`) to a reference market price. */
export function applyRelativePricePct(referencePrice: number, deltaPct: number): string {
  if (!Number.isFinite(referencePrice) || referencePrice <= 0) return "";
  const adjusted = referencePrice * (1 + deltaPct / 100);
  return formatEditablePrice(adjusted);
}

/** Compute signed % gap from current price to target price: `((target - current) / current) * 100`. */
export function computeTargetGapPct(targetPrice: number | null, currentPrice: number | null): number | null {
  if (
    targetPrice === null ||
    currentPrice === null ||
    !Number.isFinite(targetPrice) ||
    !Number.isFinite(currentPrice) ||
    targetPrice <= 0 ||
    currentPrice <= 0
  ) {
    return null;
  }
  return ((targetPrice - currentPrice) / currentPrice) * 100;
}

/** Format remaining time until expiry timestamp (unix seconds). */
export function formatExpiryCountdown(expirySec: string | number | bigint, nowSec = Math.floor(Date.now() / 1000)): string {
  const exp = Number(expirySec);
  if (!Number.isFinite(exp)) return "—";
  const diff = exp - nowSec;
  if (diff <= 0) return "Expired";
  const days = Math.floor(diff / 86_400);
  const hours = Math.floor((diff % 86_400) / 3_600);
  const mins = Math.floor((diff % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

/** Check CA trust status for a pair of tokens on Ink Mainnet (57073). */
export function evaluateLimitPairTrust(tokenIn?: Address | null, tokenOut?: Address | null): {
  hasOfficialInktus: boolean;
  isOfficialIn: boolean;
  isOfficialOut: boolean;
  hasUnverifiedToken: boolean;
} {
  const knownSafeQuotes = new Set<string>([
    zeroAddress,
    INK_WETH_ADDRESS.toLowerCase(),
    ...Object.values(inkMainnetV4Deployment.quoteTokens).map((a) => a.toLowerCase()),
  ]);

  const isOfficialIn = isOfficialToken(tokenIn);
  const isOfficialOut = isOfficialToken(tokenOut);
  const inTrusted = !tokenIn || isOfficialIn || knownSafeQuotes.has(tokenIn.toLowerCase());
  const outTrusted = !tokenOut || isOfficialOut || knownSafeQuotes.has(tokenOut.toLowerCase());

  return {
    hasOfficialInktus: isOfficialIn || isOfficialOut,
    isOfficialIn,
    isOfficialOut,
    hasUnverifiedToken: !inTrusted || !outTrusted,
  };
}
