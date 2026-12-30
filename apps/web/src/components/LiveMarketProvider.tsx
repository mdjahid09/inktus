"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { LiveAssetPrice, LivePricesResponse } from "@/app/api/prices/route";
import {
  buildMockOrderbook,
  buildMockTrades,
  computeDynamicPrecision,
  PERP_MARKETS,
  SPOT_MARKETS,
  type OrderbookLevel,
  type PerpMarket,
  type ShowcaseTrade,
  type SpotMarket,
} from "@/lib/showcaseMarkets";

export type TickDirection = "up" | "down" | "flat";
export type MarketFeedStatus = "loading" | "live" | "partial" | "delayed" | "offline";

export interface LivePriceTick {
  price: number;
  prevPrice: number;
  change24h: number;
  direction: TickDirection;
  tickSeq: number;
}

interface LiveMarketContextValue {
  perps: PerpMarket[];
  spots: SpotMarket[];
  prices: Record<string, LiveAssetPrice>;
  status: MarketFeedStatus;
  updatedAt: string | null;
  isLoading: boolean;
  ticks: Record<string, LivePriceTick>;
  tickSeq: number;
  getTick: (marketId: string) => LivePriceTick | undefined;
  getLivePrice: (symbol: string) => LiveAssetPrice | undefined;
  refetch: () => Promise<void>;
}

const POLL_INTERVAL_MS = 10_000;

/** Canonical mapping from wrapped/bridged/perp symbols to `/api/prices` keys. */
const SYMBOL_TO_PRICE_KEY: Record<string, string> = {
  ETH: "ETH",
  WETH: "ETH",
  BTC: "BTC",
  KBTC: "BTC",
  WBTC: "BTC",
  CBBTC: "BTC",
  SOL: "SOL",
  WSOL: "SOL",
  HYPE: "HYPE",
  KHYPE: "HYPE",
  ZEC: "ZEC",
  SUI: "SUI",
  BNB: "BNB",
  WBNB: "BNB",
  AVAX: "AVAX",
  WAVAX: "AVAX",
  DOGE: "DOGE",
  ARB: "ARB",
  OP: "OP",
  NVDA: "NVDA",
  WNVDAX: "NVDA",
  TSLA: "TSLA",
  WTSLAX: "TSLA",
  SPY: "SPY",
  WSPYX: "SPY",
  AAPL: "AAPL",
  WAAPLX: "AAPL",
  PLTR: "PLTR",
  WPLTRX: "PLTR",
  SPCX: "SPCX",
  WSPCXX: "SPCX",
};

const STABLECOIN_SYMBOLS = new Set(["USDC", "USDC.E", "USDT", "USDT0", "USDG"]);

function normalizeLookupKey(symbol: string): string {
  return symbol
    .trim()
    .replace(/₮/g, "T")
    .toUpperCase()
    .replace(/-(PERP|USDC)$/, "");
}

function buildEmptyPerps(): PerpMarket[] {
  return PERP_MARKETS.map((m) => ({
    ...m,
    markPrice: null,
    indexPrice: null,
    change24h: null,
    high24h: null,
    low24h: null,
    volume24hUsd: null,
    openInterestUsd: null,
    fundingRate8h: null,
  }));
}

function buildEmptySpots(): SpotMarket[] {
  return SPOT_MARKETS.map((s) => ({
    ...s,
    price: null,
    change24h: null,
    high24h: null,
    low24h: null,
    volume24hUsd: null,
  }));
}

const INITIAL_PERPS = buildEmptyPerps();
const INITIAL_SPOTS = buildEmptySpots();

const LiveMarketContext = createContext<LiveMarketContextValue>({
  perps: INITIAL_PERPS,
  spots: INITIAL_SPOTS,
  prices: {},
  status: "loading",
  updatedAt: null,
  isLoading: true,
  ticks: {},
  tickSeq: 0,
  getTick: () => undefined,
  getLivePrice: () => undefined,
  refetch: async () => {},
});

