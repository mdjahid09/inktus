export type MarketTimeframe = "5m" | "15m" | "1H" | "4H" | "1D";

export interface ShowcaseCandle {
  index: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OrderbookLevel {
  price: number;
  size: number;
  total: number;
  depthPct: number;
}

export interface ShowcaseTrade {
  id: string;
  price: number;
  size: number;
  side: "buy" | "sell";
  time: string;
}

export interface SpotMarketMeta {
  id: string;
  pair: string;
  base: string;
  quote: string;
  /** Canonical symbol key in `/api/prices` (e.g. "ETH", "BTC", "HYPE", "NVDA", "SPY", "TSLA"). */
  priceKey: string;
  name: string;
  category: "Crypto" | "xStocks";
  logo: string;
  logoPadded?: boolean;
  tickSize: number;
  sizeDecimals: number;
  priceDecimals: number;
  mockBaseBalance: number;
  seed: number;
}

export interface SpotMarket extends SpotMarketMeta {
  price: number | null;
  change24h: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24hUsd: number | null;
  priceSource?: "hyperliquid" | "pyth";
}

export interface PerpMarketMeta {
  id: string;
  pair: string;
  base: string;
  /** Canonical symbol key in `/api/prices`. */
  priceKey: string;
  name: string;
  category: "Crypto" | "xStocks";
  logo?: string;
  logoPadded?: boolean;
  maxLeverage: number;
  tickSize: number;
  priceDecimals: number;
  sizeDecimals: number;
  seed: number;
}

export interface PerpMarket extends PerpMarketMeta {
  markPrice: number | null;
  indexPrice: number | null;
  change24h: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24hUsd: number | null;
  openInterestUsd: number | null;
  fundingRate8h: number | null; // percent, e.g. 0.0100 => +0.0100%
  priceSource?: "hyperliquid" | "pyth";
}

/**
 * Static metadata catalog for Ink Spot markets (zero hardcoded prices).
 * All prices, 24h changes, and volumes hydrate live from `/api/prices`.
 */
export const SPOT_MARKETS: SpotMarketMeta[] = [
  {
    id: "eth-usdc",
    pair: "ETH / USDC",
    base: "ETH",
    quote: "USDC",
    priceKey: "ETH",
    name: "Ether",
    category: "Crypto",
    logo: "/pairs/eth.png",
    logoPadded: true,
    tickSize: 0.1,
    priceDecimals: 2,
    sizeDecimals: 4,
    mockBaseBalance: 3.45,
    seed: 101,
  },
  {
    id: "kbtc-usdc",
    pair: "kBTC / USDC",
    base: "kBTC",
    quote: "USDC",
    priceKey: "BTC",
    name: "Kraken Wrapped Bitcoin",
    category: "Crypto",
    logo: "",
    tickSize: 1,
    priceDecimals: 1,
    sizeDecimals: 4,
    mockBaseBalance: 0.25,
    seed: 151,
  },
  {
    id: "khype-usdc",
    pair: "kHYPE / USDC",
    base: "kHYPE",
    quote: "USDC",
    priceKey: "HYPE",
    name: "Kraken Wrapped HYPE",
    category: "Crypto",
    logo: "",
    tickSize: 0.01,
    priceDecimals: 2,
    sizeDecimals: 2,
    mockBaseBalance: 40,
    seed: 161,
  },
  {
    id: "wnvdax-usdc",
    pair: "wNVDAx / USDC",
    base: "wNVDAx",
    quote: "USDC",
    priceKey: "NVDA",
    name: "Wrapped NVIDIA",
    category: "xStocks",
    logo: "/pairs/wnvdax.png",
    tickSize: 0.01,
    priceDecimals: 2,
    sizeDecimals: 2,
    mockBaseBalance: 24.5,
    seed: 202,
  },
  {
    id: "wspyx-usdc",
    pair: "wSPYx / USDC",
    base: "wSPYx",
    quote: "USDC",
    priceKey: "SPY",
    name: "Wrapped S&P 500",
    category: "xStocks",
    logo: "/pairs/wspyx.png",
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 3,
    mockBaseBalance: 4.2,
    seed: 303,
  },
  {
    id: "wtslax-usdc",
    pair: "wTSLAx / USDC",
    base: "wTSLAx",
    quote: "USDC",
    priceKey: "TSLA",
    name: "Wrapped Tesla",
    category: "xStocks",
    logo: "/pairs/wtslax.png",
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 2,
    mockBaseBalance: 8.0,
    seed: 404,
  },
  {
    id: "waaplx-usdc",
    pair: "wAAPLx / USDC",
    base: "wAAPLx",
    quote: "USDC",
    priceKey: "AAPL",
    name: "Wrapped Apple",
    category: "xStocks",
    logo: "/pairs/waaplx.png",
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 2,
    mockBaseBalance: 6.5,
    seed: 505,
  },
  {
    id: "wpltrx-usdc",
    pair: "wPLTRx / USDC",
    base: "wPLTRx",
    quote: "USDC",
    priceKey: "PLTR",
    name: "Wrapped Palantir",
    category: "xStocks",
    logo: "/pairs/wpltrx.png",
    tickSize: 0.02,
    priceDecimals: 2,
    sizeDecimals: 2,
    mockBaseBalance: 14.0,
    seed: 606,
  },
  {
    id: "wspcxx-usdc",
    pair: "wSPCXx / USDC",
    base: "wSPCXx",
    quote: "USDC",
    priceKey: "SPCX",
    name: "Wrapped SpaceX",
    category: "xStocks",
    logo: "/pairs/wspcxx.png",
    tickSize: 0.02,
    priceDecimals: 2,
    sizeDecimals: 2,
    mockBaseBalance: 12.0,
    seed: 707,
  },
];

/**
 * Static metadata catalog for the 14 Perpetual markets (zero hardcoded prices).
 * All mark prices, 24h changes, funding rates, open interest, and 24h volumes hydrate live from `/api/prices`.
 */
export const PERP_MARKETS: PerpMarketMeta[] = [
  {
    id: "eth-perp",
    pair: "ETH-PERP",
    base: "ETH",
    priceKey: "ETH",
    name: "Ether Perpetual",
    category: "Crypto",
    logo: "/pairs/eth.png",
    logoPadded: true,
    maxLeverage: 50,
    tickSize: 0.1,
    priceDecimals: 2,
    sizeDecimals: 3,
    seed: 801,
  },
  {
    id: "btc-perp",
    pair: "BTC-PERP",
    base: "BTC",
    priceKey: "BTC",
    name: "Bitcoin Perpetual",
    category: "Crypto",
    maxLeverage: 50,
    tickSize: 1,
    priceDecimals: 1,
    sizeDecimals: 4,
    seed: 802,
  },
  {
    id: "sol-perp",
    pair: "SOL-PERP",
    base: "SOL",
    priceKey: "SOL",
    name: "Solana Perpetual",
    category: "Crypto",
    maxLeverage: 50,
    tickSize: 0.01,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 803,
  },
  {
    id: "hype-perp",
    pair: "HYPE-PERP",
    base: "HYPE",
    priceKey: "HYPE",
    name: "Hyperliquid Perpetual",
    category: "Crypto",
    maxLeverage: 25,
    tickSize: 0.01,
    priceDecimals: 2,
    sizeDecimals: 1,
    seed: 807,
  },
  {
    id: "zec-perp",
    pair: "ZEC-PERP",
    base: "ZEC",
    priceKey: "ZEC",
    name: "Zcash Perpetual",
    category: "Crypto",
    maxLeverage: 20,
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 808,
  },
  {
    id: "sui-perp",
    pair: "SUI-PERP",
    base: "SUI",
    priceKey: "SUI",
    name: "Sui Perpetual",
    category: "Crypto",
    maxLeverage: 25,
    tickSize: 0.0001,
    priceDecimals: 4,
    sizeDecimals: 0,
    seed: 810,
  },
  {
    id: "bnb-perp",
    pair: "BNB-PERP",
    base: "BNB",
    priceKey: "BNB",
    name: "BNB Perpetual",
    category: "Crypto",
    maxLeverage: 50,
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 811,
  },
  {
    id: "avax-perp",
    pair: "AVAX-PERP",
    base: "AVAX",
    priceKey: "AVAX",
    name: "Avalanche Perpetual",
    category: "Crypto",
    maxLeverage: 25,
    tickSize: 0.001,
    priceDecimals: 3,
    sizeDecimals: 1,
    seed: 812,
  },
  {
    id: "doge-perp",
    pair: "DOGE-PERP",
    base: "DOGE",
    priceKey: "DOGE",
    name: "Dogecoin Perpetual",
    category: "Crypto",
    maxLeverage: 20,
    tickSize: 0.00001,
    priceDecimals: 5,
    sizeDecimals: 0,
    seed: 813,
  },
  {
    id: "arb-perp",
    pair: "ARB-PERP",
    base: "ARB",
    priceKey: "ARB",
    name: "Arbitrum Perpetual",
    category: "Crypto",
    maxLeverage: 25,
    tickSize: 0.0001,
    priceDecimals: 4,
    sizeDecimals: 0,
    seed: 814,
  },
  {
    id: "op-perp",
    pair: "OP-PERP",
    base: "OP",
    priceKey: "OP",
    name: "Optimism Perpetual",
    category: "Crypto",
    maxLeverage: 25,
    tickSize: 0.00001,
    priceDecimals: 5,
    sizeDecimals: 0,
    seed: 815,
  },
  {
    id: "nvda-perp",
    pair: "NVDA-PERP",
    base: "wNVDAx",
    priceKey: "NVDA",
    name: "NVIDIA Perpetual",
    category: "xStocks",
    logo: "/pairs/wnvdax.png",
    maxLeverage: 25,
    tickSize: 0.01,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 804,
  },
  {
    id: "tsla-perp",
    pair: "TSLA-PERP",
    base: "wTSLAx",
    priceKey: "TSLA",
    name: "Tesla Perpetual",
    category: "xStocks",
    logo: "/pairs/wtslax.png",
    maxLeverage: 25,
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 805,
  },
  {
    id: "spy-perp",
    pair: "SPY-PERP",
    base: "wSPYx",
    priceKey: "SPY",
    name: "S&P 500 Perpetual",
    category: "xStocks",
    logo: "/pairs/wspyx.png",
    maxLeverage: 50,
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 3,
    seed: 806,
  },
];

/** Derives clean display decimals & tick size dynamically from any live price magnitude. */
export function computeDynamicPrecision(price: number): {
  priceDecimals: number;
  tickSize: number;
} {
  if (price >= 10_000) return { priceDecimals: 1, tickSize: 1 };
  if (price >= 100) return { priceDecimals: 2, tickSize: 0.05 };
  if (price >= 10) return { priceDecimals: 2, tickSize: 0.01 };
  if (price >= 1) return { priceDecimals: 3, tickSize: 0.001 };
  if (price >= 0.1) return { priceDecimals: 4, tickSize: 0.0001 };
  if (price >= 0.01) return { priceDecimals: 5, tickSize: 0.00001 };
  return { priceDecimals: 6, tickSize: 0.000001 };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TF_OFFSET: Record<MarketTimeframe, number> = {
  "5m": 11,
  "15m": 23,
  "1H": 37,
  "4H": 53,
  "1D": 71,
};

const TF_VOLATILITY: Record<MarketTimeframe, number> = {
  "5m": 0.0028,
  "15m": 0.0046,
  "1H": 0.0082,
  "4H": 0.0135,
  "1D": 0.021,
};

/** Generates deterministic OHLCV candles ending strictly at the live `targetClose` (returns [] while loading/offline). */
export function buildMockCandles(
  seed: number,
  targetClose: number | null,
  change24h: number | null,
  timeframe: MarketTimeframe,
  count = 44,
): ShowcaseCandle[] {
  if (targetClose === null || !Number.isFinite(targetClose) || targetClose <= 0) {
    return [];
  }

  const safeChange = change24h !== null && Number.isFinite(change24h) ? change24h : 0;
  const rand = mulberry32(seed * 97 + TF_OFFSET[timeframe]);
  const vol = TF_VOLATILITY[timeframe];
  const trendRatio = 1 / Math.max(0.25, 1 + safeChange / 100);
  const startPrice = targetClose * trendRatio;

  const rawCloses: number[] = [];
  let cursor = startPrice;
  for (let i = 0; i < count; i++) {
    const progress = i / (count - 1);
    const ideal = startPrice + (targetClose - startPrice) * progress;
    const wave = Math.sin(progress * Math.PI * 3.2 + seed) * targetClose * vol * 1.4;
    const noise = (rand() - 0.48) * targetClose * vol * 1.6;
    cursor = cursor * 0.55 + (ideal + wave) * 0.45 + noise;
    rawCloses.push(Math.max(targetClose * 0.65, cursor));
  }
  const endDiff = targetClose - rawCloses[count - 1];
  for (let i = 0; i < count; i++) {
    rawCloses[i] += endDiff * (i / (count - 1));
  }

  const candles: ShowcaseCandle[] = [];
  const stepMin =
    timeframe === "5m"
      ? 5
      : timeframe === "15m"
        ? 15
        : timeframe === "1H"
          ? 60
          : timeframe === "4H"
            ? 240
            : 1440;

  const anchorMs = Date.UTC(2026, 11, 25, 0, 0, 0);

  for (let i = 0; i < count; i++) {
    const close = rawCloses[i];
    const open = i === 0 ? startPrice : rawCloses[i - 1];
    const bodyHi = Math.max(open, close);
    const bodyLo = Math.min(open, close);
    const wickUp = (0.15 + rand() * 0.85) * targetClose * vol * 0.65;
    const wickDown = (0.15 + rand() * 0.85) * targetClose * vol * 0.65;
    const high = bodyHi + wickUp;
    const low = Math.max(targetClose * 0.5, bodyLo - wickDown);
    const bodyMove = Math.abs(close - open) / Math.max(targetClose, 1e-6);
    const volume = Math.round((80 + rand() * 240 + bodyMove * 28_000) * 100) / 100;

    const ts = new Date(anchorMs - (count - 1 - i) * stepMin * 60_000);
    const label =
      stepMin >= 1440
        ? ts.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
        : ts.toLocaleTimeString("en-US", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: "UTC",
          });

    candles.push({ index: i, label, open, high, low, close, volume });
  }

  return candles;
}

/** Deterministic bid/ask orderbook ladder anchored strictly around the live `midPrice`. */
export function buildMockOrderbook(
  seed: number,
  midPrice: number | null,
  tickSize: number,
  levels = 10,
  tickSeq = 0,
): { asks: OrderbookLevel[]; bids: OrderbookLevel[]; spread: number; spreadPct: number } {
  if (midPrice === null || !Number.isFinite(midPrice) || midPrice <= 0) {
    return { asks: [], bids: [], spread: 0, spreadPct: 0 };
  }

  const safeTick = tickSize > 0 ? tickSize : computeDynamicPrecision(midPrice).tickSize;
  const rand = mulberry32(seed * 313 + 17 + tickSeq * 997);
  const halfSpread = Math.max(safeTick, Math.round((midPrice * 0.00012) / safeTick) * safeTick);
  const bestAsk = midPrice + halfSpread * 0.5;
  const bestBid = Math.max(safeTick, midPrice - halfSpread * 0.5);

  const baseSizeScale =
    midPrice > 10_000 ? 0.35 : midPrice > 1_000 ? 6.5 : midPrice > 10 ? 85 : midPrice > 1 ? 1_200 : 12_000;

  const asksRaw: Omit<OrderbookLevel, "depthPct">[] = [];
  let askCum = 0;
  for (let i = 0; i < levels; i++) {
    const price = bestAsk + i * safeTick * (1 + (i > 4 ? 1 : 0));
    const size = (0.25 + rand() * 1.9 + i * 0.14) * baseSizeScale;
    askCum += size;
    asksRaw.push({ price, size, total: askCum });
  }

  const bidsRaw: Omit<OrderbookLevel, "depthPct">[] = [];
  let bidCum = 0;
  for (let i = 0; i < levels; i++) {
    const price = Math.max(safeTick, bestBid - i * safeTick * (1 + (i > 4 ? 1 : 0)));
    const size = (0.25 + rand() * 1.9 + i * 0.14) * baseSizeScale;
    bidCum += size;
    bidsRaw.push({ price, size, total: bidCum });
  }

  const maxCum = Math.max(askCum, bidCum, 1);
  const asks: OrderbookLevel[] = asksRaw
    .map((a) => ({ ...a, depthPct: Math.min(100, (a.total / maxCum) * 100) }))
    .reverse();
  const bids: OrderbookLevel[] = bidsRaw.map((b) => ({
    ...b,
    depthPct: Math.min(100, (b.total / maxCum) * 100),
  }));

  const spread = bestAsk - bestBid;
  const spreadPct = midPrice > 0 ? (spread / midPrice) * 100 : 0;
  return { asks, bids, spread, spreadPct };
}

/** Deterministic recent trades tape anchored around the live `midPrice`. */
export function buildMockTrades(
  seed: number,
  midPrice: number | null,
  tickSize: number,
  count = 16,
): ShowcaseTrade[] {
  if (midPrice === null || !Number.isFinite(midPrice) || midPrice <= 0) {
    return [];
  }

  const safeTick = tickSize > 0 ? tickSize : computeDynamicPrecision(midPrice).tickSize;
  const rand = mulberry32(seed * 719 + 41);
  const baseSizeScale =
    midPrice > 10_000 ? 0.18 : midPrice > 1_000 ? 2.4 : midPrice > 10 ? 32 : midPrice > 1 ? 420 : 4_500;
  const out: ShowcaseTrade[] = [];
  let sec = 14 * 3600 + 24 * 60 + 52;

  for (let i = 0; i < count; i++) {
    const side: "buy" | "sell" = rand() > 0.47 ? "buy" : "sell";
    const ticks = Math.floor((rand() - 0.5) * 4);
    const price = Math.max(safeTick, midPrice + ticks * safeTick);
    const size = (0.08 + rand() * 1.65) * baseSizeScale;
    sec -= 2 + Math.floor(rand() * 14);
    const hh = String(Math.floor(sec / 3600) % 24).padStart(2, "0");
    const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    out.push({
      id: `tr-${seed}-${i}`,
      price,
      size,
      side,
      time: `${hh}:${mm}:${ss}`,
    });
  }
  return out;
}

export function fmtCompactUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

export function fmtPrice(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtUsdPrice(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `$${fmtPrice(n, decimals)}`;
}

export function fmtChangePct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}
