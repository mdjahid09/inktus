"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ISubscription } from "@nktkas/hyperliquid";
import type {
  CandleSnapshotResponse,
  L2BookResponse,
  RecentTradesResponse,
} from "@nktkas/hyperliquid/api/info";
import {
  fetchHlAllPerpAssetCtxs,
  getHlDexForCoin,
  getHlInfoClient,
  getHlSubscriptionClient,
  getHlWebSocketTransport,
  parseHlPerpAssetCtx,
  TIMEFRAME_TO_HL_INTERVAL,
  type LiveHyperliquidAssetCtx,
  type PerpTimeframe,
} from "@/lib/hyperliquid";
import type { OrderbookLevel, ShowcaseTrade } from "@/lib/showcaseMarkets";

export interface LiveHyperliquidCandle {
  /** Candle open time in UTC Unix seconds (strictly ascending for lightweight-charts UTCTimestamp). */
  time: number;
  /** Candle open time in milliseconds. */
  timeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LiveHyperliquidOrderbook {
  asks: OrderbookLevel[];
  bids: OrderbookLevel[];
  spread: number;
  spreadPct: number;
  bestBid: number | null;
  bestAsk: number | null;
  midPrice: number | null;
}

export type HyperliquidConnectionStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface UseHyperliquidMarketResult {
  assetCtx: LiveHyperliquidAssetCtx | null;
  candles: LiveHyperliquidCandle[];
  latestCandle: LiveHyperliquidCandle | null;
  /** Increments only when a full historical candle snapshot loads (market/timeframe switch or retry). */
  candlesRevision: number;
  orderbook: LiveHyperliquidOrderbook;
  trades: ShowcaseTrade[];
  flash: "up" | "down" | "flat";
  isLoadingCtx: boolean;
  isLoadingCandles: boolean;
  isLoadingBook: boolean;
  wsConnected: boolean;
  connectionStatus: HyperliquidConnectionStatus;
  error: string | null;
  retry: () => void;
}

const MAX_CANDLES = 420;
const MAX_TRADES = 40;

const EMPTY_BOOK: LiveHyperliquidOrderbook = {
  asks: [],
  bids: [],
  spread: 0,
  spreadPct: 0,
  bestBid: null,
  bestAsk: null,
  midPrice: null,
};

function formatTradeTime(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function parseSingleCandle(c: {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}): LiveHyperliquidCandle | null {
  const timeMs = Number(c.t);
  const open = Number(c.o);
  const high = Number(c.h);
  const low = Number(c.l);
  const close = Number(c.c);
  const volume = Number(c.v);

  if (
    !Number.isFinite(timeMs) ||
    timeMs <= 0 ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    open <= 0 ||
    high <= 0 ||
    low <= 0 ||
    close <= 0
  ) {
    return null;
  }

  return {
    time: Math.floor(timeMs / 1000),
    timeMs,
    open,
    high: Math.max(high, open, close),
    low: Math.min(low, open, close),
    close,
    volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
  };
}

/** Deduplicates by UTC second and sorts strictly ascending (required by lightweight-charts). */
function normalizeCandles(raw: CandleSnapshotResponse): LiveHyperliquidCandle[] {
  const byTime = new Map<number, LiveHyperliquidCandle>();
  for (const item of raw) {
    const parsed = parseSingleCandle(item);
    if (parsed) byTime.set(parsed.time, parsed);
  }
  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  return sorted.length > MAX_CANDLES ? sorted.slice(-MAX_CANDLES) : sorted;
}

function upsertCandle(
  prev: LiveHyperliquidCandle[],
  next: LiveHyperliquidCandle,
): LiveHyperliquidCandle[] {
  if (prev.length === 0) return [next];
  const last = prev[prev.length - 1];
  if (next.time === last.time) {
    const updated = [...prev];
    updated[updated.length - 1] = next;
    return updated;
  }
  if (next.time > last.time) {
    const appended = [...prev, next];
    return appended.length > MAX_CANDLES ? appended.slice(-MAX_CANDLES) : appended;
  }
  // Older bar update (rare out-of-order WS tick): update in place without breaking sort
  const idx = prev.findIndex((c) => c.time === next.time);
  if (idx >= 0) {
    const updated = [...prev];
    updated[idx] = next;
    return updated;
  }
  return prev;
}

function mapL2Book(raw: L2BookResponse, depthLevels: number): LiveHyperliquidOrderbook {
  if (!raw || !Array.isArray(raw.levels) || raw.levels.length < 2) return EMPTY_BOOK;

  const [rawBids, rawAsks] = raw.levels;

  // Hyperliquid returns bids sorted highest -> lowest, asks sorted lowest -> highest
  const topBids = rawBids.slice(0, depthLevels);
  const topAsks = rawAsks.slice(0, depthLevels);

  let bidCum = 0;
  const bids: OrderbookLevel[] = [];
  for (const lvl of topBids) {
    const price = Number(lvl.px);
    const size = Number(lvl.sz);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size)) continue;
    bidCum += size;
    bids.push({ price, size, total: bidCum, depthPct: 0 });
  }

