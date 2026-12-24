"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  buildMockOrderbook,
  buildMockTrades,
  PERP_MARKETS,
  SPOT_MARKETS,
  type OrderbookLevel,
  type PerpMarket,
  type ShowcaseTrade,
  type SpotMarket,
} from "@/lib/showcaseMarkets";

export type TickDirection = "up" | "down" | "flat";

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
  ticks: Record<string, LivePriceTick>;
  tickSeq: number;
  getTick: (marketId: string) => LivePriceTick | undefined;
}

function snapToTick(value: number, tickSize: number): number {
  if (tickSize <= 0) return value;
  const snapped = Math.round(value / tickSize) * tickSize;
  return Number(snapped.toPrecision(10));
}

function buildInitialTicks(): Record<string, LivePriceTick> {
  const map: Record<string, LivePriceTick> = {};
  for (const m of PERP_MARKETS) {
    map[m.id] = {
      price: m.markPrice,
      prevPrice: m.markPrice,
      change24h: m.change24h,
      direction: "flat",
      tickSeq: 0,
    };
  }
  for (const s of SPOT_MARKETS) {
    map[s.id] = {
      price: s.price,
      prevPrice: s.price,
      change24h: s.change24h,
      direction: "flat",
      tickSeq: 0,
    };
  }
  return map;
}

const DEFAULT_TICKS = buildInitialTicks();

const LiveMarketContext = createContext<LiveMarketContextValue>({
  perps: PERP_MARKETS,
  spots: SPOT_MARKETS,
  ticks: DEFAULT_TICKS,
  tickSeq: 0,
  getTick: (id) => DEFAULT_TICKS[id],
});

// Shared symbol pairing so Spot & Perp stay tightly synchronized (e.g. ETH-PERP <-> ETH/USDC)
const SPOT_TO_PERP_LINK: Record<string, string> = {
  "eth-usdc": "eth-perp",
  "wnvdax-usdc": "nvda-perp",
  "wspyx-usdc": "spy-perp",
  "wtslax-usdc": "tsla-perp",
};

/**
 * Shared client-side micro-ticking market feed that keeps Perpetuals, Spot,
 * the live top ticker, and the homepage Markets table cleanly synchronized.
 * Deterministic on SSR/initial hydration; ticks gently every ~1.9s on client.
 */
