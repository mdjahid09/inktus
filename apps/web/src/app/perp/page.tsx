"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PairLogo } from "@/components/PairLogo";
import { useLiveMarkets, useLiveOrderbookAndTrades } from "@/components/LiveMarketProvider";
import { ShowcaseMarketChart } from "@/components/ShowcaseMarketChart";
import {
  buildMockCandles,
  fmtCompactUsd,
  fmtPrice,
  PERP_MARKETS,
  type MarketTimeframe,
  type PerpMarket,
} from "@/lib/showcaseMarkets";

interface PerpPosition {
  id: string;
  marketId: string;
  pair: string;
  side: "long" | "short";
  marginMode: "cross" | "isolated";
  leverage: number;
  sizeBase: number;
  entryPrice: number;
  markPrice: number;
  liqPrice: number;
  marginUsd: number;
}

interface PerpOrder {
  id: string;
  pair: string;
  side: "long" | "short";
  type: "limit" | "market";
  leverage: number;
  price: number;
  sizeBase: number;
  marginUsd: number;
  status: "Open" | "Filled" | "Cancelled";
  time: string;
}

const LEVERAGE_PRESETS = [1, 5, 10, 25, 50] as const;

export default function PerpPage() {
  const [marketId, setMarketId] = useState<string>(PERP_MARKETS[0].id);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [pairSearch, setPairSearch] = useState("");
  const [timeframe, setTimeframe] = useState<MarketTimeframe>("15m");
  const [bookTab, setBookTab] = useState<"book" | "trades">("book");
  const [bottomTab, setBottomTab] = useState<"positions" | "orders" | "history">("positions");

  const [side, setSide] = useState<"long" | "short">("long");
  const [marginMode, setMarginMode] = useState<"cross" | "isolated">("cross");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [leverage, setLeverage] = useState<number>(10);
  const [limitPriceInput, setLimitPriceInput] = useState<string>("");
  const [marginInput, setMarginInput] = useState<string>("500");
  const [tpInput, setTpInput] = useState<string>("");
  const [slInput, setSlInput] = useState<string>("");
  const [showTpSl, setShowTpSl] = useState(false);

  const [collateralUsd, setCollateralUsd] = useState<number>(24_850.0);
  const [positions, setPositions] = useState<PerpPosition[]>([]);
  const [openOrders, setOpenOrders] = useState<PerpOrder[]>([]);
  const [history, setHistory] = useState<PerpOrder[]>([]);
  const [fundingCountdown, setFundingCountdown] = useState<string>("00:41:28");

  const pairMenuRef = useRef<HTMLDivElement>(null);
  const lastSeededMarketRef = useRef<string | null>(null);
  const { perps, status: feedStatus, isLoading: pricesLoading } = useLiveMarkets();

  const market: PerpMarket = useMemo(
    () => perps.find((m) => m.id === marketId) ?? perps[0],
    [perps, marketId],
  );

  const liveMarkById = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of perps) {
      if (p.markPrice !== null) map.set(p.id, p.markPrice);
    }
    return map;
  }, [perps]);

  const latestMaxLevRef = useRef(market.maxLeverage);
  latestMaxLevRef.current = market.maxLeverage;

  // Honor `?market=<id|pair|base>` deep-links (e.g. ?market=HYPE-USDC, ?market=ZEC-USDC, ?market=eth-perp)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const requested = new URLSearchParams(window.location.search).get("market");
    if (!requested) return;
    const key = requested.trim().toLowerCase();
    const strippedKey = key.replace(/-(perp|usdc)$/, "");
    const found = PERP_MARKETS.find(
      (m) =>
        m.id.toLowerCase() === key ||
        m.pair.toLowerCase() === key ||
        m.base.toLowerCase() === key ||
        m.priceKey.toLowerCase() === strippedKey,
    );
    if (found) setMarketId(found.id);
  }, []);

  // Clamp leverage on market switch
  useEffect(() => {
    lastSeededMarketRef.current = null;
    setLimitPriceInput("");
    setLeverage((prev) => Math.min(prev, latestMaxLevRef.current));
  }, [market.id]);

  // Seed limit price input once the first real live mark price arrives for this market
  useEffect(() => {
    if (market.markPrice !== null && lastSeededMarketRef.current !== market.id) {
      lastSeededMarketRef.current = market.id;
      setLimitPriceInput(market.markPrice.toFixed(market.priceDecimals));
    }
  }, [market.id, market.markPrice, market.priceDecimals]);

  // Smooth client-side funding countdown timer (avoids SSR mismatch)
  useEffect(() => {
    let remaining = 41 * 60 + 28;
    const id = setInterval(() => {
      remaining = remaining > 0 ? remaining - 1 : 3600;
      const h = String(Math.floor(remaining / 3600)).padStart(2, "0");
      const m = String(Math.floor((remaining % 3600) / 60)).padStart(2, "0");
      const s = String(remaining % 60).padStart(2, "0");
      setFundingCountdown(`${h}:${m}:${s}`);
    }, 1_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!pairMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pairMenuRef.current && !pairMenuRef.current.contains(e.target as Node)) {
        setPairMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPairMenuOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pairMenuOpen]);

  const candles = useMemo(
    () => buildMockCandles(market.seed, market.markPrice, market.change24h, timeframe),
    [market.seed, market.markPrice, market.change24h, timeframe],
  );
  const { orderbook, trades: recentTrades, flash } = useLiveOrderbookAndTrades({
    marketId: market.id,
    seed: market.seed,
    price: market.markPrice,
    tickSize: market.tickSize,
    levels: 9,
  });

  const filteredPerpMarkets = useMemo(() => {
    const q = pairSearch.trim().toLowerCase();
    if (!q) return perps;
    return perps.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [perps, pairSearch]);

  const entryPrice =
    orderType === "market" ? (market.markPrice ?? 0) : Math.max(0, Number(limitPriceInput) || 0);
  const parsedMargin = Math.max(0, Number(marginInput) || 0);
  const notionalUsd = parsedMargin * leverage;
  const sizeBase = entryPrice > 0 ? notionalUsd / entryPrice : 0;
  const estFeeUsd = notionalUsd * 0.00035; // 3.5 bps perp taker fee

  const parsedTp = Number(tpInput) || 0;
  const parsedSl = Number(slInput) || 0;
  const estTpPnl =
    parsedTp > 0 && sizeBase > 0 && entryPrice > 0
      ? side === "long"
        ? (parsedTp - entryPrice) * sizeBase
        : (entryPrice - parsedTp) * sizeBase
      : null;
  const estSlPnl =
    parsedSl > 0 && sizeBase > 0 && entryPrice > 0
      ? side === "long"
        ? (parsedSl - entryPrice) * sizeBase
        : (entryPrice - parsedSl) * sizeBase
      : null;

  // Approximate isolated/cross liquidation price (with 0.5% maintenance margin buffer)
  const estLiqPrice = useMemo(() => {
    if (entryPrice <= 0 || leverage <= 0) return 0;
    const maint = 0.005;
    const delta = 1 / leverage - maint;
    if (side === "long") return Math.max(0, entryPrice * (1 - Math.max(0.01, delta)));
    return entryPrice * (1 + Math.max(0.01, delta));
  }, [entryPrice, leverage, side]);

  const handleSizeUsdChange = (rawNotional: string) => {
    const clean = rawNotional.replace(/[^0-9.]/g, "");
    const n = Number(clean);
    if (!clean) {
      setMarginInput("");
      return;
    }
    if (Number.isFinite(n) && leverage > 0) {
      setMarginInput((n / leverage).toFixed(2));
    }
  };

  const applyMarginPct = (pct: 10 | 25 | 50 | 100) => {
    setMarginInput(((collateralUsd * pct) / 100).toFixed(2));
  };

  const handleOpenPosition = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedMargin <= 0 || entryPrice <= 0) {
      toast.error("Enter a valid margin and price.");
      return;
    }
    if (parsedMargin > collateralUsd) {
      toast.error("Margin exceeds available collateral.");
      return;
    }

    const nowStr = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

    if (orderType === "market") {
      if (market.markPrice === null) {
        toast.error("Waiting for live mark price before executing market order.");
        return;
      }
      const pos: PerpPosition = {
        id: `pos-${Date.now().toString().slice(-5)}`,
        marketId: market.id,
        pair: market.pair,
        side,
        marginMode,
        leverage,
        sizeBase,
        entryPrice,
        markPrice: market.markPrice,
        liqPrice: estLiqPrice,
        marginUsd: parsedMargin,
      };
      setPositions((prev) => [pos, ...prev]);
      setCollateralUsd((c) => Math.max(0, c - parsedMargin));
      setHistory((prev) => [
        {
          id: `ph-${Date.now().toString().slice(-5)}`,
          pair: market.pair,
          side,
          type: "market",
          leverage,
          price: entryPrice,
          sizeBase,
          marginUsd: parsedMargin,
          status: "Filled",
          time: nowStr,
        },
        ...prev,
      ]);
      setBottomTab("positions");
      toast.success(
        `Opened ${side.toUpperCase()} ${leverage}x ${market.pair} (${fmtCompactUsd(notionalUsd)})`,
      );
    } else {
      const ord: PerpOrder = {
        id: `po-${Date.now().toString().slice(-5)}`,
        pair: market.pair,
        side,
        type: "limit",
        leverage,
        price: entryPrice,
        sizeBase,
        marginUsd: parsedMargin,
        status: "Open",
        time: nowStr,
      };
      setOpenOrders((prev) => [ord, ...prev]);
      setBottomTab("orders");
      toast.success(
        `Placed ${side.toUpperCase()} ${leverage}x limit on ${market.pair} @ $${fmtPrice(entryPrice, market.priceDecimals)}`,
      );
    }
  };

  const closePosition = (pos: PerpPosition) => {
    const liveMark = liveMarkById.get(pos.marketId) ?? pos.markPrice;
    const pnl =
      pos.side === "long"
        ? (liveMark - pos.entryPrice) * pos.sizeBase
        : (pos.entryPrice - liveMark) * pos.sizeBase;
    setPositions((prev) => prev.filter((p) => p.id !== pos.id));
    setCollateralUsd((c) => Math.max(0, c + pos.marginUsd + pnl));
    setHistory((prev) => [
      {
        id: `close-${Date.now().toString().slice(-5)}`,
        pair: pos.pair,
        side: pos.side === "long" ? "short" : "long",
        type: "market",
        leverage: pos.leverage,
        price: liveMark,
        sizeBase: pos.sizeBase,
        marginUsd: pos.marginUsd,
        status: "Filled",
        time: new Date().toLocaleTimeString("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }),
      },
      ...prev,
    ]);
    toast.success(
      `Closed ${pos.pair} (${pnl >= 0 ? "+" : "-"}$${fmtPrice(Math.abs(pnl), 2)} realized PnL)`,
    );
  };

  const cancelOrder = (id: string) => {
    const found = openOrders.find((o) => o.id === id);
    setOpenOrders((prev) => prev.filter((o) => o.id !== id));
    if (found) {
      setHistory((prev) => [{ ...found, status: "Cancelled" }, ...prev]);
      toast.message(`Cancelled ${found.pair} limit order`);
    }
  };

  const isUp = (market.change24h ?? 0) >= 0;
  const leverageFillPct = ((leverage - 1) / Math.max(1, market.maxLeverage - 1)) * 100;

  return (
    <div className="space-y-4 pb-6">
      {/* Top Perp Market Stats Bar */}
      <div className="rounded-2xl border border-line bg-panel px-4 py-3.5 sm:px-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          {/* Pair Selector */}
          <div className="flex flex-wrap items-center gap-3">
            <div ref={pairMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setPairMenuOpen((v) => !v)}
                aria-expanded={pairMenuOpen}
                className="inline-flex items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-3.5 py-2 text-left transition hover:border-slate-300 dark:hover:border-white/[0.22] cursor-pointer"
              >
                <PairLogo
                  logo={market.logo}
                  symbol={market.base}
                  padded={market.logoPadded}
                  size={26}
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-display text-base font-extrabold text-fg">{market.pair}</span>
                    <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] font-semibold text-fg-muted">
                      {market.maxLeverage}x
                    </span>
                  </div>
                  <div className="text-[11px] text-fg-subtle">{market.name}</div>
                </div>
                <ChevronDown />
              </button>

              {pairMenuOpen && (
                <div className="absolute left-0 z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
                  <div className="border-b border-line p-2.5">
                    <input
                      className="input h-9 rounded-xl px-3 text-xs"
                      placeholder={`Search ${PERP_MARKETS.length} perpetual markets...`}
                      value={pairSearch}
                      onChange={(e) => setPairSearch(e.target.value)}
                    />
                  </div>
                  <div className="max-h-80 overflow-y-auto p-1.5">
                    {filteredPerpMarkets.length === 0 ? (
                      <div className="px-3 py-6 text-center text-xs text-fg-subtle">
                        No matching perpetual markets.
                      </div>
                    ) : (
                      filteredPerpMarkets.map((m) => {
                        const active = m.id === market.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setMarketId(m.id);
                              setPairMenuOpen(false);
                              setPairSearch("");
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                              active
                                ? "bg-slate-900/[0.08] text-fg dark:bg-white/[0.1] dark:text-white"
                                : "hover:bg-panel-2"
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={22} />
                              <div>
                                <div className="flex items-center gap-1.5 text-sm font-bold text-fg">
                                  <span>{m.pair}</span>
                                  <span className="rounded bg-panel-2 px-1 py-0.5 font-mono text-[10px] text-fg-subtle">
                                    {m.maxLeverage}x
                                  </span>
                                </div>
                                <div className="text-[11px] text-fg-subtle">{m.category}</div>
                              </div>
                            </div>
                            <div className="text-right font-mono text-xs">
                              <div className="font-bold text-fg">
                                {m.markPrice !== null ? `$${fmtPrice(m.markPrice, m.priceDecimals)}` : "—"}
                              </div>
                              <div
                                className={
                                  m.change24h === null
                                    ? "text-fg-subtle"
                                    : m.change24h >= 0
                                      ? "text-up"
                                      : "text-down"
                                }
                              >
                                {m.change24h !== null
                                  ? `${m.change24h >= 0 ? "+" : ""}${m.change24h.toFixed(2)}%`
                                  : "—"}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="pl-1">
              <div
                className={`font-mono tabular-nums text-xl sm:text-2xl font-extrabold tracking-tight transition-colors duration-300 ${
                  market.markPrice === null
                    ? "text-fg-subtle"
                    : flash === "up"
                      ? "text-up"
                      : flash === "down"
                        ? "text-down"
                        : isUp
                          ? "text-up"
                          : "text-down"
                }`}
              >
                {market.markPrice !== null ? (
                  `$${fmtPrice(market.markPrice, market.priceDecimals)}`
                ) : pricesLoading ? (
                  <span className="inline-block h-6 w-24 animate-pulse rounded-md bg-panel-2" />
                ) : (
                  "—"
                )}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-fg-subtle">
                Index {market.indexPrice !== null ? `$${fmtPrice(market.indexPrice, market.priceDecimals)}` : "—"}
              </div>
            </div>
          </div>

          {/* Perp Metrics Strip */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 xl:flex xl:items-center xl:gap-6">
            <StatCell
              label="24h Change"
              value={
                market.change24h !== null
                  ? `${isUp ? "+" : ""}${market.change24h.toFixed(2)}%`
                  : "—"
              }
              tone={market.change24h === null ? undefined : isUp ? "up" : "down"}
            />
            <StatCell
              label="Funding / Countdown"
              value={
                market.fundingRate8h !== null
                  ? `${market.fundingRate8h >= 0 ? "+" : ""}${market.fundingRate8h.toFixed(4)}% · ${fundingCountdown}`
                  : `— · ${fundingCountdown}`
              }
              tone={
                market.fundingRate8h === null
                  ? undefined
                  : market.fundingRate8h >= 0
                    ? "up"
                    : "down"
              }
            />
            <StatCell label="Open Interest" value={fmtCompactUsd(market.openInterestUsd)} />
            <StatCell label="24h Volume" value={fmtCompactUsd(market.volume24hUsd)} />
            <div className="flex items-center gap-1.5">
              {(feedStatus === "delayed" || feedStatus === "offline" || feedStatus === "partial") && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    feedStatus === "offline"
                      ? "border-rose-500/35 bg-rose-500/10 text-down"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      feedStatus === "offline" ? "bg-rose-500" : "bg-amber-500"
                    }`}
                  />
                  {feedStatus === "offline" ? "Offline" : feedStatus === "partial" ? "Partial" : "Delayed"}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-[11px] font-semibold text-fg-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    feedStatus === "live"
                      ? "bg-emerald-500 dark:bg-emerald-400"
                      : feedStatus === "offline"
                        ? "bg-rose-500"
                        : "bg-amber-500"
                  }`}
                />
                {marginMode === "cross" ? "Cross Margin" : "Isolated Margin"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Column Perp Grid: Chart (6) | Orderbook (3) | Long/Short Ticket (3) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Chart */}
        <div className="xl:col-span-6">
          <ShowcaseMarketChart
            pair={market.pair}
            candles={candles}
            priceDecimals={market.priceDecimals}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            markPrice={market.markPrice}
            loading={pricesLoading}
            offline={feedStatus === "offline"}
          />
        </div>

        {/* Orderbook / Trades */}
        <div className="flex flex-col rounded-2xl border border-line bg-panel p-3.5 sm:p-4 xl:col-span-3">
          <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5">
            <div className="flex items-center gap-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setBookTab("book")}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  bookTab === "book"
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Orderbook
              </button>
              <button
                type="button"
                onClick={() => setBookTab("trades")}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  bookTab === "trades"
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Trades
              </button>
            </div>
            <span className="font-mono text-[11px] text-fg-subtle">USDC</span>
          </div>

          {bookTab === "book" ? (
            <div className="flex flex-1 flex-col justify-between font-mono tabular-nums text-xs">
              <div className="mb-1.5 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Price</span>
                <span className="text-right">Size</span>
                <span className="text-right">Total</span>
              </div>

              <div className="space-y-0.5">
                {orderbook.asks.map((lvl, idx) => (
                  <button
                    key={`p-ask-${idx}`}
                    type="button"
                    onClick={() => {
                      setOrderType("limit");
                      setLimitPriceInput(lvl.price.toFixed(market.priceDecimals));
                    }}
                    className="relative grid w-full grid-cols-3 items-center overflow-hidden rounded px-1.5 py-1 text-left transition hover:bg-panel-2 cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 bg-rose-500/12"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="relative z-10 font-semibold text-down">
                      {fmtPrice(lvl.price, market.priceDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg">
                      {lvl.size.toFixed(market.sizeDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg-subtle">{lvl.total.toFixed(2)}</span>
                  </button>
                ))}
              </div>

              <div className="my-2 flex items-center justify-between rounded-lg border border-line/70 bg-panel-2/70 px-2.5 py-1.5">
                <span className={`text-sm font-extrabold ${market.markPrice === null ? "text-fg-subtle" : isUp ? "text-up" : "text-down"}`}>
                  {market.markPrice !== null ? `$${fmtPrice(market.markPrice, market.priceDecimals)}` : "—"}
                </span>
                <span className="text-[11px] text-fg-subtle">Mark</span>
              </div>

              <div className="space-y-0.5">
                {orderbook.bids.map((lvl, idx) => (
                  <button
                    key={`p-bid-${idx}`}
                    type="button"
                    onClick={() => {
                      setOrderType("limit");
                      setLimitPriceInput(lvl.price.toFixed(market.priceDecimals));
                    }}
                    className="relative grid w-full grid-cols-3 items-center overflow-hidden rounded px-1.5 py-1 text-left transition hover:bg-panel-2 cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 bg-emerald-500/12"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="relative z-10 font-semibold text-up">
                      {fmtPrice(lvl.price, market.priceDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg">
                      {lvl.size.toFixed(market.sizeDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg-subtle">{lvl.total.toFixed(2)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="font-mono tabular-nums text-xs">
              <div className="mb-1.5 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Price</span>
                <span className="text-right">Size</span>
                <span className="text-right">Time</span>
              </div>
              <div className="max-h-[340px] space-y-1 overflow-y-auto pr-0.5">
                {recentTrades.map((t) => (
                  <div key={t.id} className="grid grid-cols-3 items-center py-0.5">
                    <span className={t.side === "buy" ? "font-semibold text-up" : "font-semibold text-down"}>
                      {fmtPrice(t.price, market.priceDecimals)}
                    </span>
                    <span className="text-right text-fg">{t.size.toFixed(market.sizeDecimals)}</span>
                    <span className="text-right text-fg-subtle">{t.time}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Perpetuals Order Form */}
        <form
          onSubmit={handleOpenPosition}
          className="flex flex-col justify-between rounded-2xl border border-line bg-panel p-4 xl:col-span-3"
        >
          <div className="space-y-3.5">
            {/* Long / Short Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-panel-2 p-1">
              <button
                type="button"
                onClick={() => setSide("long")}
                className={`rounded-lg py-2 text-sm font-bold transition cursor-pointer ${
                  side === "long"
                    ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#07060A]"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Long
              </button>
              <button
                type="button"
                onClick={() => setSide("short")}
                className={`rounded-lg py-2 text-sm font-bold transition cursor-pointer ${
                  side === "short"
                    ? "bg-rose-600 text-white dark:bg-rose-500"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Short
              </button>
            </div>

            {/* Cross / Isolated + Market / Limit */}
            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
              <div className="inline-flex rounded-lg border border-line bg-panel-2 p-0.5">
                {(["cross", "isolated"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMarginMode(m)}
                    className={`rounded-md px-2 py-0.5 capitalize transition cursor-pointer ${
                      marginMode === m
                        ? "bg-panel text-fg shadow-xs"
                        : "text-fg-subtle hover:text-fg"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2.5">
                {(["market", "limit"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrderType(t)}
                    className={`capitalize transition cursor-pointer ${
                      orderType === t
                        ? "font-bold text-ink-600 dark:text-ink-300"
                        : "text-fg-subtle hover:text-fg"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {/* Leverage Slider 1x - 50x */}
            <div className="rounded-xl border border-line/70 bg-panel-2/50 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-fg-muted">Leverage</span>
                <span className="rounded-md bg-ink-500/15 px-2 py-0.5 font-mono text-xs font-extrabold text-ink-600 dark:bg-ink-400/20 dark:text-ink-200">
                  {leverage}x
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={market.maxLeverage}
                step={1}
                value={leverage}
                onChange={(e) => setLeverage(Number(e.target.value))}
                aria-label="Position leverage"
                className="ink-slider w-full"
                style={{
                  background: `linear-gradient(to right, var(--slider-track-fill) 0%, var(--slider-track-fill) ${leverageFillPct}%, var(--slider-track-rest) ${leverageFillPct}%, var(--slider-track-rest) 100%)`,
                }}
              />
              <div className="grid grid-cols-5 gap-1">
                {LEVERAGE_PRESETS.filter((p) => p <= market.maxLeverage).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLeverage(preset)}
                    className={`rounded-md border py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                      leverage === preset
                        ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-white dark:bg-white dark:text-[#07060A]"
                        : "border-line bg-panel text-fg-muted hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
                    }`}
                  >
                    {preset}x
                  </button>
                ))}
              </div>
            </div>

            {/* Limit Price (if Limit) */}
            {orderType === "limit" && (
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-fg-muted">
                  <span>Limit Price (USDC)</span>
                  <button
                    type="button"
                    disabled={market.markPrice === null}
                    onClick={() => {
                      if (market.markPrice !== null) {
                        setLimitPriceInput(market.markPrice.toFixed(market.priceDecimals));
                      }
                    }}
                    className="font-mono text-[11px] font-semibold text-ink-600 hover:underline disabled:opacity-40 dark:text-ink-300 cursor-pointer"
                  >
                    Mark
                  </button>
                </label>
                <input
                  inputMode="decimal"
                  value={limitPriceInput}
                  onChange={(e) => setLimitPriceInput(e.target.value.replace(/[^0-9.]/g, ""))}
                  className="input h-10 font-mono text-sm font-semibold"
                />
              </div>
            )}

            {/* Margin & Position Size Inputs */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Margin (USDC)</label>
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={marginInput}
                  onChange={(e) => setMarginInput(e.target.value.replace(/[^0-9.]/g, ""))}
                  className="input h-10 font-mono text-sm font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Size (USD)</label>
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={notionalUsd > 0 ? notionalUsd.toFixed(0) : ""}
                  onChange={(e) => handleSizeUsdChange(e.target.value)}
                  className="input h-10 font-mono text-sm font-semibold"
                />
              </div>
            </div>

            {/* Quick Collateral % */}
            <div className="flex items-center justify-between gap-1.5">
              {([10, 25, 50, 100] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyMarginPct(pct)}
                  className="flex-1 rounded-lg border border-line bg-panel-2 py-1 font-mono text-[11px] font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
                >
                  {pct}%
                </button>
              ))}
            </div>

            {/* Optional TP / SL */}
            <div>
              <button
                type="button"
                onClick={() => setShowTpSl((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-fg-muted hover:text-fg cursor-pointer"
              >
                <span className={`inline-block h-3.5 w-3.5 rounded border text-center leading-3 text-[10px] ${showTpSl ? "border-ink-500 bg-ink-500 text-white" : "border-line bg-panel-2"}`}>
                  {showTpSl ? "✓" : ""}
                </span>
                Take Profit / Stop Loss
              </button>
              {showTpSl && (
                <div className="mt-2 space-y-1.5">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      inputMode="decimal"
                      placeholder="TP Price"
                      value={tpInput}
                      onChange={(e) => setTpInput(e.target.value.replace(/[^0-9.]/g, ""))}
                      className="input h-9 font-mono tabular-nums text-xs"
                    />
                    <input
                      inputMode="decimal"
                      placeholder="SL Price"
                      value={slInput}
                      onChange={(e) => setSlInput(e.target.value.replace(/[^0-9.]/g, ""))}
                      className="input h-9 font-mono tabular-nums text-xs"
                    />
                  </div>
                  {(estTpPnl !== null || estSlPnl !== null) && (
                    <div className="flex items-center justify-between font-mono tabular-nums text-[11px]">
                      <span className={estTpPnl !== null && estTpPnl >= 0 ? "text-up" : "text-down"}>
                        {estTpPnl !== null
                          ? `TP ${estTpPnl >= 0 ? "+" : "-"}$${fmtPrice(Math.abs(estTpPnl), 2)}`
                          : ""}
                      </span>
                      <span className={estSlPnl !== null && estSlPnl >= 0 ? "text-up" : "text-down"}>
                        {estSlPnl !== null
                          ? `SL ${estSlPnl >= 0 ? "+" : "-"}$${fmtPrice(Math.abs(estSlPnl), 2)}`
                          : ""}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Position Summary */}
            <div className="space-y-1.5 rounded-xl border border-line/70 bg-panel-2/50 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Position Size</span>
                <span className="font-mono tabular-nums font-bold text-fg">
                  {sizeBase.toFixed(market.sizeDecimals)} {market.base}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Est. Liq. Price</span>
                <span className="font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-300">
                  {estLiqPrice > 0 ? `$${fmtPrice(estLiqPrice, market.priceDecimals)}` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Avail. Collateral</span>
                <span className="font-mono tabular-nums text-fg-muted">${fmtPrice(collateralUsd, 2)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Est. Fee (0.035%)</span>
                <span className="font-mono tabular-nums text-fg-subtle">${fmtPrice(estFeeUsd, 2)}</span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            className={`mt-4 w-full rounded-xl py-3 text-sm font-bold transition cursor-pointer ${
              side === "long"
                ? "bg-emerald-600 text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-[#07060A] dark:hover:bg-emerald-400"
                : "bg-rose-600 text-white hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400"
            }`}
          >
            Open {side === "long" ? "Long" : "Short"} {leverage}x
          </button>
        </form>
      </div>

      {/* Bottom Open Positions / Open Orders / Trade History Panel */}
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "positions", label: `Open Positions (${positions.length})` },
                { id: "orders", label: `Open Orders (${openOrders.length})` },
                { id: "history", label: `Trade History (${history.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBottomTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  bottomTab === t.id
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="font-mono tabular-nums text-xs text-fg-subtle">
            Available Margin: <strong className="text-fg">${fmtPrice(collateralUsd, 2)} USDC</strong>
          </span>
        </div>

        <div className="overflow-x-auto">
          {bottomTab === "positions" ? (
            <table className="w-full min-w-[780px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  <th className="px-4 py-2.5">Market</th>
                  <th className="px-3 py-2.5 text-right">Size</th>
                  <th className="px-3 py-2.5 text-right">Margin</th>
                  <th className="px-3 py-2.5 text-right">Entry Price</th>
                  <th className="px-3 py-2.5 text-right">Mark Price</th>
                  <th className="px-3 py-2.5 text-right">Liq. Price</th>
                  <th className="px-3 py-2.5 text-right">Unrealized PnL</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                {positions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center font-sans text-sm text-fg-subtle">
                      No open positions. Use the order ticket above to open a Long or Short position.
                    </td>
                  </tr>
                ) : (
                  positions.map((pos) => {
                    const liveMark = liveMarkById.get(pos.marketId) ?? pos.markPrice;
                    const pnl =
                      pos.side === "long"
                        ? (liveMark - pos.entryPrice) * pos.sizeBase
                        : (pos.entryPrice - liveMark) * pos.sizeBase;
                    const roe = pos.marginUsd > 0 ? (pnl / pos.marginUsd) * 100 : 0;
                    const profit = pnl >= 0;
                    return (
                      <tr key={pos.id} className="hover:bg-panel-2/60">
                        <td className="px-4 py-3 font-sans">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-fg">{pos.pair}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                pos.side === "long"
                                  ? "bg-emerald-500/12 text-up"
                                  : "bg-rose-500/12 text-down"
                              }`}
                            >
                              {pos.side} {pos.leverage}x
                            </span>
                            <span className="text-[11px] capitalize text-fg-subtle">{pos.marginMode}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right text-fg">
                          ${fmtPrice(pos.sizeBase * liveMark, 2)}
                        </td>
                        <td className="px-3 py-3 text-right text-fg-muted">
                          ${fmtPrice(pos.marginUsd, 2)}
                        </td>
                        <td className="px-3 py-3 text-right text-fg">${fmtPrice(pos.entryPrice, 2)}</td>
                        <td className="px-3 py-3 text-right text-fg">${fmtPrice(liveMark, 2)}</td>
                        <td className="px-3 py-3 text-right text-amber-600 dark:text-amber-300">
                          ${fmtPrice(pos.liqPrice, 2)}
                        </td>
                        <td className={`px-3 py-3 text-right font-bold ${profit ? "text-up" : "text-down"}`}>
                          {profit ? "+" : "-"}${fmtPrice(Math.abs(pnl), 2)} ({profit ? "+" : ""}
                          {roe.toFixed(1)}%)
                        </td>
                        <td className="px-4 py-3 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => closePosition(pos)}
                            className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
                          >
                            Close
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[660px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  <th className="px-4 py-2.5">Market</th>
                  <th className="px-3 py-2.5">Side / Leverage</th>
                  <th className="px-3 py-2.5 text-right">Price</th>
                  <th className="px-3 py-2.5 text-right">Margin</th>
                  <th className="px-3 py-2.5 text-right">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 font-mono">
                {(bottomTab === "orders" ? openOrders : history).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center font-sans text-sm text-fg-subtle">
                      No {bottomTab === "orders" ? "open limit orders" : "trade history"} yet.
                    </td>
                  </tr>
                ) : (
                  (bottomTab === "orders" ? openOrders : history).map((o) => (
                    <tr key={o.id} className="hover:bg-panel-2/60">
                      <td className="px-4 py-2.5 font-sans font-bold text-fg">{o.pair}</td>
                      <td className="px-3 py-2.5 font-sans">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            o.side === "long"
                              ? "bg-emerald-500/12 text-up"
                              : "bg-rose-500/12 text-down"
                          }`}
                        >
                          {o.side} {o.leverage}x
                        </span>
                        <span className="ml-1.5 text-xs capitalize text-fg-subtle">{o.type}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-fg">${fmtPrice(o.price, 2)}</td>
                      <td className="px-3 py-2.5 text-right text-fg-muted">${fmtPrice(o.marginUsd, 2)}</td>
                      <td className="px-3 py-2.5 text-right font-sans text-xs text-fg-muted">{o.status}</td>
                      <td className="px-4 py-2.5 text-right font-sans">
                        {o.status === "Open" ? (
                          <button
                            type="button"
                            onClick={() => cancelOrder(o.id)}
                            className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-semibold text-fg-muted transition hover:border-rose-500/50 hover:text-down cursor-pointer"
                          >
                            Cancel
                          </button>
                        ) : (
                          <span className="font-mono text-xs text-fg-subtle">{o.time}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCell({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div>
      <div className="text-[11px] font-medium text-fg-subtle">{label}</div>
      <div
        className={`font-mono tabular-nums text-xs sm:text-sm font-bold ${
          tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-fg"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function ChevronDown() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-fg-subtle"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