  let askCum = 0;
  const asksAscending: OrderbookLevel[] = [];
  for (const lvl of topAsks) {
    const price = Number(lvl.px);
    const size = Number(lvl.sz);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size)) continue;
    askCum += size;
    asksAscending.push({ price, size, total: askCum, depthPct: 0 });
  }

  const maxTotal = Math.max(bidCum, askCum, 1e-9);
  for (const b of bids) b.depthPct = Math.min(100, Math.max(6, (b.total / maxTotal) * 100));
  for (const a of asksAscending) {
    a.depthPct = Math.min(100, Math.max(6, (a.total / maxTotal) * 100));
  }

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
    .slice(0, MAX_TRADES)
    .map(
      (t): ShowcaseTrade => ({
        id: `${t.tid}-${t.time}`,
        price: Number(t.px),
        size: Number(t.sz),
        side: t.side === "B" ? "buy" : "sell",
        time: formatTradeTime(t.time),
      }),
    )
    .filter((t) => Number.isFinite(t.price) && t.price > 0 && Number.isFinite(t.size));
}

/**
 * Real-time Hyperliquid L1 perpetuals market data hook powered directly by
 * `https://api.hyperliquid.xyz/info` and `wss://api.hyperliquid.xyz/ws`:
 * - Live mark/oracle price, 24h change, funding rate, open interest, and 24h volume (`metaAndAssetCtxs` + `activeAssetCtx` WS)
 * - Live L2 orderbook (`l2Book` REST + WS)
 * - Live recent trades (`recentTrades` REST + `trades` WS)
 * - Live OHLCV candles (`candleSnapshot` REST + `candle` WS)
 * Never falls back to mock or hardcoded prices.
 */