export function LiveMarketProvider({ children }: { children: ReactNode }) {
  const [ticks, setTicks] = useState<Record<string, LivePriceTick>>(DEFAULT_TICKS);
  const [tickSeq, setTickSeq] = useState<number>(0);

  useEffect(() => {
    let seq = 0;

    const timer = window.setInterval(() => {
      seq += 1;
      const currentSeq = seq;

      setTicks((prev) => {
        const next: Record<string, LivePriceTick> = { ...prev };

        // Update perpetual markets with subtle mean-reverting micro-fluctuations
        for (let i = 0; i < PERP_MARKETS.length; i++) {
          const m = PERP_MARKETS[i];
          const cur = prev[m.id] ?? {
            price: m.markPrice,
            prevPrice: m.markPrice,
            change24h: m.change24h,
            direction: "flat" as const,
            tickSeq: 0,
          };

          // Update ~65% of pairs per cycle so ticks feel organic rather than robotic
          if ((currentSeq + i) % 3 === 0 && Math.random() < 0.45) {
            if (cur.direction !== "flat") {
              next[m.id] = { ...cur, direction: "flat" };
            }
            continue;
          }

          // Mean-revert softly toward base markPrice within ±0.35%
          const anchor = m.markPrice;
          const deviation = (cur.price - anchor) / Math.max(anchor, 1e-9);
          const pull = -deviation * 0.14;
          const stepBps = (Math.random() - 0.5) * 0.0014 + pull; // ~±7 bps micro-tick
          const rawNext = Math.max(m.tickSize, cur.price * (1 + stepBps));
          const snapped = snapToTick(rawNext, m.tickSize);
          const direction: TickDirection =
            snapped > cur.price ? "up" : snapped < cur.price ? "down" : "flat";

          const open24h = anchor / (1 + m.change24h / 100);
          const nextChange = open24h > 0 ? ((snapped - open24h) / open24h) * 100 : m.change24h;

          next[m.id] = {
            price: snapped,
            prevPrice: cur.price,
            change24h: Number(nextChange.toFixed(2)),
            direction,
            tickSeq: currentSeq,
          };
        }

        // Update Spot markets (keeping linked Spot/Perp pairs tightly aligned)
        for (let i = 0; i < SPOT_MARKETS.length; i++) {
          const s = SPOT_MARKETS[i];
          const cur = prev[s.id] ?? {
            price: s.price,
            prevPrice: s.price,
            change24h: s.change24h,
            direction: "flat" as const,
            tickSeq: 0,
          };

          const linkedPerpId = SPOT_TO_PERP_LINK[s.id];
          if (linkedPerpId && next[linkedPerpId]) {
            const perpTick = next[linkedPerpId];
            const perpBase = PERP_MARKETS.find((p) => p.id === linkedPerpId)?.markPrice ?? perpTick.price;
            const basisOffset = s.price - perpBase;
            const rawSpot = Math.max(s.tickSize, perpTick.price + basisOffset);
            const snapped = snapToTick(rawSpot, s.tickSize);
            const direction: TickDirection =
              snapped > cur.price ? "up" : snapped < cur.price ? "down" : "flat";
            const open24h = s.price / (1 + s.change24h / 100);
            const nextChange = open24h > 0 ? ((snapped - open24h) / open24h) * 100 : s.change24h;

            next[s.id] = {
              price: snapped,
              prevPrice: cur.price,
              change24h: Number(nextChange.toFixed(2)),
              direction,
              tickSeq: currentSeq,
            };
          } else {
            if ((currentSeq + i) % 2 === 0 && Math.random() < 0.4) {
              if (cur.direction !== "flat") {
                next[s.id] = { ...cur, direction: "flat" };
              }
              continue;
            }
            const anchor = s.price;
            const deviation = (cur.price - anchor) / Math.max(anchor, 1e-9);
            const stepBps = (Math.random() - 0.5) * 0.0012 - deviation * 0.14;
            const snapped = snapToTick(Math.max(s.tickSize, cur.price * (1 + stepBps)), s.tickSize);
            const direction: TickDirection =
              snapped > cur.price ? "up" : snapped < cur.price ? "down" : "flat";
            const open24h = anchor / (1 + s.change24h / 100);
            const nextChange = open24h > 0 ? ((snapped - open24h) / open24h) * 100 : s.change24h;

            next[s.id] = {
              price: snapped,
              prevPrice: cur.price,
              change24h: Number(nextChange.toFixed(2)),
              direction,
              tickSeq: currentSeq,
            };
          }
        }

        return next;
      });

      setTickSeq(currentSeq);
    }, 1_900);

    return () => window.clearInterval(timer);
  }, []);

  const perps = useMemo<PerpMarket[]>(() => {
    return PERP_MARKETS.map((m) => {
      const t = ticks[m.id];
      if (!t) return m;
      const spreadRatio = m.indexPrice / Math.max(m.markPrice, 1e-9);
      return {
        ...m,
        markPrice: t.price,
        indexPrice: snapToTick(t.price * spreadRatio, m.tickSize),
        change24h: t.change24h,
        high24h: Math.max(m.high24h, t.price),
        low24h: Math.min(m.low24h, t.price),
      };
    });
  }, [ticks]);

  const spots = useMemo<SpotMarket[]>(() => {
    return SPOT_MARKETS.map((s) => {
      const t = ticks[s.id];
      if (!t) return s;
      return {
        ...s,
        price: t.price,
        change24h: t.change24h,
        high24h: Math.max(s.high24h, t.price),
        low24h: Math.min(s.low24h, t.price),
      };
    });
  }, [ticks]);

  const value = useMemo<LiveMarketContextValue>(
    () => ({
      perps,
      spots,
      ticks,
      tickSeq,
      getTick: (id: string) => ticks[id],
    }),
    [perps, spots, ticks, tickSeq],
  );

  return <LiveMarketContext.Provider value={value}>{children}</LiveMarketContext.Provider>;
}

