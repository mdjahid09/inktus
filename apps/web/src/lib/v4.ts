import { encodeAbiParameters, formatUnits, keccak256, type Address, type Hex, zeroAddress } from "viem";

export const TOTAL_SUPPLY_TOKENS = 1_000_000_000;
export const TOTAL_SUPPLY_WEI = 1_000_000_000n * 10n ** 18n;
export const DEFAULT_TICK_SPACING = 60;
export const MAX_V4_TICK = 887_272;
export const MAX_TAX_BPS = 500;
export const PLATFORM_SHARE_BPS = 2_000;
export const DEFAULT_PROTOCOL_BASE_FEE_BPS = 30;
export const MAX_PROTOCOL_BASE_FEE_BPS = 100;
export const BPS_DENOMINATOR = 10_000n;
export const Q192 = 1n << 192n;

export interface V4PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

/** Strict Uniswap v4 currency sorting (`currency0 < currency1` as uint160). */
export function sortCurrencies(a: Address, b: Address): { currency0: Address; currency1: Address; aIsCurrency0: boolean } {
  const aIsCurrency0 = BigInt(a) < BigInt(b);
  return aIsCurrency0
    ? { currency0: a, currency1: b, aIsCurrency0: true }
    : { currency0: b, currency1: a, aIsCurrency0: false };
}

/** Construct a properly sorted Uniswap v4 PoolKey for `(token, quoteCurrency)`. */
export function buildPoolKey(
  token: Address,
  quoteCurrency: Address,
  fee: number,
  tickSpacing: number,
  hooks: Address,
): { poolKey: V4PoolKey; tokenIsCurrency0: boolean } {
  const { currency0, currency1, aIsCurrency0 } = sortCurrencies(token, quoteCurrency);
  return {
    poolKey: { currency0, currency1, fee, tickSpacing, hooks },
    tokenIsCurrency0: aIsCurrency0,
  };
}

/** Compute Uniswap v4 `PoolId = keccak256(abi.encode(poolKey))`. */
export function computePoolId(key: V4PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { name: "currency0", type: "address" },
        { name: "currency1", type: "address" },
        { name: "fee", type: "uint24" },
        { name: "tickSpacing", type: "int24" },
        { name: "hooks", type: "address" },
      ],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

/**
 * Convert Uniswap v4 `sqrtPriceX96` to spot price normalized to 18-decimal quote WAD
 * (`humanQuotePerToken * 1e18`), strictly handling BOTH `token == currency0` and `token == currency1`
 * orderings and BOTH 6-decimal (USDC/USDT0/USDG) and 18-decimal (ETH/xStocks) quote tokens
 * without low-decimal integer truncation.
 */
export function sqrtPriceX96ToQuotePerTokenWei(
  sqrtPriceX96: bigint,
  tokenIsCurrency0: boolean,
  quoteDecimals = 18,
): bigint {
  if (sqrtPriceX96 === 0n) return 0n;
  const sq = sqrtPriceX96 * sqrtPriceX96;
  if (sq === 0n) return 0n;
  const scaleExp = Math.max(0, 36 - quoteDecimals);
  const scale = 10n ** BigInt(scaleExp);
  if (tokenIsCurrency0) {
    // Pool raw ratio = currency1 / currency0 = quoteRaw / tokenRaw
    return (sq * scale) >> 192n;
  }
  // Pool raw ratio = currency1 / currency0 = tokenRaw / quoteRaw => invert
  return (Q192 * scale) / sq;
}

/** Check if a quote symbol is a USD-pegged stablecoin (USDC, USDT0, USDG). */
export function isStableQuoteSymbol(symbol: string): boolean {
  const s = symbol.toUpperCase();
  return s === "USDC" || s === "USDT0" || s === "USD₮0" || s === "USDG";
}

/** Compute fully diluted market cap in 18-decimal quote WAD (`priceWad * 1B`). */
export function computeMarketCapQuoteWei(priceWei: bigint): bigint {
  return (priceWei * TOTAL_SUPPLY_WEI) / 10n ** 18n;
}

/**
 * Compute combined hook swap fee (ceil-rounded, matching `InktusTaxHook.sol`):
 * - `protocolBaseFeeBps`: mandatory base protocol fee (100% to `platformFeeRecipient`)
 * - `taxBps`: optional creator tax (80% creator / 20% `platformFeeRecipient`)
 */