export function useHyperliquidMarket(
  coin: string | null,
  timeframe: PerpTimeframe,
  levels = 9,
): UseHyperliquidMarketResult {
  const [assetCtx, setAssetCtx] = useState<LiveHyperliquidAssetCtx | null>(null);
  const [candles, setCandles] = useState<LiveHyperliquidCandle[]>([]);
  const [latestCandle, setLatestCandle] = useState<LiveHyperliquidCandle | null>(null);
  const [candlesRevision, setCandlesRevision] = useState<number>(0);
  const [orderbook, setOrderbook] = useState<LiveHyperliquidOrderbook>(EMPTY_BOOK);
  const [trades, setTrades] = useState<ShowcaseTrade[]>([]);
  const [flash, setFlash] = useState<"up" | "down" | "flat">("flat");
  const [isLoadingCtx, setIsLoadingCtx] = useState<boolean>(true);
  const [isLoadingCandles, setIsLoadingCandles] = useState<boolean>(true);
  const [isLoadingBook, setIsLoadingBook] = useState<boolean>(true);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [wsReconnecting, setWsReconnecting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const prevPriceRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const hasEverConnectedRef = useRef<boolean>(false);

  const retry = useCallback(() => {
    setError(null);
    setRetryNonce((n) => n + 1);
  }, []);

  const applyPriceFlash = useCallback((nextPrice: number | null) => {
    if (nextPrice === null || !Number.isFinite(nextPrice)) return;
    const prev = prevPriceRef.current;
    prevPriceRef.current = nextPrice;
    if (prev !== null && nextPrice !== prev) {
      setFlash(nextPrice > prev ? "up" : "down");
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlash("flat"), 650);
    }
  }, []);

  // Track real WebSocket socket open/close/error transitions
  useEffect(() => {
    const transport = getHlWebSocketTransport();
    if (!transport) return;
    const sock = transport.socket;

    const handleOpen = () => {
      hasEverConnectedRef.current = true;
      setWsConnected(true);
      setWsReconnecting(false);
    };
    const handleClose = () => {
      setWsConnected(false);
      if (hasEverConnectedRef.current) {
        setWsReconnecting(true);
      }
    };
    const handleError = () => {
      setWsConnected(false);
      if (hasEverConnectedRef.current) {
        setWsReconnecting(true);
      }
    };

    if (sock.readyState === 1) {
      handleOpen();
    }

    sock.addEventListener("open", handleOpen);
    sock.addEventListener("close", handleClose);
    sock.addEventListener("error", handleError);

    return () => {
      sock.removeEventListener("open", handleOpen);
      sock.removeEventListener("close", handleClose);
      sock.removeEventListener("error", handleError);
    };
  }, []);

  // 1. Live Asset Context + L2 Orderbook + Recent Trades (REST snapshot + WS streams + resilient REST fallback)
  useEffect(() => {
    if (!coin) {
      setAssetCtx(null);
      setOrderbook(EMPTY_BOOK);
      setTrades([]);
      setIsLoadingCtx(false);
      setIsLoadingBook(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    let ctxSub: ISubscription | null = null;
    let bookSub: ISubscription | null = null;
    let tradesSub: ISubscription | null = null;
    let pollTimer: number | null = null;

    prevPriceRef.current = null;
    setFlash("flat");
    setAssetCtx(null);
    setOrderbook(EMPTY_BOOK);
    setTrades([]);
    setIsLoadingCtx(true);
    setIsLoadingBook(true);
    setError(null);

    const info = getHlInfoClient();
    const dex = getHlDexForCoin(coin);

    const loadCtxSnapshot = async (): Promise<boolean> => {
      try {
        const [meta, ctxs] = await info.metaAndAssetCtxs(
          dex ? { dex } : undefined,
          controller.signal,
        );
        if (cancelled) return false;
        const idx = meta.universe.findIndex((u) => u.name === coin);
        if (idx >= 0 && ctxs[idx]) {
          const parsed = parseHlPerpAssetCtx(coin, ctxs[idx]);
          if (parsed) {
            setAssetCtx(parsed);
            applyPriceFlash(parsed.markPx);
            return true;
          }
        }
        return false;
      } catch {
        return false;
      } finally {
        if (!cancelled) setIsLoadingCtx(false);
      }
    };

    const loadBookAndTrades = async (): Promise<boolean> => {
      try {
        const [bookRes, tradesRes] = await Promise.allSettled([
          info.l2Book({ coin }, controller.signal),
          info.recentTrades({ coin }, controller.signal),
        ]);
        if (cancelled) return false;
        let ok = false;
        if (bookRes.status === "fulfilled" && bookRes.value) {
          const parsed = mapL2Book(bookRes.value, levels);
          setOrderbook(parsed);
          applyPriceFlash(parsed.midPrice);
          ok = true;
        }
        if (tradesRes.status === "fulfilled" && Array.isArray(tradesRes.value)) {
          setTrades(mapTrades(tradesRes.value));
          ok = true;
        }
        return ok;
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to reach Hyperliquid L1.");
        }
        return false;
      } finally {
        if (!cancelled) setIsLoadingBook(false);
      }
    };

    void Promise.all([loadCtxSnapshot(), loadBookAndTrades()]).then(([ctxOk, bookOk]) => {
      if (!cancelled && !ctxOk && !bookOk) {
        setError("Unable to reach Hyperliquid L1 market feeds.");
      }
    });

    const startRestFallback = () => {
      if (cancelled || pollTimer !== null) return;
      pollTimer = window.setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        void loadCtxSnapshot();
        void loadBookAndTrades();
      }, 3_000);
    };

    const subClient = getHlSubscriptionClient();
    if (subClient) {
      void Promise.allSettled([
        subClient.activeAssetCtx({ coin }, (event) => {
          if (cancelled || !event?.ctx) return;
          const parsed = parseHlPerpAssetCtx(coin, event.ctx);
          if (parsed) {
            setAssetCtx(parsed);
            applyPriceFlash(parsed.markPx);
            setIsLoadingCtx(false);
            setWsConnected(true);
            setWsReconnecting(false);
            setError(null);
          }
        }),
        subClient.l2Book({ coin }, (event) => {
          if (cancelled) return;
          const parsed = mapL2Book(event, levels);
          setOrderbook(parsed);
          applyPriceFlash(parsed.midPrice);
          setIsLoadingBook(false);
          setWsConnected(true);
          setWsReconnecting(false);
          setError(null);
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
              if (merged.length >= MAX_TRADES) break;
            }
            return merged;
          });
          setWsConnected(true);
          setWsReconnecting(false);
        }),
      ]).then(([ctxRes, bookRes, tradesRes]) => {
        if (cancelled) {
          if (ctxRes.status === "fulfilled") void ctxRes.value.unsubscribe().catch(() => {});
          if (bookRes.status === "fulfilled") void bookRes.value.unsubscribe().catch(() => {});
          if (tradesRes.status === "fulfilled") void tradesRes.value.unsubscribe().catch(() => {});
          return;
        }
        if (ctxRes.status === "fulfilled") ctxSub = ctxRes.value;
        if (bookRes.status === "fulfilled") bookSub = bookRes.value;
        if (tradesRes.status === "fulfilled") tradesSub = tradesRes.value;

        // If any channel failed to subscribe (e.g. WS blocked or HIP-3 ctx unsupported), keep REST fresh
        if (ctxRes.status === "rejected" || bookRes.status === "rejected") {
          startRestFallback();
        }
      });
    } else {
      startRestFallback();
    }

    return () => {
      cancelled = true;
      controller.abort();
      if (ctxSub) void ctxSub.unsubscribe().catch(() => {});
      if (bookSub) void bookSub.unsubscribe().catch(() => {});
      if (tradesSub) void tradesSub.unsubscribe().catch(() => {});
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, [coin, levels, retryNonce, applyPriceFlash]);

  // 2. Live OHLCV Candles (REST `candleSnapshot` history + WS `candle` real-time bar updates)
  useEffect(() => {
    if (!coin) {
      setCandles([]);
      setLatestCandle(null);
      setIsLoadingCandles(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    let candleSub: ISubscription | null = null;
    let candlePollTimer: number | null = null;

    const { interval, lookbackMs } = TIMEFRAME_TO_HL_INTERVAL[timeframe];

    setCandles([]);
    setLatestCandle(null);
    setIsLoadingCandles(true);

    const info = getHlInfoClient();

    const loadCandleSnapshot = async (isInitial: boolean) => {
      const endTime = Date.now();
      const startTime = Math.max(0, endTime - lookbackMs);
      try {
        const raw = await info.candleSnapshot(
          { coin, interval, startTime, endTime },
          controller.signal,
        );
        if (cancelled) return;
        const normalized = normalizeCandles(raw);
        setCandles((prev) => {
          if (isInitial || prev.length === 0) return normalized;
          // Merge fresh REST candles cleanly
          let next = prev;
          for (const bar of normalized) {
            next = upsertCandle(next, bar);
          }
          return next;
        });
        if (normalized.length > 0) {
          setLatestCandle(normalized[normalized.length - 1]);
          if (isInitial) {
            setCandlesRevision((rev) => rev + 1);
          }
        }
      } catch (err) {
        if (!cancelled && isInitial) {
          setCandles([]);
          setLatestCandle(null);
          setError((prev) => prev ?? (err instanceof Error ? err.message : "Failed to load candles."));
        }
      } finally {
        if (!cancelled && isInitial) {
          setIsLoadingCandles(false);
        }
      }
    };

    void loadCandleSnapshot(true);

    const subClient = getHlSubscriptionClient();
    if (subClient) {
      void subClient
        .candle({ coin, interval }, (ev) => {
          if (cancelled) return;
          const parsed = parseSingleCandle(ev);
          if (!parsed) return;
          setCandles((prev) => upsertCandle(prev, parsed));
          setLatestCandle(parsed);
          setWsConnected(true);
          setWsReconnecting(false);
        })
        .then((sub) => {
          if (cancelled) {
            void sub.unsubscribe().catch(() => {});
            return;
          }
          candleSub = sub;
        })
        .catch(() => {
          // If WS candle stream fails, poll latest candles every 5s
          if (!cancelled && candlePollTimer === null) {
            candlePollTimer = window.setInterval(() => {
              if (typeof document !== "undefined" && document.hidden) return;
              void loadCandleSnapshot(false);
            }, 5_000);
          }
        });
    } else {
      candlePollTimer = window.setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        void loadCandleSnapshot(false);
      }, 5_000);
    }

    return () => {
      cancelled = true;
      controller.abort();
      if (candleSub) void candleSub.unsubscribe().catch(() => {});
      if (candlePollTimer !== null) window.clearInterval(candlePollTimer);
    };
  }, [coin, timeframe, retryNonce]);

  const hasLiveData = Boolean(assetCtx || orderbook.midPrice !== null || candles.length > 0);
  const connectionStatus: HyperliquidConnectionStatus = useMemo(() => {
    if (wsConnected) return "live";
    if (wsReconnecting) return "reconnecting";
    if (isLoadingCtx || isLoadingBook || isLoadingCandles) return "connecting";
    if (hasLiveData) return "reconnecting";
    return "offline";
  }, [
    wsConnected,
    wsReconnecting,
    isLoadingCtx,
    isLoadingBook,
    isLoadingCandles,
    hasLiveData,
  ]);

  return useMemo(
    () => ({
      assetCtx,
      candles,
      latestCandle,
      candlesRevision,
      orderbook,
      trades,
      flash,
      isLoadingCtx,
      isLoadingCandles,
      isLoadingBook,
      wsConnected,
      connectionStatus,
      error,
      retry,
    }),
    [
      assetCtx,
      candles,
      latestCandle,
      candlesRevision,
      orderbook,
      trades,
      flash,
      isLoadingCtx,
      isLoadingCandles,
      isLoadingBook,
      wsConnected,
      connectionStatus,
      error,
      retry,
    ],
  );
}

