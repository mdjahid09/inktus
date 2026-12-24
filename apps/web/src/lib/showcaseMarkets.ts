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

export interface SpotMarket {
  id: string;
  pair: string;
  base: string;
  quote: string;
  name: string;
  category: "Crypto" | "xStocks";
  logo: string;
  logoPadded?: boolean;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24hUsd: number;
  tickSize: number;
  sizeDecimals: number;
  priceDecimals: number;
  mockBaseBalance: number;
  seed: number;
}

export interface PerpMarket {
  id: string;
  pair: string;
  base: string;
  name: string;
  category: "Crypto" | "xStocks";
  logo?: string;
  logoPadded?: boolean;
  markPrice: number;
  indexPrice: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24hUsd: number;
  openInterestUsd: number;
  fundingRate8h: number; // percent, e.g. 0.0108 => +0.0108%
  maxLeverage: number;
  tickSize: number;
  priceDecimals: number;
  sizeDecimals: number;
  seed: number;
}

export const SPOT_MARKETS: SpotMarket[] = [
  {
    id: "eth-usdc",
    pair: "ETH / USDC",
    base: "ETH",
    quote: "USDC",
    name: "Ether",
    category: "Crypto",
    logo: "/pairs/eth.png",
    logoPadded: true,
    price: 2642.85,
    change24h: 4.18,
    high24h: 2688.4,
    low24h: 2518.1,
    volume24hUsd: 48_920_400,
    tickSize: 0.25,
    priceDecimals: 2,
    sizeDecimals: 4,
    mockBaseBalance: 3.45,
    seed: 101,
  },
  {
    id: "wnvdax-usdc",
    pair: "wNVDAx / USDC",
    base: "wNVDAx",
    quote: "USDC",
    name: "Wrapped NVIDIA",
    category: "xStocks",
    logo: "/pairs/wnvdax.png",
    price: 144.62,
    change24h: 3.42,
    high24h: 147.15,
    low24h: 138.9,
    volume24hUsd: 16_480_200,
    tickSize: 0.02,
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
    name: "Wrapped S&P 500",
    category: "xStocks",
    logo: "/pairs/wspyx.png",
    price: 738.4,
    change24h: 0.86,
    high24h: 742.1,
    low24h: 730.25,
    volume24hUsd: 21_310_800,
    tickSize: 0.1,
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
    name: "Wrapped Tesla",
    category: "xStocks",
    logo: "/pairs/wtslax.png",
    price: 398.15,
    change24h: -1.64,
    high24h: 409.5,
    low24h: 391.2,
    volume24hUsd: 12_890_000,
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
    name: "Wrapped Apple",
    category: "xStocks",
    logo: "/pairs/waaplx.png",
    price: 340.9,
    change24h: 1.24,
    high24h: 343.6,
    low24h: 335.4,
    volume24hUsd: 8_420_500,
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
    name: "Wrapped Palantir",
    category: "xStocks",
    logo: "/pairs/wpltrx.png",
    price: 205.35,
    change24h: 5.71,
    high24h: 208.9,
    low24h: 193.2,
    volume24hUsd: 9_760_300,
    tickSize: 0.05,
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
    name: "Wrapped SpaceX",
    category: "xStocks",
    logo: "/pairs/wspcxx.png",
    price: 154.8,
    change24h: 2.38,
    high24h: 157.4,
    low24h: 150.1,
    volume24hUsd: 6_140_900,
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 2,
    mockBaseBalance: 12.0,
    seed: 707,
  },
];

