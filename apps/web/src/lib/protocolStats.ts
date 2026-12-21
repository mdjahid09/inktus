import type { Address, Hash, Hex } from "viem";

export type StatsTimeframe = "1D" | "7D" | "30D" | "ALL";

export interface ProtocolQuoteSummary {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  isNative: boolean;
  logo: string;
  logoPadded?: boolean;
  priceUsd: number | null;
  poolCount: number;
  tradedPoolCount: number;
  swapCount: number;
  buyCount: number;
  sellCount: number;
  volumeQuote: number;
  volumeUsd: number | null;
  lpFeesQuote: number;
  lpFeesUsd: number | null;
  platformQuote: number;
  platformUsd: number | null;
  creatorQuote: number;
  creatorUsd: number | null;
}

export interface ProtocolPoolRecord {
  token: Address;
  poolId: Hex;
  name: string;
  symbol: string;
  creator: Address;
  quoteCurrency: Address;
  quoteSymbol: string;
  quoteDecimals: number;
  taxBps: number;
  lpFee: number;
  launchedAt: number;
  swapCount: number;
  buyCount: number;
  sellCount: number;
  volumeQuote: number;
  volumeUsd: number | null;
  lpFeesQuote: number;
  lpFeesUsd: number | null;
  platformQuote: number;
  platformUsd: number | null;
  creatorQuote: number;
  creatorUsd: number | null;
}

export interface ProtocolSwapRecord {
  id: string;
  txHash: Hash;
  block: number;
  ts: number;
  poolId: Hex;
  token: Address;
  quoteCurrency: Address;
  quoteSymbol: string;
  isBuy: boolean;
  /** Gross quote amount swapped (human decimal units). */
  volumeQuote: number;
  /** USD value at current live quote spot price (null if quote has no live USD price). */
  volumeUsd: number | null;
  /** Uniswap v4 pool LP fee in quote human units (0 on 0% LP tier pools). */
  lpFeeQuote: number;
  lpFeeUsd: number | null;
  /** Total InktusTaxHook fee in quote human units (`platformQuote + creatorQuote`). */
  hookFeeQuote: number;
  /** Platform fee share (0.30% mandatory base + 20% of optional creator tax). */
  platformQuote: number;
  platformUsd: number | null;
  /** Creator fee share (80% of optional creator tax). */
  creatorQuote: number;
  creatorUsd: number | null;
}

export interface ProtocolSummaryTotals {
  tokensLaunched: number;
  uniqueCreators: number;
  totalSwaps: number;
  tradedPools: number;
  buyCount: number;
  sellCount: number;
  buyVolumeUsd: number | null;
  sellVolumeUsd: number | null;
  volumeUsd: number | null;
  lpFeesUsd: number | null;
  hookFeesUsd: number | null;
  platformEarningsUsd: number | null;
  creatorEarningsUsd: number | null;
}

export interface ProtocolStatsResponse {
  meta: {
    chainId: 57073;
    networkName: string;
    latestBlock: number;
    deployBlock: number;
    updatedAt: number;
    dataSource: "rpc" | "blockscout" | "hybrid";
    partial: boolean;
    protocolBaseFeeBps: number;
    defaultLpFee: number;
    factory: Address;
    taxHook: Address;
    swapRouter: Address;
  };
  pricesUsd: Record<string, number | null>;
  allTime: ProtocolSummaryTotals;
  last24h: {
    swaps: number;
    buyCount: number;
    sellCount: number;
    volumeUsd: number | null;
    lpFeesUsd: number | null;
    hookFeesUsd: number | null;
    platformEarningsUsd: number | null;
    creatorEarningsUsd: number | null;
    activePools: number;
  };
  quotes: ProtocolQuoteSummary[];
  pools: ProtocolPoolRecord[];
  swaps: ProtocolSwapRecord[];
}

export interface VolumeBucket {
  startTs: number;
  endTs: number;
  label: string;
  bucketValue: number;
  cumulativeValue: number;
  buyValue: number;
  sellValue: number;
  swaps: number;
}

