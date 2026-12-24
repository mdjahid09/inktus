"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PairLogo } from "@/components/PairLogo";
import { useLiveMarkets, useLiveOrderbookAndTrades } from "@/components/LiveMarketProvider";
import { ShowcaseMarketChart } from "@/components/ShowcaseMarketChart";
import { useDexTokens } from "@/hooks/useDexTokens";
import { dexPairToSpotMarket, type ExtendedSpotMarket } from "@/lib/dexTokens";
import { shortAddress } from "@/lib/format";
import {
  buildMockCandles,
  fmtCompactUsd,
  fmtPrice,
  SPOT_MARKETS,
  type MarketTimeframe,
} from "@/lib/showcaseMarkets";

interface SpotOrder {
  id: string;
  pair: string;
  side: "buy" | "sell";
  type: "limit" | "market";
  price: number;
  amount: number;
  filledPct: number;
  status: "Open" | "Filled" | "Cancelled";
  time: string;
}

export default function SpotPage() {
  const [marketId, setMarketId] = useState<string>(SPOT_MARKETS[0].id);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [pairFilter, setPairFilter] = useState<"all" | "spot" | "dex">("all");
  const [dexSort, setDexSort] = useState<"volume" | "liquidity" | "change">("volume");
  const [pairSearch, setPairSearch] = useState("");
  const [timeframe, setTimeframe] = useState<MarketTimeframe>("1H");
  const [bookTab, setBookTab] = useState<"book" | "trades">("book");
  const [bottomTab, setBottomTab] = useState<"open" | "history" | "balances">("open");

  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [orderType, setOrderType] = useState<"limit" | "market">("limit");
  const [priceInput, setPriceInput] = useState<string>("");
  const [amountInput, setAmountInput] = useState<string>("");

  const [usdcBalance, setUsdcBalance] = useState<number>(14_820.5);
  const [baseBalances, setBaseBalances] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const s of SPOT_MARKETS) map[s.id] = s.mockBaseBalance;
    return map;
  });
  const [openOrders, setOpenOrders] = useState<SpotOrder[]>([]);
  const [history, setHistory] = useState<SpotOrder[]>([]);

  const pairMenuRef = useRef<HTMLDivElement>(null);
  const appliedQueryRef = useRef(false);
  const lastSeededMarketRef = useRef<string | null>(null);

  const { spots, status: feedStatus, isLoading: pricesLoading, getLivePrice } = useLiveMarkets();
  const {
    pairs: dexPairs,
    isLive: dexIsLive,
    isLoading: dexLoading,
    isFetching: dexFetching,
    source: dexSource,
    refetch: refetchDex,
  } = useDexTokens();

  const dexSpotMarkets = useMemo<ExtendedSpotMarket[]>(
    () =>
      dexPairs.map((pair) => {
        const mapped = dexPairToSpotMarket(pair);
        // When DEX feed falls back while /api/prices is live, align major/bridged/stablecoin tokens to live prices
        if (pair.source === "fallback") {
          const live = getLivePrice(pair.baseSymbol);
          if (live) {
            return {
              ...mapped,
              price: live.price,
              change24h: live.change24h,
            };
          }
        }
        return mapped;
      }),
    [dexPairs, getLivePrice],
  );

  const allMarkets = useMemo<ExtendedSpotMarket[]>(
    () => [...spots, ...dexSpotMarkets],
    [spots, dexSpotMarkets],
  );

  // Honor `?market=<id|pair|base>` deep-links once without fighting manual market selection
  useEffect(() => {
    if (appliedQueryRef.current || typeof window === "undefined") return;
    const requested = new URLSearchParams(window.location.search).get("market");
    if (!requested) {
      appliedQueryRef.current = true;
      return;
    }
    const key = requested.trim().toLowerCase();
    const found = allMarkets.find(
      (m) =>
        m.id.toLowerCase() === key ||
        m.pair.toLowerCase() === key ||
        m.base.toLowerCase() === key,
    );
    if (found) {
      setMarketId(found.id);
      appliedQueryRef.current = true;
    }
  }, [allMarkets]);

  const market: ExtendedSpotMarket = useMemo(
    () => allMarkets.find((m) => m.id === marketId) ?? spots[0],
    [allMarkets, marketId, spots],
  );

  // Reset limit price & amount when switching markets
  useEffect(() => {
    lastSeededMarketRef.current = null;
    setPriceInput("");
    setAmountInput("");
  }, [market.id]);

  // Seed limit price input once real live price arrives for the selected market
  useEffect(() => {
    if (market.price !== null && lastSeededMarketRef.current !== market.id) {
      lastSeededMarketRef.current = market.id;
      setPriceInput(market.price.toFixed(market.priceDecimals));
    }
  }, [market.id, market.price, market.priceDecimals]);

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
    () => buildMockCandles(market.seed, market.price, market.change24h, timeframe),
    [market.seed, market.price, market.change24h, timeframe],
  );
  const { orderbook, trades: recentTrades, flash } = useLiveOrderbookAndTrades({
    marketId: market.id,
    seed: market.seed,
    price: market.price,
    tickSize: market.tickSize,
    levels: 9,
  });

  const filteredMarkets = useMemo<ExtendedSpotMarket[]>(() => {
    const sortedDex = [...dexSpotMarkets].sort((a, b) => {
      if (dexSort === "liquidity") {
        return (b.dexPair?.liquidityUsd ?? 0) - (a.dexPair?.liquidityUsd ?? 0);
      }
      if (dexSort === "change") {
        return (b.change24h ?? -Infinity) - (a.change24h ?? -Infinity);
      }
      return (b.dexPair?.volume24hUsd ?? b.volume24hUsd ?? 0) - (a.dexPair?.volume24hUsd ?? a.volume24hUsd ?? 0);
    });
    const baseList: ExtendedSpotMarket[] =
      pairFilter === "spot"
        ? spots
        : pairFilter === "dex"
          ? sortedDex
          : [...spots, ...sortedDex];
    const q = pairSearch.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.base.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.dexPair?.dexName.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.baseAddress.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.pairAddress.toLowerCase().includes(q) ?? false),
    );
  }, [dexSort, dexSpotMarkets, pairFilter, pairSearch, spots]);

  const effectivePrice =
    orderType === "market" ? (market.price ?? 0) : Math.max(0, Number(priceInput) || 0);
  const parsedAmount = Math.max(0, Number(amountInput) || 0);
  const orderTotalUsd = effectivePrice * parsedAmount;
  const estFeeUsd = orderTotalUsd * 0.0005; // 5 bps maker/taker fee
  const currentBaseBalance = baseBalances[market.id] ?? market.mockBaseBalance;

  const availableDisplay =
    side === "buy"
      ? `${fmtPrice(usdcBalance, 2)} USDC`
      : `${currentBaseBalance.toFixed(market.sizeDecimals)} ${market.base}`;

  const applyPct = (pct: 25 | 50 | 75 | 100) => {
    if (side === "buy") {
      if (effectivePrice <= 0) return;
      const spend = (usdcBalance * pct) / 100;
      const qty = spend / effectivePrice;
      setAmountInput(qty.toFixed(market.sizeDecimals));
    } else {
      const qty = (currentBaseBalance * pct) / 100;
      setAmountInput(qty.toFixed(market.sizeDecimals));
    }
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedAmount <= 0 || effectivePrice <= 0) {
      toast.error("Enter a valid order price and size.");
      return;
    }
    if (side === "buy" && orderTotalUsd > usdcBalance) {
      toast.error("Insufficient USDC balance.");
      return;
    }
    if (side === "sell" && parsedAmount > currentBaseBalance) {
      toast.error(`Insufficient ${market.base} balance.`);
      return;
    }

    const nowStr = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

    const newOrder: SpotOrder = {
      id: `sp-${Date.now().toString().slice(-5)}`,
      pair: market.pair,
      side,
      type: orderType,
      price: effectivePrice,
      amount: parsedAmount,
      filledPct: orderType === "market" ? 100 : 0,
      status: orderType === "market" ? "Filled" : "Open",
      time: nowStr,
    };

    if (orderType === "market") {
      setHistory((prev) => [newOrder, ...prev]);
      if (side === "buy") {
        setUsdcBalance((b) => Math.max(0, b - orderTotalUsd));
        setBaseBalances((prev) => ({
          ...prev,
          [market.id]: (prev[market.id] ?? market.mockBaseBalance) + parsedAmount,
        }));
      } else {
        setUsdcBalance((b) => b + orderTotalUsd);
        setBaseBalances((prev) => ({
          ...prev,
          [market.id]: Math.max(0, (prev[market.id] ?? market.mockBaseBalance) - parsedAmount),
        }));
      }
      setBottomTab("history");
      toast.success(
        `Order filled: ${side.toUpperCase()} ${parsedAmount.toFixed(market.sizeDecimals)} ${market.base} @ $${fmtPrice(effectivePrice, market.priceDecimals)}`,
      );
    } else {
      setOpenOrders((prev) => [newOrder, ...prev]);
      setBottomTab("open");
      toast.success(
        `Limit order placed: ${side.toUpperCase()} ${parsedAmount.toFixed(market.sizeDecimals)} ${market.base} @ $${fmtPrice(effectivePrice, market.priceDecimals)}`,
      );
    }
    setAmountInput("");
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
  const activeFeedOffline = !market.isExternalDex && feedStatus === "offline";
  const activeFeedDelayed = market.isExternalDex
    ? !dexIsLive
    : feedStatus === "delayed" || feedStatus === "partial";

  return (
    <div className="space-y-4 pb-6">
      {/* Top Market Header & Price Stats Bar */}
      <div className="rounded-2xl border border-line bg-panel px-4 py-3.5 sm:px-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          {/* Pair Selector Dropdown */}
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
                    <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-fg-muted">
                      {market.isExternalDex && market.dexPair ? market.dexPair.dexName : "Spot"}
                    </span>
                  </div>
                  <div className="text-[11px] text-fg-subtle">{market.name}</div>
                </div>
                <ChevronDown />
              </button>

              {pairMenuOpen && (
                <div className="absolute left-0 z-30 mt-2 w-[340px] sm:w-[460px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
                  <div className="space-y-2 border-b border-line p-2.5">
                    <input
                      className="input h-9 rounded-xl px-3 text-xs"
                      placeholder="Search symbol, DEX, or contract address..."
                      value={pairSearch}
                      onChange={(e) => setPairSearch(e.target.value)}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl border border-line bg-panel-2 p-0.5 text-[11px] font-semibold">
                        {(
                          [
                            { id: "all", label: `All (${allMarkets.length})` },
                            { id: "spot", label: `Spot (${SPOT_MARKETS.length})` },
                            { id: "dex", label: `Ink DEX (${dexSpotMarkets.length})` },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setPairFilter(tab.id)}
                            className={`rounded-lg py-1 transition cursor-pointer ${
                              pairFilter === tab.id
                                ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                                : "text-fg-muted hover:text-fg"
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      {pairFilter !== "spot" && (
                        <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-panel-2 p-0.5 text-[10px] font-semibold">
                          {(
                            [
                              { id: "volume", label: "Vol" },
                              { id: "liquidity", label: "Liq" },
                              { id: "change", label: "24h" },
                            ] as const
                          ).map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setDexSort(s.id)}
                              className={`rounded px-1.5 py-0.5 transition cursor-pointer ${
                                dexSort === s.id
                                  ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                                  : "text-fg-subtle hover:text-fg"
                              }`}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-line/70 bg-panel-2/40 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                    <span>Market</span>
                    <span className="hidden text-right sm:block">Liq / 24h Vol</span>
                    <span className="text-right">Price / 24h</span>
                  </div>
                  <div className="max-h-96 overflow-y-auto p-1.5">
                    {dexLoading && pairFilter === "dex" ? (
                      <div className="space-y-1.5 p-2">
                        {Array.from({ length: 6 }).map((_, idx) => (
                          <div key={idx} className="h-11 animate-pulse rounded-xl bg-panel-2/70" />
                        ))}
                      </div>
                    ) : filteredMarkets.length === 0 ? (
                      <div className="px-3 py-6 text-center text-xs text-fg-subtle">
                        No matching pairs found.
                      </div>
                    ) : (
                      filteredMarkets.map((m) => {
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
                            className={`grid w-full grid-cols-[1fr_auto] sm:grid-cols-[1fr_auto_auto] items-center gap-3 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                              active
                                ? "bg-slate-900/[0.08] text-fg dark:bg-white/[0.08] dark:text-white"
                                : "hover:bg-panel-2"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={22} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-bold text-fg">{m.pair}</span>
                                  {m.isExternalDex && m.dexPair && (
                                    <span className="shrink-0 rounded border border-line bg-panel-2 px-1 py-0.5 text-[9px] font-semibold text-fg-muted">
                                      {m.dexPair.dexName}
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[11px] text-fg-subtle sm:hidden">
                                  {m.isExternalDex && m.dexPair
                                    ? `Liq ${fmtCompactUsd(m.dexPair.liquidityUsd)} · Vol ${fmtCompactUsd(m.dexPair.volume24hUsd)}`
                                    : m.category}
                                </div>
                                <div className="hidden truncate text-[11px] text-fg-subtle sm:block">
                                  {m.isExternalDex && m.dexPair ? m.dexPair.baseName : m.category}
                                </div>
                              </div>
                            </div>
                            <div className="hidden shrink-0 text-right font-mono tabular-nums text-[11px] sm:block">
                              <div className="font-semibold text-fg-muted">
                                {m.isExternalDex && m.dexPair
                                  ? fmtCompactUsd(m.dexPair.liquidityUsd > 0 ? m.dexPair.liquidityUsd : null)
                                  : "—"}
                              </div>
                              <div className="text-[10px] text-fg-subtle">
                                {fmtCompactUsd(
                                  m.isExternalDex && m.dexPair
                                    ? m.dexPair.volume24hUsd > 0
                                      ? m.dexPair.volume24hUsd
                                      : null
                                    : m.volume24hUsd,
                                )}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono tabular-nums text-xs">
                              <div className="font-bold text-fg">
                                {m.price !== null ? `$${fmtPrice(m.price, m.priceDecimals)}` : "—"}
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
                  <div className="flex items-center justify-between border-t border-line bg-panel-2/60 px-3 py-1.5 text-[10px] text-fg-subtle">
                    <span>Ink Mainnet DEX · Sorted by {dexSort === "liquidity" ? "Liquidity" : dexSort === "change" ? "24h %" : "24h Vol"}</span>
                    <div className="inline-flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-fg-muted">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            dexIsLive ? "bg-emerald-500 dark:bg-emerald-400" : "bg-amber-500"
                          }`}
                        />
                        {dexSource === "geckoterminal"
                          ? "GeckoTerminal"
                          : dexSource === "dexscreener"
                            ? "DexScreener"
                            : "Delayed"}
                      </span>
                      <button
                        type="button"
                        onClick={() => void refetchDex()}
                        disabled={dexFetching}
                        className="font-semibold text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
                      >
                        {dexFetching ? "…" : "Refresh"}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Live Last Price */}
            <div className="pl-1">
              <div
                className={`font-mono tabular-nums text-xl sm:text-2xl font-extrabold tracking-tight transition-colors duration-300 ${
                  market.price === null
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
                {market.price !== null ? (
                  `$${fmtPrice(market.price, market.priceDecimals)}`
                ) : pricesLoading ? (
                  <span className="inline-block h-6 w-24 animate-pulse rounded-md bg-panel-2" />
                ) : (
                  "—"
                )}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-fg-subtle">
                {market.price !== null
                  ? `Spread $${fmtPrice(orderbook.spread, market.priceDecimals)} (${orderbook.spreadPct.toFixed(2)}%)`
                  : "Spread —"}
              </div>
            </div>
          </div>

          {/* 24h Market Stats Strip */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4 xl:flex xl:items-center xl:gap-6">
            <StatCell
              label="24h Change"
              value={
                market.change24h !== null
                  ? `${isUp ? "+" : ""}${market.change24h.toFixed(2)}%`
                  : "—"
              }
              tone={market.change24h === null ? undefined : isUp ? "up" : "down"}
            />
            {market.isExternalDex && market.dexPair ? (
              <>
                <StatCell label="Liquidity" value={fmtCompactUsd(market.dexPair.liquidityUsd)} />
                <StatCell label="24h Volume" value={fmtCompactUsd(market.dexPair.volume24hUsd)} />
                <div>
                  <div className="text-[11px] font-medium text-fg-subtle">Pool ({market.dexPair.dexName})</div>
                  <a
                    href={market.dexPair.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-xs sm:text-sm font-bold text-ink-600 hover:underline dark:text-ink-300"
                  >
                    {shortAddress(market.dexPair.pairAddress, 4)} ↗
                  </a>
                </div>
              </>
            ) : (
              <>
                <StatCell
                  label="24h High"
                  value={market.high24h !== null ? `$${fmtPrice(market.high24h, market.priceDecimals)}` : "—"}
                />
                <StatCell
                  label="24h Low"
                  value={market.low24h !== null ? `$${fmtPrice(market.low24h, market.priceDecimals)}` : "—"}
                />
                <StatCell label="24h Volume" value={fmtCompactUsd(market.volume24hUsd)} />
              </>
            )}
            <div className="col-span-2 flex items-center gap-2 sm:col-span-4 xl:col-span-1">
              {(activeFeedOffline || activeFeedDelayed) && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    activeFeedOffline
                      ? "border-rose-500/35 bg-rose-500/10 text-down"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      activeFeedOffline ? "bg-rose-500" : "bg-amber-500"
                    }`}
                  />
                  {activeFeedOffline ? "Offline" : "Delayed"}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-[11px] font-semibold text-fg-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    activeFeedOffline
                      ? "bg-rose-500"
                      : activeFeedDelayed
                        ? "bg-amber-500"
                        : "bg-emerald-500 dark:bg-emerald-400"
                  }`}
                />
                {market.isExternalDex ? "Ink DEX" : "Spot"}
              </span>
              <Link
                href="/swap"
                className="rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:hover:border-white/[0.22]"
              >
                On-Chain Swap →
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Column Trading Grid: Chart (6) | Orderbook (3) | Buy/Sell Ticket (3) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Candlestick / Area Chart */}
        <div className="xl:col-span-6">
          <ShowcaseMarketChart
            pair={market.pair}
            candles={candles}
            priceDecimals={market.priceDecimals}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            markPrice={market.price}
            loading={pricesLoading && !market.isExternalDex}
            offline={activeFeedOffline}
          />
        </div>

        {/* Middle: Bid/Ask Orderbook + Recent Trades */}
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
            <span className="font-mono text-[11px] text-fg-subtle">{market.quote}</span>
          </div>

          {bookTab === "book" ? (
            <div className="flex flex-1 flex-col justify-between font-mono tabular-nums text-xs">
              <div className="mb-1.5 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Price</span>
                <span className="text-right">Size ({market.base})</span>
                <span className="text-right">Total</span>
              </div>

              {/* Asks */}
              <div className="space-y-0.5">
                {orderbook.asks.map((lvl, idx) => (
                  <button
                    key={`ask-${idx}`}
                    type="button"
                    onClick={() => {
                      setOrderType("limit");
                      setPriceInput(lvl.price.toFixed(market.priceDecimals));
                    }}
                    title="Click to set limit price"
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
                    <span className="relative z-10 text-right text-fg-subtle">
                      {lvl.total.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>

              {/* Mid Spread Bar */}
              <div className="my-2 flex items-center justify-between rounded-lg border border-line/70 bg-panel-2/70 px-2.5 py-1.5">
                <span className={`text-sm font-extrabold ${market.price === null ? "text-fg-subtle" : isUp ? "text-up" : "text-down"}`}>
                  {market.price !== null ? `$${fmtPrice(market.price, market.priceDecimals)}` : "—"}
                </span>
                <span className="text-[11px] text-fg-subtle">
                  {market.price !== null ? `Spread ${orderbook.spreadPct.toFixed(2)}%` : "—"}
                </span>
              </div>

              {/* Bids */}
              <div className="space-y-0.5">
                {orderbook.bids.map((lvl, idx) => (
                  <button
                    key={`bid-${idx}`}
                    type="button"
                    onClick={() => {
                      setOrderType("limit");
                      setPriceInput(lvl.price.toFixed(market.priceDecimals));
                    }}
                    title="Click to set limit price"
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
                    <span className="relative z-10 text-right text-fg-subtle">
                      {lvl.total.toFixed(2)}
                    </span>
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

        {/* Right: Buy / Sell Order Form */}
        <form
          onSubmit={handleSubmitOrder}
          className="flex flex-col justify-between rounded-2xl border border-line bg-panel p-4 xl:col-span-3"
        >
          <div className="space-y-3.5">
            {/* Buy / Sell Segmented Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-panel-2 p-1">
              <button
                type="button"
                onClick={() => setSide("buy")}
                className={`rounded-lg py-2 text-sm font-bold transition cursor-pointer ${
                  side === "buy"
                    ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#07060A]"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Buy {market.base}
              </button>
              <button
                type="button"
                onClick={() => setSide("sell")}
                className={`rounded-lg py-2 text-sm font-bold transition cursor-pointer ${
                  side === "sell"
                    ? "bg-rose-600 text-white dark:bg-rose-500"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Sell {market.base}
              </button>
            </div>

            {/* Limit / Market Tabs */}
            <div className="flex items-center justify-between border-b border-line/70 pb-2 text-xs font-semibold">
              <div className="flex items-center gap-3">
                {(["limit", "market"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrderType(t)}
                    className={`capitalize transition cursor-pointer ${
                      orderType === t
                        ? "text-ink-600 dark:text-ink-300 font-bold"
                        : "text-fg-subtle hover:text-fg"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[11px] text-fg-subtle">Avail: {availableDisplay}</span>
            </div>

            {/* Price Input */}
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-fg-muted">
                <span>Price ({market.quote})</span>
                {orderType === "limit" && (
                  <button
                    type="button"
                    disabled={market.price === null}
                    onClick={() => {
                      if (market.price !== null) {
                        setPriceInput(market.price.toFixed(market.priceDecimals));
                      }
                    }}
                    className="font-mono text-[11px] font-semibold text-ink-600 hover:underline disabled:opacity-40 dark:text-ink-300 cursor-pointer"
                  >
                    Mid
                  </button>
                )}
              </label>
              <div className="relative">
                <input
                  inputMode="decimal"
                  disabled={orderType === "market"}
                  value={orderType === "market" ? "Market Price" : priceInput}
                  onChange={(e) => setPriceInput(e.target.value.replace(/[^0-9.]/g, ""))}
                  className="input h-10 pr-14 font-mono text-sm font-semibold disabled:opacity-70"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-fg-subtle">
                  {market.quote}
                </span>
              </div>
            </div>

            {/* Amount Input */}
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">
                Amount ({market.base})
              </label>
              <div className="relative">
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9.]/g, ""))}
                  className="input h-10 pr-16 font-mono text-sm font-semibold"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-fg-subtle">
                  {market.base}
                </span>
              </div>
            </div>

            {/* Quick % Chips */}
            <div className="grid grid-cols-4 gap-1.5">
              {([25, 50, 75, 100] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPct(pct)}
                  className="rounded-lg border border-line bg-panel-2 py-1.5 font-mono text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
                >
                  {pct}%
                </button>
              ))}
            </div>

            {/* Summary Breakdown */}
            <div className="space-y-1.5 rounded-xl border border-line/70 bg-panel-2/50 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Order Total</span>
                <span className="font-mono tabular-nums font-bold text-fg">${fmtPrice(orderTotalUsd, 2)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Est. Fee (0.05%)</span>
                <span className="font-mono tabular-nums text-fg-muted">${fmtPrice(estFeeUsd, 2)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Settlement</span>
                <span className="font-mono text-fg-subtle">Ink L2</span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            className={`mt-4 w-full rounded-xl py-3 text-sm font-bold transition cursor-pointer ${
              side === "buy"
                ? "bg-emerald-600 text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-[#07060A] dark:hover:bg-emerald-400"
                : "bg-rose-600 text-white hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400"
            }`}
          >
            {side === "buy" ? `Buy ${market.base}` : `Sell ${market.base}`} ({orderType === "market" ? "Market" : "Limit"})
          </button>
        </form>
      </div>

      {/* Bottom Orders & Balances Panel */}
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="flex flex-wrap items-center gap-1 border-b border-line px-4 py-2.5">
          {(
            [
              { id: "open", label: `Open Orders (${openOrders.length})` },
              { id: "history", label: `Order History (${history.length})` },
              { id: "balances", label: "Balances" },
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

        <div className="overflow-x-auto">
          {bottomTab === "balances" ? (
            <table className="w-full min-w-[540px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  <th className="px-4 py-2.5">Asset</th>
                  <th className="px-3 py-2.5 text-right">Available</th>
                  <th className="px-3 py-2.5 text-right">Est. Value (USD)</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                <tr>
                  <td className="px-4 py-2.5 font-sans font-bold text-fg">USDC</td>
                  <td className="px-3 py-2.5 text-right text-fg">{fmtPrice(usdcBalance, 2)}</td>
                  <td className="px-3 py-2.5 text-right text-fg-muted">${fmtPrice(usdcBalance, 2)}</td>
                  <td className="px-4 py-2.5 text-right font-sans text-xs text-fg-subtle">Quote collateral</td>
                </tr>
                {spots.slice(0, 4).map((m) => {
                  const bal = baseBalances[m.id] ?? m.mockBaseBalance;
                  return (
                    <tr key={m.id}>
                      <td className="px-4 py-2.5 font-sans">
                        <div className="flex items-center gap-2 font-bold text-fg">
                          <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={20} />
                          {m.base}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-fg">
                        {bal.toFixed(m.sizeDecimals)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-fg-muted">
                        {m.price !== null ? `$${fmtPrice(bal * m.price, 2)}` : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => setMarketId(m.id)}
                          className="text-xs font-semibold text-ink-600 hover:underline dark:text-ink-300 cursor-pointer"
                        >
                          Trade
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  <th className="px-4 py-2.5">Pair</th>
                  <th className="px-3 py-2.5">Side / Type</th>
                  <th className="px-3 py-2.5 text-right">Price</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                {(bottomTab === "open" ? openOrders : history).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center font-sans text-sm text-fg-subtle">
                      No {bottomTab === "open" ? "open orders" : "order history"} yet.
                    </td>
                  </tr>
                ) : (
                  (bottomTab === "open" ? openOrders : history).map((o) => (
                    <tr key={o.id} className="hover:bg-panel-2/60">
                      <td className="px-4 py-2.5 font-sans font-bold text-fg">{o.pair}</td>
                      <td className="px-3 py-2.5 font-sans">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-bold uppercase ${
                            o.side === "buy"
                              ? "bg-emerald-500/12 text-up"
                              : "bg-rose-500/12 text-down"
                          }`}
                        >
                          {o.side}
                        </span>
                        <span className="ml-1.5 text-xs capitalize text-fg-subtle">{o.type}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-fg">${fmtPrice(o.price, 2)}</td>
                      <td className="px-3 py-2.5 text-right text-fg">{o.amount}</td>
                      <td className="px-3 py-2.5 text-right text-fg-muted">
                        ${fmtPrice(o.price * o.amount, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-sans text-xs text-fg-muted">
                        {o.status}
                        {o.status === "Open" && o.filledPct > 0 ? ` (${o.filledPct}%)` : ""}
                      </td>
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
