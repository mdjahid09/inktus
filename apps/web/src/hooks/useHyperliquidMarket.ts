"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ISubscription } from "@nktkas/hyperliquid";
import type { CandleSnapshotResponse, L2BookResponse, RecentTradesResponse } from "@nktkas/hyperliquid/api/info";
import {
  getHlInfoClient,
  getHlSubscriptionClient,
  TIMEFRAME_TO_HL_INTERVAL,
} from "@/lib/hyperliquid";
import type {
  MarketTimeframe,
  OrderbookLevel,
  ShowcaseCandle,
  ShowcaseTrade,
} from "@/lib/showcaseMarkets";

export interface LiveHyperliquidOrderbook {
  asks: OrderbookLevel[];
  bids: OrderbookLevel[];
  spread: number;
  spreadPct: number;
  bestBid: number | null;
  bestAsk: number | null;
  midPrice: number | null;
}

export interface UseHyperliquidMarketResult {
  candles: ShowcaseCandle[];
  orderbook: LiveHyperliquidOrderbook;
  trades: ShowcaseTrade[];
  flash: "up" | "down" | "flat";
  isLoadingCandles: boolean;
  isLoadingBook: boolean;
  wsConnected: boolean;
  error: string | null;
}

const EMPTY_BOOK: LiveHyperliquidOrderbook = {
  asks: [],
  bids: [],
  spread: 0,
  spreadPct: 0,
  bestBid: null,
  bestAsk: null,
  midPrice: null,
};