/** Format a USD metric nicely (returns "N/A" when price feed is unavailable). */
export function formatStatsUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "N/A";
  const abs = Math.abs(value);
  if (abs === 0) return "$0.00";
  if (abs < 0.01) return "<$0.01";
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `$${(value / 1_000).toFixed(2)}K`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Format a quote-denominated metric nicely (e.g. "0.425 ETH", "128.40 USDC"). */
export function formatQuoteMetric(value: number, symbol: string): string {
  if (!Number.isFinite(value) || value === 0) return `0 ${symbol}`;
  const abs = Math.abs(value);
  if (abs < 0.0001) return `<0.0001 ${symbol}`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M ${symbol}`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(2)}K ${symbol}`;
  if (abs >= 100) return `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${symbol}`;
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${symbol}`;
}

export function getTimeframeCutoff(tf: StatsTimeframe, nowSec: number): number {
  if (tf === "1D") return nowSec - 86_400;
  if (tf === "7D") return nowSec - 7 * 86_400;
  if (tf === "30D") return nowSec - 30 * 86_400;
  return 0;
}

/**
 * Bucket swaps into evenly spaced time bars + running cumulative series for the selected timeframe.
 * When `mode === "quote"`, uses `volumeQuote`; otherwise uses `volumeUsd ?? 0`.
 */
export function buildVolumeBuckets(
  swaps: readonly ProtocolSwapRecord[],
  timeframe: StatsTimeframe,
  nowSec: number,
  mode: "usd" | "quote",
  earliestPoolTs?: number,
): VolumeBucket[] {
  let startSec: number;
  let bucketSec: number;
  let count: number;

  if (timeframe === "1D") {
    bucketSec = 3_600; // 1h buckets
    count = 24;
    const alignedEnd = Math.ceil(nowSec / bucketSec) * bucketSec;
    startSec = alignedEnd - count * bucketSec;
  } else if (timeframe === "7D") {
    bucketSec = 6 * 3_600; // 6h buckets
    count = 28;
    const alignedEnd = Math.ceil(nowSec / bucketSec) * bucketSec;
    startSec = alignedEnd - count * bucketSec;
  } else if (timeframe === "30D") {
    bucketSec = 86_400; // 1d buckets
    count = 30;
    const alignedEnd = Math.ceil(nowSec / bucketSec) * bucketSec;
    startSec = alignedEnd - count * bucketSec;
  } else {
    // ALL: auto-span from first activity (or earliest launch) to now in 16–30 clean buckets
    const firstSwapTs = swaps.length > 0 ? swaps[0].ts : undefined;
    const origin = Math.min(
      firstSwapTs ?? nowSec - 86_400,
      earliestPoolTs && earliestPoolTs > 0 ? earliestPoolTs : nowSec - 86_400,
    );
    const span = Math.max(3_600, nowSec - origin);
    if (span <= 86_400 * 1.5) {
      bucketSec = 3_600;
    } else if (span <= 86_400 * 7) {
      bucketSec = 6 * 3_600;
    } else if (span <= 86_400 * 45) {
      bucketSec = 86_400;
    } else {
      bucketSec = Math.ceil(span / 30 / 86_400) * 86_400;
    }
    const alignedStart = Math.floor(origin / bucketSec) * bucketSec;
    const alignedEnd = Math.ceil(nowSec / bucketSec) * bucketSec;
    count = Math.max(8, Math.min(36, Math.ceil((alignedEnd - alignedStart) / bucketSec)));
    startSec = alignedEnd - count * bucketSec;
  }

  const buckets: VolumeBucket[] = [];
  for (let i = 0; i < count; i++) {
    const bStart = startSec + i * bucketSec;
    const bEnd = bStart + bucketSec;
    const d = new Date(bStart * 1000);
    const label =
      bucketSec < 86_400
        ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", hour12: false })
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    buckets.push({
      startTs: bStart,
      endTs: bEnd,
      label,
      bucketValue: 0,
      cumulativeValue: 0,
      buyValue: 0,
      sellValue: 0,
      swaps: 0,
    });
  }

  for (const s of swaps) {
    if (s.ts < startSec) continue;
    const idx = Math.min(count - 1, Math.floor((s.ts - startSec) / bucketSec));
    if (idx < 0) continue;
    const val = mode === "quote" ? s.volumeQuote : s.volumeUsd ?? 0;
    buckets[idx].bucketValue += val;
    if (s.isBuy) buckets[idx].buyValue += val;
    else buckets[idx].sellValue += val;
    buckets[idx].swaps += 1;
  }

  let running = 0;
  for (const b of buckets) {
    running += b.bucketValue;
    b.cumulativeValue = running;
  }

  return buckets;
}