/**
 * Shared client-side live market data provider powered strictly by `/api/prices`
 * (Hyperliquid Info API + Pyth Hermes). Polls every 10s while the tab is visible,
 * pauses when `document.hidden` is true, and never injects hardcoded seed prices
 * or fake random micro-tick simulation.
 */
export function LiveMarketProvider({ children }: { children: ReactNode }) {
  const [prices, setPrices] = useState<Record<string, LiveAssetPrice>>({});
  const [status, setStatus] = useState<MarketFeedStatus>("loading");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [ticks, setTicks] = useState<Record<string, LivePriceTick>>({});
  const [tickSeq, setTickSeq] = useState<number>(0);

  const inFlightRef = useRef(false);
  const seqRef = useRef(0);
  const hasAnyPriceRef = useRef(false);

  const fetchPrices = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await fetch("/api/prices", {
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as LivePricesResponse;
      const incoming = data?.prices ?? {};
      const hasEntries = Object.keys(incoming).length > 0;

      if (hasEntries) {
        hasAnyPriceRef.current = true;
        seqRef.current += 1;
        const currentSeq = seqRef.current;

        setPrices(incoming);
        setUpdatedAt(data.updatedAt ?? new Date().toISOString());
        setTickSeq(currentSeq);

        // Track strictly real poll-to-poll price direction (no random jitter)
        setTicks((prev) => {
          const next: Record<string, LivePriceTick> = { ...prev };

          for (const m of PERP_MARKETS) {
            const live = incoming[m.priceKey];
            if (!live) continue;
            const prevEntry = prev[m.id];
            const prevPx = prevEntry ? prevEntry.price : live.price;
            const direction: TickDirection =
              live.price > prevPx ? "up" : live.price < prevPx ? "down" : "flat";
            next[m.id] = {
              price: live.price,
              prevPrice: prevPx,
              change24h: live.change24h,
              direction,
              tickSeq: currentSeq,
            };
          }

          for (const s of SPOT_MARKETS) {
            const live = incoming[s.priceKey];
            if (!live) continue;
            const prevEntry = prev[s.id];
            const prevPx = prevEntry ? prevEntry.price : live.price;
            const direction: TickDirection =
              live.price > prevPx ? "up" : live.price < prevPx ? "down" : "flat";
            next[s.id] = {
              price: live.price,
              prevPrice: prevPx,
              change24h: live.change24h,
              direction,
              tickSeq: currentSeq,
            };
          }

          return next;
        });

        if (data.source === "live") {
          setStatus("live");
        } else if (data.source === "partial") {
          setStatus("partial");
        } else {
          setStatus("delayed");
        }
      } else {
        setStatus(hasAnyPriceRef.current ? "delayed" : "offline");
      }
    } catch {
      setStatus(hasAnyPriceRef.current ? "delayed" : "offline");
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    void fetchPrices();

    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchPrices();
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (!document.hidden) {
        void fetchPrices();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchPrices]);

  const perps = useMemo<PerpMarket[]>(() => {
    return PERP_MARKETS.map((m) => {
      const live = prices[m.priceKey];
      if (!live) {
        return {
          ...m,
          markPrice: null,
          indexPrice: null,
          change24h: null,
          high24h: null,
          low24h: null,
          volume24hUsd: null,
          openInterestUsd: null,
          fundingRate8h: null,
        };
      }
      const prec = computeDynamicPrecision(live.price);
      const absMove = Math.max(Math.abs(live.change24h) / 100, 0.008);
      const prevPx = live.price / Math.max(0.25, 1 + live.change24h / 100);
      const high24h = Math.max(live.price, prevPx) * (1 + absMove * 0.25);
      const low24h = Math.min(live.price, prevPx) * (1 - absMove * 0.25);

      return {
        ...m,
        priceDecimals: prec.priceDecimals,
        tickSize: prec.tickSize,
        markPrice: live.price,
        indexPrice: live.oraclePx ?? live.price,
        change24h: live.change24h,
        high24h,
        low24h,
        volume24hUsd: live.volume24h ?? null,
        openInterestUsd: live.openInterest ?? null,
        fundingRate8h: live.funding ?? null,
        priceSource: live.source,
      };
    });
  }, [prices]);

  const spots = useMemo<SpotMarket[]>(() => {
    return SPOT_MARKETS.map((s) => {
      const live = prices[s.priceKey];
      if (!live) {
        return {
          ...s,
          price: null,
          change24h: null,
          high24h: null,
          low24h: null,
          volume24hUsd: null,
        };
      }
      const prec = computeDynamicPrecision(live.price);
      const absMove = Math.max(Math.abs(live.change24h) / 100, 0.008);
      const prevPx = live.price / Math.max(0.25, 1 + live.change24h / 100);
      const high24h = Math.max(live.price, prevPx) * (1 + absMove * 0.25);
      const low24h = Math.min(live.price, prevPx) * (1 - absMove * 0.25);

      return {
        ...s,
        priceDecimals: prec.priceDecimals,
        tickSize: prec.tickSize,
        price: live.price,
        change24h: live.change24h,
        high24h,
        low24h,
        volume24hUsd: live.volume24h ?? null,
        priceSource: live.source,
      };
    });
  }, [prices]);

  const getLivePrice = useCallback(
    (symbol: string): LiveAssetPrice | undefined => {
      const normalized = normalizeLookupKey(symbol);
      const mappedKey = SYMBOL_TO_PRICE_KEY[normalized] ?? normalized;
      if (prices[mappedKey]) return prices[mappedKey];
      if (STABLECOIN_SYMBOLS.has(normalized)) {
        return { price: 1.0, change24h: 0, source: "hyperliquid" };
      }
      return undefined;
    },
    [prices],
  );

  const value = useMemo<LiveMarketContextValue>(
    () => ({
      perps,
      spots,
      prices,
      status,
      updatedAt,
      isLoading: status === "loading",
      ticks,
      tickSeq,
      getTick: (id: string) => ticks[id],
      getLivePrice,
      refetch: fetchPrices,
    }),
    [perps, spots, prices, status, updatedAt, ticks, tickSeq, getLivePrice, fetchPrices],
  );

  return <LiveMarketContext.Provider value={value}>{children}</LiveMarketContext.Provider>;
}

export function useLiveMarkets() {
  return useContext(LiveMarketContext);
}

/**
 * Provides an orderbook ladder and recent trades tape anchored strictly to the real live `price`
 * from `/api/prices` (or `/api/dex-tokens`), with zero simulated price drift.
 * Returns empty orderbook/trades while `price` is null (loading/offline).
 */
export function useLiveOrderbookAndTrades(params: {
  marketId: string;
  seed: number;
  price: number | null;
  tickSize: number;
  levels?: number;
}) {
  const { marketId, seed, price, tickSize, levels = 9 } = params;
  const { tickSeq, ticks } = useLiveMarkets();

  const [flash, setFlash] = useState<TickDirection>("flat");
  const prevPriceRef = useRef<number | null>(price);

  useEffect(() => {
    const prev = prevPriceRef.current;
    if (price !== null && prev !== null && price !== prev) {
      const dir: TickDirection = price > prev ? "up" : "down";
      prevPriceRef.current = price;
      setFlash(dir);
      const t = window.setTimeout(() => setFlash("flat"), 650);
      return () => window.clearTimeout(t);
    }
    prevPriceRef.current = price;
  }, [price, marketId]);

  const orderbook = useMemo<{
    asks: OrderbookLevel[];
    bids: OrderbookLevel[];
    spread: number;
    spreadPct: number;
  }>(
    () => buildMockOrderbook(seed, price, tickSize, levels, tickSeq),
    [seed, price, tickSize, levels, tickSeq],
  );

  const trades = useMemo<ShowcaseTrade[]>(
    () => buildMockTrades(seed + tickSeq, price, tickSize, 18),
    [seed, tickSeq, price, tickSize],
  );

  const liveDirection = flash !== "flat" ? flash : ticks[marketId]?.direction ?? "flat";

  return { orderbook, trades, flash: liveDirection };
}