export function useLiveMarkets() {
  return useContext(LiveMarketContext);
}

/**
 * Provides live micro-ticking orderbook depth, rolling recent trades with real wall-clock
 * timestamps, and a brief subtle tick-flash direction for any active Perp/Spot/DEX market.
 */
export function useLiveOrderbookAndTrades(params: {
  marketId: string;
  seed: number;
  price: number;
  tickSize: number;
  levels?: number;
}) {
  const { marketId, seed, price, tickSize, levels = 9 } = params;
  const { tickSeq, ticks } = useLiveMarkets();

  const [trades, setTrades] = useState<ShowcaseTrade[]>(() =>
    buildMockTrades(seed, price, tickSize, 18),
  );
  const [flash, setFlash] = useState<TickDirection>("flat");

  const priceRef = useRef(price);
  const prevPriceRef = useRef(price);
  const tickSizeRef = useRef(tickSize);
  priceRef.current = price;
  tickSizeRef.current = tickSize;

  // Reset initial trade tape cleanly when switching markets
  useEffect(() => {
    const base = buildMockTrades(seed, priceRef.current, tickSizeRef.current, 18);
    // Stamp initial rows with realistic recent client clock times
    const now = Date.now();
    const stamped = base.map((t, idx) => {
      const ts = new Date(now - idx * 3_200 - (idx % 3) * 850);
      return {
        ...t,
        id: `${marketId}-init-${idx}`,
        time: ts.toLocaleTimeString("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }),
      };
    });
    setTrades(stamped);
    setFlash("flat");
    prevPriceRef.current = priceRef.current;
  }, [marketId, seed]);

  // Brief subtle flash on price tick (clears automatically after 650ms)
  useEffect(() => {
    const prev = prevPriceRef.current;
    if (price !== prev) {
      const dir: TickDirection = price > prev ? "up" : "down";
      prevPriceRef.current = price;
      setFlash(dir);
      const t = window.setTimeout(() => setFlash("flat"), 650);
      return () => window.clearTimeout(t);
    }
  }, [price]);

  // Roll realistic fresh fills into the Trades tape every ~2.1s
  useEffect(() => {
    const interval = window.setInterval(() => {
      const mid = priceRef.current;
      const step = tickSizeRef.current;
      const side: "buy" | "sell" = Math.random() > 0.48 ? "buy" : "sell";
      const offsetTicks = Math.floor((Math.random() - 0.5) * 4);
      const fillPrice = snapToTick(Math.max(step, mid + offsetTicks * step), step);
      const scale =
        mid > 10_000 ? 0.16 : mid > 1_000 ? 2.2 : mid > 10 ? 28 : mid > 1 ? 380 : 4_200;
      const fillSize = (0.08 + Math.random() * 1.55) * scale;
      const nowStr = new Date().toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });

      const nextTrade: ShowcaseTrade = {
        id: `${marketId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        price: fillPrice,
        size: fillSize,
        side,
        time: nowStr,
      };
      setTrades((prev) => [nextTrade, ...prev].slice(0, 24));
    }, 2_100);

    return () => window.clearInterval(interval);
  }, [marketId]);

  const orderbook = useMemo<{
    asks: OrderbookLevel[];
    bids: OrderbookLevel[];
    spread: number;
    spreadPct: number;
  }>(
    () => buildMockOrderbook(seed, price, tickSize, levels, tickSeq),
    [seed, price, tickSize, levels, tickSeq],
  );

  const liveDirection = flash !== "flat" ? flash : ticks[marketId]?.direction ?? "flat";

  return { orderbook, trades, flash: liveDirection };
}