export const PERP_MARKETS: PerpMarket[] = [
  {
    id: "eth-perp",
    pair: "ETH-PERP",
    base: "ETH",
    name: "Ether Perpetual",
    category: "Crypto",
    logo: "/pairs/eth.png",
    logoPadded: true,
    markPrice: 2643.1,
    indexPrice: 2642.85,
    change24h: 4.21,
    high24h: 2689.0,
    low24h: 2516.5,
    volume24hUsd: 184_600_000,
    openInterestUsd: 62_450_000,
    fundingRate8h: 0.0114,
    maxLeverage: 50,
    tickSize: 0.25,
    priceDecimals: 2,
    sizeDecimals: 3,
    seed: 801,
  },
  {
    id: "btc-perp",
    pair: "BTC-PERP",
    base: "BTC",
    name: "Bitcoin Perpetual",
    category: "Crypto",
    markPrice: 91_420.5,
    indexPrice: 91_408.2,
    change24h: 2.84,
    high24h: 92_180.0,
    low24h: 88_640.0,
    volume24hUsd: 342_100_000,
    openInterestUsd: 118_900_000,
    fundingRate8h: 0.0098,
    maxLeverage: 50,
    tickSize: 5,
    priceDecimals: 1,
    sizeDecimals: 4,
    seed: 802,
  },
  {
    id: "sol-perp",
    pair: "SOL-PERP",
    base: "SOL",
    name: "Solana Perpetual",
    category: "Crypto",
    markPrice: 178.45,
    indexPrice: 178.39,
    change24h: 6.12,
    high24h: 182.2,
    low24h: 166.8,
    volume24hUsd: 94_200_000,
    openInterestUsd: 31_800_000,
    fundingRate8h: 0.0142,
    maxLeverage: 50,
    tickSize: 0.05,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 803,
  },
  {
    id: "hype-perp",
    pair: "HYPE-PERP",
    base: "HYPE",
    name: "Hyperliquid Perpetual",
    category: "Crypto",
    markPrice: 24.85,
    indexPrice: 24.82,
    change24h: 8.64,
    high24h: 25.92,
    low24h: 22.4,
    volume24hUsd: 128_400_000,
    openInterestUsd: 44_200_000,
    fundingRate8h: 0.0168,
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
    name: "Zcash Perpetual",
    category: "Crypto",
    markPrice: 48.62,
    indexPrice: 48.59,
    change24h: 5.18,
    high24h: 50.15,
    low24h: 45.8,
    volume24hUsd: 41_900_000,
    openInterestUsd: 16_300_000,
    fundingRate8h: 0.0084,
    maxLeverage: 20,
    tickSize: 0.01,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 808,
  },
  {
    id: "ink-perp",
    pair: "INK-PERP",
    base: "INK",
    name: "Ink Protocol Perpetual",
    category: "Crypto",
    markPrice: 1.14,
    indexPrice: 1.1396,
    change24h: 12.45,
    high24h: 1.192,
    low24h: 1.008,
    volume24hUsd: 78_600_000,
    openInterestUsd: 26_400_000,
    fundingRate8h: 0.0154,
    maxLeverage: 50,
    tickSize: 0.0005,
    priceDecimals: 4,
    sizeDecimals: 0,
    seed: 809,
  },
  {
    id: "sui-perp",
    pair: "SUI-PERP",
    base: "SUI",
    name: "Sui Perpetual",
    category: "Crypto",
    markPrice: 3.685,
    indexPrice: 3.682,
    change24h: 7.24,
    high24h: 3.79,
    low24h: 3.412,
    volume24hUsd: 86_900_000,
    openInterestUsd: 29_100_000,
    fundingRate8h: 0.0128,
    maxLeverage: 25,
    tickSize: 0.001,
    priceDecimals: 3,
    sizeDecimals: 0,
    seed: 810,
  },
  {
    id: "bnb-perp",
    pair: "BNB-PERP",
    base: "BNB",
    name: "BNB Perpetual",
    category: "Crypto",
    markPrice: 648.4,
    indexPrice: 648.25,
    change24h: 1.92,
    high24h: 656.8,
    low24h: 632.1,
    volume24hUsd: 112_500_000,
    openInterestUsd: 48_300_000,
    fundingRate8h: 0.0086,
    maxLeverage: 50,
    tickSize: 0.1,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 811,
  },
  {
    id: "avax-perp",
    pair: "AVAX-PERP",
    base: "AVAX",
    name: "Avalanche Perpetual",
    category: "Crypto",
    markPrice: 34.72,
    indexPrice: 34.69,
    change24h: 3.85,
    high24h: 35.64,
    low24h: 33.05,
    volume24hUsd: 52_400_000,
    openInterestUsd: 18_700_000,
    fundingRate8h: 0.0094,
    maxLeverage: 25,
    tickSize: 0.01,
    priceDecimals: 2,
    sizeDecimals: 1,
    seed: 812,
  },
  {
    id: "doge-perp",
    pair: "DOGE-PERP",
    base: "DOGE",
    name: "Dogecoin Perpetual",
    category: "Crypto",
    markPrice: 0.384,
    indexPrice: 0.3838,
    change24h: 6.48,
    high24h: 0.3965,
    low24h: 0.359,
    volume24hUsd: 146_200_000,
    openInterestUsd: 53_800_000,
    fundingRate8h: 0.0136,
    maxLeverage: 20,
    tickSize: 0.0001,
    priceDecimals: 4,
    sizeDecimals: 0,
    seed: 813,
  },
  {
    id: "arb-perp",
    pair: "ARB-PERP",
    base: "ARB",
    name: "Arbitrum Perpetual",
    category: "Crypto",
    markPrice: 0.7845,
    indexPrice: 0.7841,
    change24h: -1.18,
    high24h: 0.809,
    low24h: 0.769,
    volume24hUsd: 44_800_000,
    openInterestUsd: 17_200_000,
    fundingRate8h: -0.0024,
    maxLeverage: 25,
    tickSize: 0.0005,
    priceDecimals: 4,
    sizeDecimals: 0,
    seed: 814,
  },
  {
    id: "op-perp",
    pair: "OP-PERP",
    base: "OP",
    name: "Optimism Perpetual",
    category: "Crypto",
    markPrice: 1.548,
    indexPrice: 1.546,
    change24h: 2.74,
    high24h: 1.592,
    low24h: 1.491,
    volume24hUsd: 49_300_000,
    openInterestUsd: 19_600_000,
    fundingRate8h: 0.0068,
    maxLeverage: 25,
    tickSize: 0.001,
    priceDecimals: 3,
    sizeDecimals: 0,
    seed: 815,
  },
  {
    id: "nvda-perp",
    pair: "NVDA-PERP",
    base: "wNVDAx",
    name: "NVIDIA Perpetual",
    category: "xStocks",
    logo: "/pairs/wnvdax.png",
    markPrice: 144.68,
    indexPrice: 144.62,
    change24h: 3.46,
    high24h: 147.2,
    low24h: 138.85,
    volume24hUsd: 54_700_000,
    openInterestUsd: 19_400_000,
    fundingRate8h: 0.0076,
    maxLeverage: 25,
    tickSize: 0.02,
    priceDecimals: 2,
    sizeDecimals: 2,
    seed: 804,
  },
  {
    id: "tsla-perp",
    pair: "TSLA-PERP",
    base: "wTSLAx",
    name: "Tesla Perpetual",
    category: "xStocks",
    logo: "/pairs/wtslax.png",
    markPrice: 398.05,
    indexPrice: 398.15,
    change24h: -1.68,
    high24h: 409.8,
    low24h: 390.9,
    volume24hUsd: 39_100_000,
    openInterestUsd: 14_250_000,
    fundingRate8h: -0.0042,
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
    name: "S&P 500 Perpetual",
    category: "xStocks",
    logo: "/pairs/wspyx.png",
    markPrice: 738.55,
    indexPrice: 738.4,
    change24h: 0.89,
    high24h: 742.4,
    low24h: 730.1,
    volume24hUsd: 68_300_000,
    openInterestUsd: 28_600_000,
    fundingRate8h: 0.0051,
    maxLeverage: 50,
    tickSize: 0.1,
    priceDecimals: 2,
    sizeDecimals: 3,
    seed: 806,
  },
];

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