function formatCandleLabel(tsMs: number, timeframe: MarketTimeframe): string {
  const d = new Date(tsMs);
  if (timeframe === "1D") {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  if (timeframe === "4H") {
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:00`;
  }
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatTradeTime(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function mapRawCandles(
  raw: CandleSnapshotResponse,
  timeframe: MarketTimeframe,
): ShowcaseCandle[] {
  return raw.slice(-60).map((c, idx) => ({
    index: idx,
    label: formatCandleLabel(c.t, timeframe),
    open: Number(c.o),
    high: Number(c.h),
    low: Number(c.l),
    close: Number(c.c),
    volume: Number(c.v),
  }));
}

function mapL2Book(raw: L2BookResponse, depthLevels: number): LiveHyperliquidOrderbook {
  if (!raw || !Array.isArray(raw.levels) || raw.levels.length < 2) return EMPTY_BOOK;

  const [rawBids, rawAsks] = raw.levels;

  // Hyperliquid returns bids sorted highest -> lowest, asks sorted lowest -> highest
  const topBids = rawBids.slice(0, depthLevels);
  const topAsks = rawAsks.slice(0, depthLevels);

  let bidCum = 0;
  const bids: OrderbookLevel[] = topBids.map((lvl) => {
    const price = Number(lvl.px);
    const size = Number(lvl.sz);
    bidCum += size;
    return { price, size, total: bidCum, depthPct: 0 };
  });

  let askCum = 0;
  const asksAscending: OrderbookLevel[] = topAsks.map((lvl) => {
    const price = Number(lvl.px);
    const size = Number(lvl.sz);
    askCum += size;
    return { price, size, total: askCum, depthPct: 0 };
  });

  const maxTotal = Math.max(bidCum, askCum, 1e-9);
  for (const b of bids) b.depthPct = Math.min(100, Math.max(6, (b.total / maxTotal) * 100));
  for (const a of asksAscending) a.depthPct = Math.min(100, Math.max(6, (a.total / maxTotal) * 100));

  // Display asks highest -> lowest above the mid-spread bar
  const asks = asksAscending.reverse();
  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[asks.length - 1]?.price ?? null;
  const midPrice =
    bestBid !== null && bestAsk !== null
      ? (bestBid + bestAsk) / 2
      : bestBid ?? bestAsk ?? null;
  const spread = bestBid !== null && bestAsk !== null ? Math.max(0, bestAsk - bestBid) : 0;
  const spreadPct = midPrice && midPrice > 0 ? (spread / midPrice) * 100 : 0;

  return { asks, bids, spread, spreadPct, bestBid, bestAsk, midPrice };
}

function mapTrades(raw: RecentTradesResponse): ShowcaseTrade[] {
  return [...raw]
    .sort((a, b) => b.time - a.time)
    .slice(0, 30)
    .map((t) => ({
      id: `${t.tid}-${t.time}`,
      price: Number(t.px),
      size: Number(t.sz),
      side: t.side === "B" ? "buy" : "sell",
      time: formatTradeTime(t.time),
    }));
}

/**
 * Live Hyperliquid market data hook (REST snapshot + WebSocket subscriptions)
 * for L2 orderbook, recent trades, and OHLCV candles.
 */
export function useHyperliquidMarket(
  coin: string | null,
  timeframe: MarketTimeframe,
  levels = 9,
): UseHyperliquidMarketResult {
  const [candles, setCandles] = useState<ShowcaseCandle[]>([]);
  const [orderbook, setOrderbook] = useState<LiveHyperliquidOrderbook>(EMPTY_BOOK);
  const [trades, setTrades] = useState<ShowcaseTrade[]>([]);
  const [flash, setFlash] = useState<"up" | "down" | "flat">("flat");
  const [isLoadingCandles, setIsLoadingCandles] = useState<boolean>(true);
  const [isLoadingBook, setIsLoadingBook] = useState<boolean>(true);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const prevMidRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const candleTimestampsRef = useRef<number[]>([]);

  const applyMidFlash = (nextMid: number | null) => {
    if (nextMid === null || !Number.isFinite(nextMid)) return;
    const prev = prevMidRef.current;
    prevMidRef.current = nextMid;
    if (prev !== null && nextMid !== prev) {
      setFlash(nextMid > prev ? "up" : "down");
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlash("flat"), 650);
    }
  };

  // 1. Live L2 orderbook + recent trades (REST initial snapshot + WS stream + REST fallback)
  useEffect(() => {
    if (!coin) {
      setOrderbook(EMPTY_BOOK);
      setTrades([]);
      setIsLoadingBook(false);
      return;
    }

    let cancelled = false;
    let bookSub: ISubscription | null = null;
    let tradesSub: ISubscription | null = null;
    let pollTimer: number | null = null;

    prevMidRef.current = null;
    setFlash("flat");
    setOrderbook(EMPTY_BOOK);
    setTrades([]);
    setIsLoadingBook(true);
    setWsConnected(false);
    setError(null);

    const info = getHlInfoClient();

    const loadSnapshot = async () => {
      try {
        const [bookRes, tradesRes] = await Promise.allSettled([
          info.l2Book({ coin }),
          info.recentTrades({ coin }),
        ]);
        if (cancelled) return;
        if (bookRes.status === "fulfilled" && bookRes.value) {
          const parsed = mapL2Book(bookRes.value, levels);
          setOrderbook(parsed);
          applyMidFlash(parsed.midPrice);
        }
        if (tradesRes.status === "fulfilled" && Array.isArray(tradesRes.value)) {
          setTrades(mapTrades(tradesRes.value));
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to fetch Hyperliquid book.");
        }
      } finally {
        if (!cancelled) setIsLoadingBook(false);
      }
    };

    void loadSnapshot();

    const subClient = getHlSubscriptionClient();
    const startRestFallback = () => {
      if (cancelled || pollTimer !== null) return;
      pollTimer = window.setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        void loadSnapshot();
      }, 3_000);
    };

    if (subClient) {
      void Promise.all([
        subClient.l2Book({ coin }, (event) => {
          if (cancelled) return;
          const parsed = mapL2Book(event, levels);
          setOrderbook(parsed);
          applyMidFlash(parsed.midPrice);
          setIsLoadingBook(false);
          setWsConnected(true);
        }),
        subClient.trades({ coin }, (incoming) => {
          if (cancelled || !Array.isArray(incoming) || incoming.length === 0) return;
          const nextRows = mapTrades(incoming);
          setTrades((prev) => {
            const seen = new Set<string>();
            const merged: ShowcaseTrade[] = [];
            for (const row of [...nextRows, ...prev]) {
              if (seen.has(row.id)) continue;
              seen.add(row.id);
              merged.push(row);
              if (merged.length >= 30) break;
            }
            return merged;
          });
          setWsConnected(true);
        }),
      ])
        .then(([bSub, tSub]) => {
          if (cancelled) {
            void bSub.unsubscribe().catch(() => {});
            void tSub.unsubscribe().catch(() => {});
            return;
          }
          bookSub = bSub;
          tradesSub = tSub;
          setWsConnected(true);
        })
        .catch(() => {
          startRestFallback();
        });
    } else {
      startRestFallback();
    }

    return () => {
      cancelled = true;
      if (bookSub) void bookSub.unsubscribe().catch(() => {});
      if (tradesSub) void tradesSub.unsubscribe().catch(() => {});
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, [coin, levels]);

  // 2. Live OHLCV candles (REST snapshot + WS live candle updates)
  useEffect(() => {
    if (!coin) {
      setCandles([]);
      setIsLoadingCandles(false);
      return;
    }

    let cancelled = false;
    let candleSub: ISubscription | null = null;
    const { interval, lookbackMs } = TIMEFRAME_TO_HL_INTERVAL[timeframe];

    setCandles([]);
    candleTimestampsRef.current = [];
    setIsLoadingCandles(true);

    const info = getHlInfoClient();
    const startTime = Date.now() - lookbackMs;

    void info
      .candleSnapshot({ coin, interval, startTime })
      .then((raw) => {
        if (cancelled) return;
        const sliced = raw.slice(-60);
        candleTimestampsRef.current = sliced.map((c) => c.t);
        setCandles(mapRawCandles(sliced, timeframe));
      })
      .catch(() => {
        if (!cancelled) setCandles([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCandles(false);
      });

    const subClient = getHlSubscriptionClient();
    if (subClient) {
      void subClient
        .candle({ coin, interval }, (ev) => {
          if (cancelled) return;
          const nextCandle: ShowcaseCandle = {
            index: 0,
            label: formatCandleLabel(ev.t, timeframe),
            open: Number(ev.o),
            high: Number(ev.h),
            low: Number(ev.l),
            close: Number(ev.c),
            volume: Number(ev.v),
          };
          setCandles((prev) => {
            const timestamps = candleTimestampsRef.current;
            const existingIdx = timestamps.indexOf(ev.t);
            if (existingIdx >= 0 && existingIdx < prev.length) {
              const updated = [...prev];
              updated[existingIdx] = { ...nextCandle, index: existingIdx };
              return updated;
            }
            const nextTimestamps = [...timestamps, ev.t].slice(-60);
            candleTimestampsRef.current = nextTimestamps;
            const appended = [...prev, nextCandle].slice(-60);
            return appended.map((c, idx) => ({ ...c, index: idx }));
          });
        })
        .then((sub) => {
          if (cancelled) {
            void sub.unsubscribe().catch(() => {});
            return;
          }
          candleSub = sub;
        })
        .catch(() => {
          // snapshot still rendered cleanly
        });
    }

    return () => {
      cancelled = true;
      if (candleSub) void candleSub.unsubscribe().catch(() => {});
    };
  }, [coin, timeframe]);

  return useMemo(
    () => ({
      candles,
      orderbook,
      trades,
      flash,
      isLoadingCandles,
      isLoadingBook,
      wsConnected,
      error,
    }),
    [candles, orderbook, trades, flash, isLoadingCandles, isLoadingBook, wsConnected, error],
  );
}