/**
 * Live Hyperliquid perpetuals universe feed (`metaAndAssetCtxs` REST + `allMids` WS)
 * used to hydrate the `/perp` market selector dropdown and cross-market PnL mark prices
 * directly from Hyperliquid L1 with zero static fallback prices.
 */
export function useHyperliquidPerpUniverse() {
  const [ctxsByCoin, setCtxsByCoin] = useState<Record<string, LiveHyperliquidAssetCtx>>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let midsSub: ISubscription | null = null;

    const loadAll = async () => {
      try {
        const data = await fetchHlAllPerpAssetCtxs(controller.signal);
        if (cancelled) return;
        if (Object.keys(data).length > 0) {
          setCtxsByCoin(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load Hyperliquid markets.");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void loadAll();

    // Refresh full metaAndAssetCtxs (funding, OI, 24h volume, xyz equities) every 15s while visible
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadAll();
    }, 15_000);

    // Stream live allMids over WS so dropdown mark prices tick in real time
    const subClient = getHlSubscriptionClient();
    if (subClient) {
      void subClient
        .allMids((event) => {
          if (cancelled || !event?.mids) return;
          const mids = event.mids;
          const now = Date.now();
          setCtxsByCoin((prev) => {
            let changed = false;
            const next: Record<string, LiveHyperliquidAssetCtx> = { ...prev };
            for (const [coinName, rawMid] of Object.entries(mids)) {
              const existing = prev[coinName];
              if (!existing) continue;
              const mid = Number(rawMid);
              if (!Number.isFinite(mid) || mid <= 0 || mid === existing.markPx) continue;
              const change24h =
                existing.prevDayPx && existing.prevDayPx > 0
                  ? ((mid - existing.prevDayPx) / existing.prevDayPx) * 100
                  : existing.change24h;
              next[coinName] = {
                ...existing,
                markPx: mid,
                midPx: mid,
                change24h,
                updatedAt: now,
              };
              changed = true;
            }
            return changed ? next : prev;
          });
        })
        .then((sub) => {
          if (cancelled) {
            void sub.unsubscribe().catch(() => {});
            return;
          }
          midsSub = sub;
        })
        .catch(() => {
          // 15s REST refresh keeps markets updated
        });
    }

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(interval);
      if (midsSub) void midsSub.unsubscribe().catch(() => {});
    };
  }, []);

  return useMemo(
    () => ({
      ctxsByCoin,
      isLoading,
      error,
    }),
    [ctxsByCoin, isLoading, error],
  );
}