/** Generates deterministic, realistic OHLCV candles ending cleanly at `targetClose`. */
export function buildMockCandles(
  seed: number,
  targetClose: number,
  change24h: number,
  timeframe: MarketTimeframe,
  count = 44,
): ShowcaseCandle[] {
  const rand = mulberry32(seed * 97 + TF_OFFSET[timeframe]);
  const vol = TF_VOLATILITY[timeframe];
  const trendRatio = 1 / (1 + change24h / 100);
  const startPrice = targetClose * trendRatio;

  // Build normalized random walk then anchor start and end prices smoothly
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

  // Anchor timeline deterministically so SSR and client match cleanly
  const anchorMs = Date.UTC(2026, 11, 24, 14, 0, 0);

  for (let i = 0; i < count; i++) {
    const close = rawCloses[i];
    const open = i === 0 ? startPrice : rawCloses[i - 1];
    const bodyHi = Math.max(open, close);
    const bodyLo = Math.min(open, close);
    const wickUp = (0.15 + rand() * 0.85) * targetClose * vol * 0.65;
    const wickDown = (0.15 + rand() * 0.85) * targetClose * vol * 0.65;
    const high = bodyHi + wickUp;
    const low = Math.max(targetClose * 0.5, bodyLo - wickDown);
    const bodyMove = Math.abs(close - open) / Math.max(targetClose, 1);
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

/** Deterministic mock bid/ask orderbook around midPrice. */
export function buildMockOrderbook(
  seed: number,
  midPrice: number,
  tickSize: number,
  levels = 10,
  tickSeq = 0,
): { asks: OrderbookLevel[]; bids: OrderbookLevel[]; spread: number; spreadPct: number } {
  const rand = mulberry32(seed * 313 + 17 + tickSeq * 997);
  const halfSpread = Math.max(tickSize, Math.round((midPrice * 0.00012) / tickSize) * tickSize);
  const bestAsk = midPrice + halfSpread * 0.5;
  const bestBid = Math.max(tickSize, midPrice - halfSpread * 0.5);

  const baseSizeScale =
    midPrice > 10_000 ? 0.35 : midPrice > 1_000 ? 6.5 : midPrice > 10 ? 85 : midPrice > 1 ? 1_200 : 12_000;

  const asksRaw: Omit<OrderbookLevel, "depthPct">[] = [];
  let askCum = 0;
  for (let i = 0; i < levels; i++) {
    const price = bestAsk + i * tickSize * (1 + (i > 4 ? 1 : 0));
    const size = (0.25 + rand() * 1.9 + i * 0.14) * baseSizeScale;
    askCum += size;
    asksRaw.push({ price, size, total: askCum });
  }

  const bidsRaw: Omit<OrderbookLevel, "depthPct">[] = [];
  let bidCum = 0;
  for (let i = 0; i < levels; i++) {
    const price = Math.max(tickSize, bestBid - i * tickSize * (1 + (i > 4 ? 1 : 0)));
    const size = (0.25 + rand() * 1.9 + i * 0.14) * baseSizeScale;
    bidCum += size;
    bidsRaw.push({ price, size, total: bidCum });
  }

  const maxCum = Math.max(askCum, bidCum, 1);
  // Asks displayed highest-price at top down to best ask right above spread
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

/** Deterministic mock recent trades feed. */
export function buildMockTrades(
  seed: number,
  midPrice: number,
  tickSize: number,
  count = 16,
): ShowcaseTrade[] {
  const rand = mulberry32(seed * 719 + 41);
  const baseSizeScale =
    midPrice > 10_000 ? 0.18 : midPrice > 1_000 ? 2.4 : midPrice > 10 ? 32 : midPrice > 1 ? 420 : 4_500;
  const out: ShowcaseTrade[] = [];
  let sec = 14 * 3600 + 24 * 60 + 52;

  for (let i = 0; i < count; i++) {
    const side: "buy" | "sell" = rand() > 0.47 ? "buy" : "sell";
    const ticks = Math.floor((rand() - 0.5) * 6);
    const price = Math.max(tickSize, midPrice + ticks * tickSize);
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

export function fmtCompactUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

export function fmtPrice(n: number, decimals = 2): string {
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