export function previewHookTax(quoteAmountWei: bigint, taxBps: number, protocolBaseFeeBps = 0) {
  const totalBps = taxBps + protocolBaseFeeBps;
  if (quoteAmountWei === 0n || totalBps <= 0) {
    return { totalTax: 0n, creatorShare: 0n, platformShare: 0n, totalBps: 0 };
  }
  const totalBpsBig = BigInt(totalBps);
  let totalTax = (quoteAmountWei * totalBpsBig + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR;
  if (totalTax >= quoteAmountWei) totalTax = quoteAmountWei > 1n ? quoteAmountWei - 1n : 0n;

  if (taxBps === 0) {
    return { totalTax, creatorShare: 0n, platformShare: totalTax, totalBps };
  }

  const platformNum = BigInt(protocolBaseFeeBps) * BPS_DENOMINATOR + BigInt(taxBps) * BigInt(PLATFORM_SHARE_BPS);
  const platformShare = (totalTax * platformNum) / (totalBpsBig * BPS_DENOMINATOR);
  const creatorShare = totalTax - platformShare;
  return { totalTax, creatorShare, platformShare, totalBps };
}

/**
 * Compute canonical `initialTick` (exact multiple of `tickSpacing = 60`) for a target Starting FDV
 * expressed in human quote units (e.g., `1.5 ETH` or `10 wNVDAx`).
 */
export function quoteFdvToInitialTick(
  fdvQuote: number,
  quoteDecimals = 18,
  tickSpacing = DEFAULT_TICK_SPACING,
): number {
  const safeFdv = Number.isFinite(fdvQuote) && fdvQuote > 0 ? fdvQuote : 1;
  const priceHuman = safeFdv / TOTAL_SUPPLY_TOKENS;
  const rawRatio = priceHuman * Math.pow(10, quoteDecimals - 18);
  const rawTick = Math.log(rawRatio) / Math.log(1.0001);
  const maxUsable = Math.floor(MAX_V4_TICK / tickSpacing) * tickSpacing;
  const rounded = Math.round(rawTick / tickSpacing) * tickSpacing;
  // Strictly inside (-maxUsable, +maxUsable) as required by InktusFactory._validateLaunchParams
  return Math.max(-maxUsable + tickSpacing, Math.min(maxUsable - tickSpacing, rounded));
}

/**
 * Compute canonical `initialTick` (multiple of `tickSpacing = 60`) and exact resulting quote FDV
 * from a target USD Starting FDV and the active quote asset's USD price.
 */
export function usdFdvToInitialTick(
  fdvUsd: number,
  quoteUsdPrice: number,
  quoteDecimals = 18,
  tickSpacing = DEFAULT_TICK_SPACING,
): { initialTick: number; exactFdvQuote: number; exactFdvUsd: number } {
  const safeQuoteUsd = Number.isFinite(quoteUsdPrice) && quoteUsdPrice > 0 ? quoteUsdPrice : 1;
  const targetFdvQuote = fdvUsd / safeQuoteUsd;
  const initialTick = quoteFdvToInitialTick(targetFdvQuote, quoteDecimals, tickSpacing);
  const exactPriceHuman = Math.pow(1.0001, initialTick) * Math.pow(10, 18 - quoteDecimals);
  const exactFdvQuote = TOTAL_SUPPLY_TOKENS * exactPriceHuman;
  return {
    initialTick,
    exactFdvQuote,
    exactFdvUsd: exactFdvQuote * safeQuoteUsd,
  };
}

/**
 * Exact closed-form estimate of tokens received & % of 1B supply from an atomic creator dev-buy
 * on `InktusFactory`'s full single-sided Uniswap v4 liquidity curve starting at `initialTick`.
 */
export function estimateInitialDevBuy({
  quoteAmountWei,
  quoteDecimals = 18,
  initialTick,
  taxBps,
  protocolBaseFeeBps = 0,
}: {
  quoteAmountWei: bigint;
  quoteDecimals?: number;
  initialTick: number;
  taxBps: number;
  protocolBaseFeeBps?: number;
}): { tokensOut: number; supplyPct: number; fdvQuote: number; taxWei: bigint } {
  const initialPriceHuman = Math.pow(1.0001, initialTick) * Math.pow(10, 18 - quoteDecimals);
  const fdvQuote = TOTAL_SUPPLY_TOKENS * initialPriceHuman;
  if (quoteAmountWei <= 0n || !Number.isFinite(fdvQuote) || fdvQuote <= 0) {
    return { tokensOut: 0, supplyPct: 0, fdvQuote, taxWei: 0n };
  }
  const { totalTax } = previewHookTax(quoteAmountWei, taxBps, protocolBaseFeeBps);
  const netWei = quoteAmountWei > totalTax ? quoteAmountWei - totalTax : 0n;
  const netQuote = Number(formatUnits(netWei, quoteDecimals));
  if (!Number.isFinite(netQuote) || netQuote <= 0) {
    return { tokensOut: 0, supplyPct: 0, fdvQuote, taxWei: totalTax };
  }
  const frac = netQuote / (fdvQuote + netQuote);
  return {
    tokensOut: TOTAL_SUPPLY_TOKENS * frac,
    supplyPct: frac * 100,
    fdvQuote,
    taxWei: totalTax,
  };
}

/** Check if a currency address is native ETH (`address(0)`). */
export function isNativeCurrency(currency: string): boolean {
  return currency.toLowerCase() === zeroAddress;
}

/** USD Starting FDV presets for pairs with a USD price (ETH, stablecoins). */
export const USD_FDV_PRESETS: { label: string; fdvUsd: number }[] = [
  { label: "$2K", fdvUsd: 2_000 },
  { label: "$3K", fdvUsd: 3_000 },
  { label: "$5K", fdvUsd: 5_000 },
  { label: "$7K", fdvUsd: 7_000 },
  { label: "$10K", fdvUsd: 10_000 },
];

/** Fallback quote-denominated FDV presets when no live USD price feed exists (e.g., testnet mock wNVDAx). */
export const QUOTE_FDV_PRESETS: { label: string; fdvQuote: number }[] = [
  { label: "1", fdvQuote: 1 },
  { label: "5", fdvQuote: 5 },
  { label: "10", fdvQuote: 10 },
  { label: "25", fdvQuote: 25 },
  { label: "50", fdvQuote: 50 },
];
