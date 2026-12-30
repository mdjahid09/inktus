"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ExchangeClient } from "@nktkas/hyperliquid";
import type { OrderParameters } from "@nktkas/hyperliquid/api/exchange";
import { formatPrice, formatSize } from "@nktkas/hyperliquid/utils";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { toast } from "sonner";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { useAccount, useWalletClient } from "wagmi";
import { PairLogo } from "@/components/PairLogo";
import { PerpOrderTicket } from "@/components/PerpOrderTicket";
import { PerpTradingChart } from "@/components/PerpTradingChart";
import {
  useHyperliquidAccount,
  type LivePerpOpenOrder,
  type LivePerpPosition,
} from "@/hooks/useHyperliquidAccount";
import {
  useHyperliquidMarket,
  useHyperliquidPerpUniverse,
} from "@/hooks/useHyperliquidMarket";
import {
  clearStoredAgentKey,
  createUserExchangeClient,
  formatHlError,
  getHlCoinForPriceKey,
  getHlHttpTransport,
  getHlInfoClient,
  getStoredAgentKey,
  HL_BUILDER_ADDRESS,
  HL_BUILDER_FEE_TENTHS_BPS,
  HL_BUILDER_MAX_FEE_RATE,
  loadHlAssetCatalog,
  saveStoredAgentKey,
  type HlAssetMeta,
  type PerpTimeframe,
} from "@/lib/hyperliquid";
import {
  computeDynamicPrecision,
  fmtCompactUsd,
  fmtPrice,
  PERP_MARKETS,
  type PerpMarket,
} from "@/lib/showcaseMarkets";

const MIN_ORDER_NOTIONAL_USD = 10;

function computeNextFundingCountdown(): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const remaining = 3600 - (nowSec % 3600);
  const h = String(Math.floor(remaining / 3600)).padStart(2, "0");
  const m = String(Math.floor((remaining % 3600) / 60)).padStart(2, "0");
  const s = String(remaining % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

export default function PerpPage() {
  const [marketId, setMarketId] = useState<string>(PERP_MARKETS[0].id);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [pairSearch, setPairSearch] = useState("");
  const [timeframe, setTimeframe] = useState<PerpTimeframe>("15m");
  const [bookTab, setBookTab] = useState<"book" | "trades">("book");
  const [bottomTab, setBottomTab] = useState<"positions" | "orders" | "history">("positions");

  const [side, setSide] = useState<"long" | "short">("long");
  const [marginMode, setMarginMode] = useState<"cross" | "isolated">("cross");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [leverage, setLeverage] = useState<number>(5);
  const [limitPriceInput, setLimitPriceInput] = useState<string>("");
  const [marginInput, setMarginInput] = useState<string>("");
  const [tpInput, setTpInput] = useState<string>("");
  const [slInput, setSlInput] = useState<string>("");
  const [showTpSl, setShowTpSl] = useState(false);
  const [fundingCountdown, setFundingCountdown] = useState<string>("00:00:00");
  const [orderError, setOrderError] = useState<string | null>(null);

  const [assetCatalog, setAssetCatalog] = useState<Map<string, HlAssetMeta> | null>(null);
  const [agentAccount, setAgentAccount] = useState<PrivateKeyAccount | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [cancellingOid, setCancellingOid] = useState<number | null>(null);
  const [closingPosId, setClosingPosId] = useState<string | null>(null);

  const pairMenuRef = useRef<HTMLDivElement>(null);
  const lastSeededMarketRef = useRef<string | null>(null);
  const syncedLevMarketRef = useRef<string | null>(null);

  const { address, isConnected } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { openConnectModal } = useConnectModal();

  // Live Hyperliquid L1 perpetuals universe (`metaAndAssetCtxs` REST + `allMids` WS)
  const { ctxsByCoin, isLoading: universeLoading } = useHyperliquidPerpUniverse();

  // Load Hyperliquid asset metadata catalog (`assetId`, `szDecimals`, `maxLeverage`) once per session
  useEffect(() => {
    let cancelled = false;
    void loadHlAssetCatalog()
      .then((catalog) => {
        if (!cancelled) setAssetCatalog(catalog);
      })
      .catch(() => {
        // retry lazily during order submission if initial load fails
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate all 14 perpetual markets directly from live Hyperliquid L1 contexts (zero mock/static prices)
  const perps: PerpMarket[] = useMemo(() => {
    return PERP_MARKETS.map((meta) => {
      const coin = getHlCoinForPriceKey(meta.priceKey, assetCatalog);
      const ctx = ctxsByCoin[coin];
      const hlMeta = assetCatalog?.get(coin);
      if (!ctx) {
        return {
          ...meta,
          maxLeverage: hlMeta?.maxLeverage ?? meta.maxLeverage,
          sizeDecimals: hlMeta?.szDecimals ?? meta.sizeDecimals,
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
      const prec = computeDynamicPrecision(ctx.markPx);
      return {
        ...meta,
        maxLeverage: hlMeta?.maxLeverage ?? meta.maxLeverage,
        sizeDecimals: hlMeta?.szDecimals ?? meta.sizeDecimals,
        priceDecimals: prec.priceDecimals,
        tickSize: prec.tickSize,
        markPrice: ctx.markPx,
        indexPrice: ctx.oraclePx,
        change24h: ctx.change24h,
        high24h: null,
        low24h: null,
        volume24hUsd: ctx.volume24hUsd,
        openInterestUsd: ctx.openInterestUsd,
        fundingRate8h: ctx.funding8h,
        priceSource: "hyperliquid",
      };
    });
  }, [ctxsByCoin, assetCatalog]);

  const baseMarket: PerpMarket = useMemo(
    () => perps.find((m) => m.id === marketId) ?? perps[0],
    [perps, marketId],
  );

  const hlCoin = useMemo(
    () => getHlCoinForPriceKey(baseMarket.priceKey, assetCatalog),
    [baseMarket.priceKey, assetCatalog],
  );
  const assetMeta = assetCatalog?.get(hlCoin) ?? null;
  const effectiveMaxLeverage = assetMeta?.maxLeverage ?? baseMarket.maxLeverage;
  const effectiveSzDecimals = assetMeta?.szDecimals ?? baseMarket.sizeDecimals;

  // Live Hyperliquid active market streams: `activeAssetCtx`, `l2Book`, `trades`, `candleSnapshot` + `candle` WS
  const {
    assetCtx,
    candles,
    latestCandle,
    candlesRevision,
    orderbook,
    trades: recentTrades,
    flash,
    isLoadingCtx,
    isLoadingCandles,
    isLoadingBook,
    wsConnected,
    connectionStatus,
    error: marketError,
    retry: retryMarketFeed,
  } = useHyperliquidMarket(hlCoin, timeframe, 9);

  // Merge active `activeAssetCtx` WS stream onto the active market for sub-second telemetry accuracy
  const market: PerpMarket = useMemo(() => {
    const liveMark = assetCtx?.markPx ?? orderbook.midPrice ?? baseMarket.markPrice;
    const prec = liveMark !== null ? computeDynamicPrecision(liveMark) : null;
    return {
      ...baseMarket,
      priceDecimals: prec ? prec.priceDecimals : baseMarket.priceDecimals,
      tickSize: prec ? prec.tickSize : baseMarket.tickSize,
      markPrice: liveMark,
      indexPrice: assetCtx?.oraclePx ?? baseMarket.indexPrice,
      change24h: assetCtx?.change24h ?? baseMarket.change24h,
      fundingRate8h: assetCtx?.funding8h ?? baseMarket.fundingRate8h,
      openInterestUsd: assetCtx?.openInterestUsd ?? baseMarket.openInterestUsd,
      volume24hUsd: assetCtx?.volume24hUsd ?? baseMarket.volume24hUsd,
    };
  }, [baseMarket, assetCtx, orderbook.midPrice]);

  const effectiveFunding1h = assetCtx?.funding1h ?? (market.fundingRate8h !== null ? market.fundingRate8h / 8 : null);

  // Live Hyperliquid user account state (margin, Spot vs Perp collateral, positions, open orders, fills)
  const {
    accountValueUsd,
    availableMarginUsd,
    perpCollateralUsd,
    spotUsdcAvailableUsd,
    portfolioMarginEnabled,
    positions,
    openOrders,
    fills,
    activeAssetLeverage,
    extraAgents,
    builderFeeApproved,
    isLoading: accountLoading,
    refetch: refetchAccount,
  } = useHyperliquidAccount(address, hlCoin);

  // Sync verified session agent from sessionStorage whenever connected wallet or approved agents change
  useEffect(() => {
    if (!address) {
      setAgentAccount(null);
      return;
    }
    const storedKey = getStoredAgentKey(address);
    if (!storedKey) {
      setAgentAccount(null);
      return;
    }
    try {
      const derived = privateKeyToAccount(storedKey);
      if (extraAgents.length > 0) {
        const now = Date.now();
        const isRegistered = extraAgents.some(
          (ag) =>
            ag.address.toLowerCase() === derived.address.toLowerCase() &&
            (ag.validUntil === null || ag.validUntil > now),
        );
        if (isRegistered) {
          setAgentAccount(derived);
        } else {
          clearStoredAgentKey(address);
          setAgentAccount(null);
        }
      } else {
        // Wait for extraAgents verification or keep optimistic only if explicitly created this session
        setAgentAccount((prev) =>
          prev && prev.address.toLowerCase() === derived.address.toLowerCase() ? prev : null,
        );
      }
    } catch {
      clearStoredAgentKey(address);
      setAgentAccount(null);
    }
  }, [address, extraAgents]);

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

  // Reset limit price, clear stale order error, & clamp leverage on market switch
  useEffect(() => {
    lastSeededMarketRef.current = null;
    syncedLevMarketRef.current = null;
    setLimitPriceInput("");
    setOrderError(null);
    setLeverage((prev) => Math.min(prev, effectiveMaxLeverage));
  }, [market.id, effectiveMaxLeverage]);

  // Sync leverage & cross/isolated mode once live activeAssetData arrives for this market
  useEffect(() => {
    if (!activeAssetLeverage) return;
    if (syncedLevMarketRef.current === `${address ?? ""}-${hlCoin}`) return;
    syncedLevMarketRef.current = `${address ?? ""}-${hlCoin}`;
    setMarginMode(activeAssetLeverage.mode);
    setLeverage(Math.min(activeAssetLeverage.value, effectiveMaxLeverage));
  }, [activeAssetLeverage, address, hlCoin, effectiveMaxLeverage]);

  // Prefer live Hyperliquid L1 mark/mid price so chart, book, header, and order ticket stay 100% aligned
  const effectiveMarkPrice = market.markPrice;
  const isFeedLoading = isLoadingCtx && isLoadingBook && effectiveMarkPrice === null;

  // Seed limit price input once live mark/mid price arrives for this market
  useEffect(() => {
    if (effectiveMarkPrice !== null && lastSeededMarketRef.current !== market.id) {
      lastSeededMarketRef.current = market.id;
      setLimitPriceInput(effectiveMarkPrice.toFixed(market.priceDecimals));
    }
  }, [market.id, effectiveMarkPrice, market.priceDecimals]);

  // Real UTC hourly Hyperliquid funding countdown timer
  useEffect(() => {
    setFundingCountdown(computeNextFundingCountdown());
    const id = window.setInterval(() => {
      setFundingCountdown(computeNextFundingCountdown());
    }, 1_000);
    return () => window.clearInterval(id);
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

  const liveMarkById = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of perps) {
      if (p.markPrice !== null) map.set(p.id, p.markPrice);
    }
    if (effectiveMarkPrice !== null) {
      map.set(market.id, effectiveMarkPrice);
    }
    return map;
  }, [perps, market.id, effectiveMarkPrice]);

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

  /**
   * Ensures an EIP-712 approved Hyperliquid session agent is active for the connected wallet.
   * Prompts `approveAgent` (and optional `approveBuilderFee` if `NEXT_PUBLIC_HL_BUILDER_ADDRESS` is set)
   * on the user's current EVM chain via `useWalletClient()`, then returns an L1-signing `ExchangeClient`.
   */
  const ensureExchangeClient = useCallback(async (): Promise<{
    exchange: ExchangeClient;
    useBuilder: boolean;
  }> => {
    if (!address) throw new Error("Connect your wallet first.");

    let currentAgent = agentAccount;
    let builderApprovedNow = builderFeeApproved;

    if (!currentAgent) {
      if (!walletClient) {
        throw new Error("Wallet signer is not ready yet. Please try again in a moment.");
      }

      const pk = generatePrivateKey();
      const newAgent = privateKeyToAccount(pk);
      const userExchange = createUserExchangeClient(walletClient);

      setBusyLabel("Sign EIP-712 to enable trading…");
      const enableToastId = toast.loading("Sign EIP-712 in wallet to enable Hyperliquid trading…");
      try {
        await userExchange.approveAgent({
          agentAddress: newAgent.address,
          agentName: "Kortex",
        });
        saveStoredAgentKey(address, pk);
        setAgentAccount(newAgent);
        currentAgent = newAgent;
        toast.success("Hyperliquid trading session enabled", { id: enableToastId });
      } catch (err) {
        toast.error(formatHlError(err, "Failed to enable Hyperliquid trading session"), {
          id: enableToastId,
        });
        throw err;
      }
    }

    if (HL_BUILDER_ADDRESS && !builderApprovedNow && walletClient) {
      setBusyLabel("Approve builder fee (EIP-712)…");
      const bfToastId = toast.loading("Approve optional builder fee in wallet…");
      try {
        const userExchange = createUserExchangeClient(walletClient);
        await userExchange.approveBuilderFee({
          builder: HL_BUILDER_ADDRESS,
          maxFeeRate: HL_BUILDER_MAX_FEE_RATE,
        });
        builderApprovedNow = true;
        toast.success("Builder fee approved", { id: bfToastId });
      } catch (err) {
        toast.dismiss(bfToastId);
        // Optional builder fee approval failure shouldn't block trading if rejected; submit without builder
        builderApprovedNow = false;
      }
    }

    const exchange = new ExchangeClient({
      transport: getHlHttpTransport(),
      wallet: currentAgent,
    });

    return {
      exchange,
      useBuilder: Boolean(HL_BUILDER_ADDRESS && builderApprovedNow),
    };
  }, [address, agentAccount, builderFeeApproved, walletClient]);

  const handleEnableSessionClick = async () => {
    if (!isConnected) {
      openConnectModal?.();
      return;
    }
    try {
      await ensureExchangeClient();
      void refetchAccount();
    } catch {
      // handled by toast
    } finally {
      setBusyLabel(null);
    }
  };

  const handleDisconnectSession = () => {
    if (address) clearStoredAgentKey(address);
    setAgentAccount(null);
    toast.message("Cleared local Hyperliquid trading session.");
  };

  const resolveCatalogAndAsset = useCallback(
    async (coinName: string): Promise<HlAssetMeta> => {
      const catalog = assetCatalog ?? (await loadHlAssetCatalog());
      if (!assetCatalog) setAssetCatalog(catalog);
      const found = catalog.get(coinName);
      if (!found) {
        throw new Error(`Hyperliquid asset metadata not found for ${coinName}.`);
      }
      return found;
    },
    [assetCatalog],
  );

  const leverageDiffers = Boolean(
    isConnected &&
      activeAssetLeverage &&
      (activeAssetLeverage.value !== leverage || activeAssetLeverage.mode !== marginMode),
  );

  const handleApplyLeverage = async () => {
    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }
    try {
      const meta = await resolveCatalogAndAsset(hlCoin);
      const { exchange } = await ensureExchangeClient();
      setBusyLabel(`Updating leverage to ${leverage}x…`);
      const tid = toast.loading(`Updating ${market.pair} to ${leverage}x ${marginMode}…`);
      try {
        await exchange.updateLeverage({
          asset: meta.assetId,
          isCross: marginMode === "cross",
          leverage,
        });
        toast.success(`${market.pair} leverage set to ${leverage}x (${marginMode})`, { id: tid });
        await refetchAccount();
      } catch (err) {
        toast.error(formatHlError(err, "Failed to update leverage"), { id: tid });
      }
    } catch {
      // handled
    } finally {
      setBusyLabel(null);
    }
  };

  const entryPrice =
    orderType === "market"
      ? (side === "long" ? orderbook.bestAsk : orderbook.bestBid) ?? effectiveMarkPrice ?? 0
      : Math.max(0, Number(limitPriceInput) || 0);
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

  // Approximate liquidation estimate (0.5% maintenance margin buffer)
  const estLiqPrice = useMemo(() => {
    if (entryPrice <= 0 || leverage <= 0) return 0;
    const maint = 0.005;
    const delta = 1 / leverage - maint;
    if (side === "long") return Math.max(0, entryPrice * (1 - Math.max(0.01, delta)));
    return entryPrice * (1 + Math.max(0.01, delta));
  }, [entryPrice, leverage, side]);

  const handleTransferUsdClass = useCallback(
    async (amount: string, toPerp: boolean): Promise<boolean> => {
      if (!isConnected || !address) {
        openConnectModal?.();
        return false;
      }
      if (!walletClient) {
        toast.error("Wallet signer is not ready yet. Please try again in a moment.");
        return false;
      }
      const userExchange = createUserExchangeClient(walletClient);
      const directionLabel = toPerp ? "HL Spot → Perp Collateral" : "Perp Collateral → HL Spot";
      const tid = toast.loading(`Signing EIP-712 transfer ($${amount} USDC: ${directionLabel})…`);
      try {
        await userExchange.usdClassTransfer({
          amount,
          toPerp,
        });
        toast.success(`Transferred $${amount} USDC (${directionLabel})`, { id: tid });
        setOrderError(null);
        await refetchAccount();
        return true;
      } catch (err) {
        toast.error(formatHlError(err, "USDC transfer failed"), { id: tid });
        return false;
      }
    },
    [isConnected, address, walletClient, openConnectModal, refetchAccount],
  );

  const activeMarketPosition = useMemo(
    () =>
      positions.find(
        (p) => p.coin.toLowerCase() === hlCoin.toLowerCase() || p.marketId === market.id,
      ) ?? null,
    [positions, hlCoin, market.id],
  );

  const handleSizeUsdChange = (rawNotional: string) => {
    const clean = rawNotional.replace(/[^0-9.]/g, "");
    setOrderError(null);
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
    if (!isConnected || availableMarginUsd === null || availableMarginUsd <= 0) return;
    setOrderError(null);
    const usable = pct === 100 ? availableMarginUsd * 0.995 : (availableMarginUsd * pct) / 100;
    setMarginInput(usable.toFixed(2));
  };

  const handleOpenPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError(null);

    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }

    if (availableMarginUsd !== null && availableMarginUsd <= 0) {
      const msg =
        spotUsdcAvailableUsd !== null && spotUsdcAvailableUsd > 0
          ? `Perp collateral is $0.00 USDC ($${fmtPrice(spotUsdcAvailableUsd, 2)} available in HL Spot). Use Add funds to transfer to Perps.`
          : "No available Hyperliquid USDC collateral ($0.00). Click Add funds to deposit before placing an order.";
      setOrderError(msg);
      toast.error(msg);
      return;
    }

    if (parsedMargin <= 0 || entryPrice <= 0) {
      const msg = "Enter a valid margin amount and price.";
      setOrderError(msg);
      toast.error(msg);
      return;
    }

    if (notionalUsd < MIN_ORDER_NOTIONAL_USD) {
      const msg = `Hyperliquid minimum order value is $${MIN_ORDER_NOTIONAL_USD} USD.`;
      setOrderError(msg);
      toast.error(msg);
      return;
    }

    if (availableMarginUsd !== null && parsedMargin > availableMarginUsd) {
      const msg = `Margin ($${fmtPrice(parsedMargin, 2)}) exceeds available Hyperliquid collateral ($${fmtPrice(availableMarginUsd, 2)} USDC).`;
      setOrderError(msg);
      toast.error(msg);
      return;
    }

    const isLong = side === "long";
    if (showTpSl) {
      if (parsedTp > 0 && (isLong ? parsedTp <= entryPrice : parsedTp >= entryPrice)) {
        toast.error(
          isLong ? "Take Profit must be above entry price for a Long." : "Take Profit must be below entry price for a Short.",
        );
        return;
      }
      if (parsedSl > 0 && (isLong ? parsedSl >= entryPrice : parsedSl <= entryPrice)) {
        toast.error(
          isLong ? "Stop Loss must be below entry price for a Long." : "Stop Loss must be above entry price for a Short.",
        );
        return;
      }
    }

    try {
      const meta = await resolveCatalogAndAsset(hlCoin);
      const { exchange, useBuilder } = await ensureExchangeClient();

      // Sync leverage & cross/isolated mode on Hyperliquid first if needed
      if (
        !activeAssetLeverage ||
        activeAssetLeverage.value !== leverage ||
        activeAssetLeverage.mode !== marginMode
      ) {
        setBusyLabel(`Setting ${leverage}x ${marginMode}…`);
        await exchange.updateLeverage({
          asset: meta.assetId,
          isCross: marginMode === "cross",
          leverage,
        });
      }

      // Compute Hyperliquid tick/lot-formatted size and price
      const rawExecutionPrice =
        orderType === "market"
          ? isLong
            ? (orderbook.bestAsk ?? entryPrice) * 1.05
            : (orderbook.bestBid ?? entryPrice) * 0.95
          : entryPrice;

      let formattedPrice: string;
      let formattedSize: string;
      try {
        formattedPrice = formatPrice(rawExecutionPrice, meta.szDecimals, "perp");
        formattedSize = formatSize(sizeBase, meta.szDecimals);
      } catch (err) {
        toast.error(formatHlError(err, "Order size or price is too small for this market's tick/lot size."));
        return;
      }

      const ordersPayload: OrderParameters["orders"] = [
        {
          a: meta.assetId,
          b: isLong,
          p: formattedPrice,
          s: formattedSize,
          r: false,
          t: {
            limit: {
              tif: orderType === "market" ? "FrontendMarket" : "Gtc",
            },
          },
        },
      ];

      let grouping: "na" | "normalTpsl" = "na";
      if (showTpSl && (parsedTp > 0 || parsedSl > 0)) {
        grouping = "normalTpsl";
        if (parsedTp > 0) {
          const tpPx = formatPrice(parsedTp, meta.szDecimals, "perp");
          ordersPayload.push({
            a: meta.assetId,
            b: !isLong,
            p: tpPx,
            s: formattedSize,
            r: true,
            t: { trigger: { isMarket: true, triggerPx: tpPx, tpsl: "tp" } },
          });
        }
        if (parsedSl > 0) {
          const slPx = formatPrice(parsedSl, meta.szDecimals, "perp");
          ordersPayload.push({
            a: meta.assetId,
            b: !isLong,
            p: slPx,
            s: formattedSize,
            r: true,
            t: { trigger: { isMarket: true, triggerPx: slPx, tpsl: "sl" } },
          });
        }
      }

      setBusyLabel("Submitting order to Hyperliquid…");
      const orderToastId = toast.loading(
        `Submitting ${side.toUpperCase()} ${leverage}x ${market.pair} (${formattedSize} ${market.base})…`,
      );

      try {
        const res = await exchange.order({
          orders: ordersPayload,
          grouping,
          ...(useBuilder && HL_BUILDER_ADDRESS
            ? { builder: { b: HL_BUILDER_ADDRESS, f: HL_BUILDER_FEE_TENTHS_BPS } }
            : {}),
        });

        const firstStatus = res.response.data.statuses[0];
        if (typeof firstStatus === "object" && firstStatus !== null && "filled" in firstStatus) {
          toast.success(
            `Filled ${side.toUpperCase()} ${firstStatus.filled.totalSz} ${market.base} @ $${fmtPrice(Number(firstStatus.filled.avgPx), market.priceDecimals)}`,
            { id: orderToastId },
          );
          setBottomTab("positions");
        } else if (typeof firstStatus === "object" && firstStatus !== null && "resting" in firstStatus) {
          toast.success(
            `Limit ${side.toUpperCase()} placed on ${market.pair} @ $${formattedPrice} (#${firstStatus.resting.oid})`,
            { id: orderToastId },
          );
          setBottomTab("orders");
        } else {
          toast.success(`Order accepted on ${market.pair}`, { id: orderToastId });
        }

        setMarginInput("");
        await refetchAccount();
      } catch (err) {
        toast.error(formatHlError(err, "Order rejected by Hyperliquid"), { id: orderToastId });
      }
    } catch {
      // session/catalog error already toasted
    } finally {
      setBusyLabel(null);
    }
  };

  const closePosition = async (pos: LivePerpPosition) => {
    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }

    setClosingPosId(pos.id);
    try {
      const meta = await resolveCatalogAndAsset(pos.coin);
      const { exchange, useBuilder } = await ensureExchangeClient();

      // Fetch live top-of-book for the exact position coin so closing another pair uses its true price
      let refPx = (pos.marketId ? liveMarkById.get(pos.marketId) : undefined) ?? pos.entryPrice;
      try {
        const book = await getHlInfoClient().l2Book({ coin: pos.coin });
        if (book?.levels) {
          const bestBid = book.levels[0][0] ? Number(book.levels[0][0].px) : null;
          const bestAsk = book.levels[1][0] ? Number(book.levels[1][0].px) : null;
          if (pos.side === "long" && bestBid) refPx = bestBid;
          if (pos.side === "short" && bestAsk) refPx = bestAsk;
        }
      } catch {
        // fall back to mark/entry
      }

      const closeIsBuy = pos.side === "short";
      const slipPx = closeIsBuy ? refPx * 1.05 : refPx * 0.95;
      const formattedPx = formatPrice(slipPx, meta.szDecimals, "perp");
      const formattedSz = formatSize(pos.sizeBase, meta.szDecimals);

      const tid = toast.loading(`Closing ${pos.pair} (${formattedSz} ${pos.base})…`);
      try {
        const res = await exchange.order({
          orders: [
            {
              a: meta.assetId,
              b: closeIsBuy,
              p: formattedPx,
              s: formattedSz,
              r: true,
              t: { limit: { tif: "FrontendMarket" } },
            },
          ],
          grouping: "na",
          ...(useBuilder && HL_BUILDER_ADDRESS
            ? { builder: { b: HL_BUILDER_ADDRESS, f: HL_BUILDER_FEE_TENTHS_BPS } }
            : {}),
        });

        const st = res.response.data.statuses[0];
        if (typeof st === "object" && st !== null && "filled" in st) {
          toast.success(
            `Closed ${pos.pair} (${st.filled.totalSz} @ $${fmtPrice(Number(st.filled.avgPx), 2)})`,
            { id: tid },
          );
        } else {
          toast.success(`Close order submitted for ${pos.pair}`, { id: tid });
        }
        await refetchAccount();
      } catch (err) {
        toast.error(formatHlError(err, `Failed to close ${pos.pair}`), { id: tid });
      }
    } catch {
      // handled
    } finally {
      setClosingPosId(null);
      setBusyLabel(null);
    }
  };

  const cancelOrder = async (ord: LivePerpOpenOrder) => {
    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }

    setCancellingOid(ord.oid);
    try {
      const meta = await resolveCatalogAndAsset(ord.coin);
      const { exchange } = await ensureExchangeClient();

      const tid = toast.loading(`Cancelling ${ord.pair} order #${ord.oid}…`);
      try {
        await exchange.cancel({
          cancels: [{ a: meta.assetId, o: ord.oid }],
        });
        toast.success(`Cancelled ${ord.pair} order #${ord.oid}`, { id: tid });
        await refetchAccount();
      } catch (err) {
        toast.error(formatHlError(err, `Failed to cancel order #${ord.oid}`), { id: tid });
      }
    } catch {
      // handled
    } finally {
      setCancellingOid(null);
      setBusyLabel(null);
    }
  };

  const isUp = (market.change24h ?? 0) >= 0;
  const submitting = busyLabel !== null;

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
                      {effectiveMaxLeverage}x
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
                                {m.markPrice !== null ? (
                                  `$${fmtPrice(m.markPrice, m.priceDecimals)}`
                                ) : universeLoading ? (
                                  <span className="inline-block h-3.5 w-14 animate-pulse rounded bg-panel-2" />
                                ) : (
                                  "—"
                                )}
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
                  effectiveMarkPrice === null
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
                {effectiveMarkPrice !== null ? (
                  `$${fmtPrice(effectiveMarkPrice, market.priceDecimals)}`
                ) : isFeedLoading ? (
                  <span className="inline-block h-6 w-28 animate-pulse rounded-md bg-panel-2" />
                ) : (
                  "—"
                )}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-fg-subtle">
                Index{" "}
                {market.indexPrice !== null
                  ? `$${fmtPrice(market.indexPrice, market.priceDecimals)}`
                  : isFeedLoading
                    ? "…"
                    : "—"}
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
              label="Funding (1h) / Countdown"
              value={
                effectiveFunding1h !== null
                  ? `${effectiveFunding1h >= 0 ? "+" : ""}${effectiveFunding1h.toFixed(4)}% · ${fundingCountdown}`
                  : `— · ${fundingCountdown}`
              }
              tone={
                effectiveFunding1h === null
                  ? undefined
                  : effectiveFunding1h >= 0
                    ? "up"
                    : "down"
              }
            />
            <StatCell label="Open Interest" value={fmtCompactUsd(market.openInterestUsd)} />
            <StatCell label="24h Volume" value={fmtCompactUsd(market.volume24hUsd)} />
            <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
              {connectionStatus === "offline" && (
                <button
                  type="button"
                  onClick={retryMarketFeed}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-down transition hover:bg-rose-500/20 cursor-pointer"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                  Retry
                </button>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-[11px] font-semibold text-fg-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsConnected
                      ? "bg-emerald-500 dark:bg-emerald-400"
                      : connectionStatus === "offline"
                        ? "bg-rose-500"
                        : "bg-amber-500 animate-pulse"
                  }`}
                />
                {wsConnected
                  ? "Hyperliquid L1"
                  : connectionStatus === "connecting"
                    ? "Connecting…"
                    : connectionStatus === "reconnecting"
                      ? "Reconnecting…"
                      : "Disconnected"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Column Trading Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Interactive TradingView Lightweight-Charts Perp Chart */}
        <div className="xl:col-span-6">
          <PerpTradingChart
            pair={market.pair}
            baseSymbol={market.base}
            candles={candles}
            latestCandle={latestCandle}
            candlesRevision={candlesRevision}
            priceDecimals={market.priceDecimals}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            markPrice={effectiveMarkPrice}
            change24h={market.change24h}
            loading={isLoadingCandles}
            connectionStatus={connectionStatus}
            error={marketError}
            onRetry={retryMarketFeed}
          />
        </div>

        {/* Middle: Live Hyperliquid L2 Orderbook & Recent Trades */}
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
            <span className="font-mono text-[11px] text-fg-subtle">
              {orderbook.spreadPct > 0 ? `Spr ${orderbook.spreadPct.toFixed(3)}%` : "USDC"}
            </span>
          </div>

          {bookTab === "book" ? (
            <div className="flex flex-1 flex-col justify-between font-mono tabular-nums text-xs">
              <div className="mb-1.5 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Price</span>
                <span className="text-right">Size</span>
                <span className="text-right">Total</span>
              </div>

              {isLoadingBook && orderbook.asks.length === 0 && orderbook.bids.length === 0 ? (
                <div className="space-y-1.5 py-4">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="h-5 animate-pulse rounded bg-panel-2/70" />
                  ))}
                </div>
              ) : orderbook.asks.length === 0 && orderbook.bids.length === 0 ? (
                <div className="my-auto flex flex-col items-center gap-2.5 py-12 text-center font-sans text-xs text-fg-subtle">
                  <span>
                    {connectionStatus === "reconnecting"
                      ? `Reconnecting ${market.pair} orderbook…`
                      : `Orderbook unavailable for ${market.pair}.`}
                  </span>
                  <button
                    type="button"
                    onClick={retryMarketFeed}
                    className="rounded-lg border border-line bg-panel-2 px-3 py-1 text-[11px] font-semibold text-fg transition hover:border-[#8B2CF5]/45 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <>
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
                          {lvl.size.toFixed(effectiveSzDecimals)}
                        </span>
                        <span className="relative z-10 text-right text-fg-subtle">
                          {lvl.total.toFixed(Math.min(2, effectiveSzDecimals))}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="my-2 flex items-center justify-between rounded-lg border border-line/70 bg-panel-2/70 px-2.5 py-1.5">
                    <span
                      className={`text-sm font-extrabold ${
                        effectiveMarkPrice === null ? "text-fg-subtle" : isUp ? "text-up" : "text-down"
                      }`}
                    >
                      {effectiveMarkPrice !== null ? `$${fmtPrice(effectiveMarkPrice, market.priceDecimals)}` : "—"}
                    </span>
                    <span className="text-[11px] text-fg-subtle">Mid</span>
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
                          {lvl.size.toFixed(effectiveSzDecimals)}
                        </span>
                        <span className="relative z-10 text-right text-fg-subtle">
                          {lvl.total.toFixed(Math.min(2, effectiveSzDecimals))}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="font-mono tabular-nums text-xs">
              <div className="mb-1.5 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Price</span>
                <span className="text-right">Size</span>
                <span className="text-right">Time</span>
              </div>
              <div className="max-h-[340px] space-y-1 overflow-y-auto pr-0.5">
                {recentTrades.length === 0 ? (
                  <div className="py-12 text-center font-sans text-xs text-fg-subtle">
                    {isLoadingBook ? "Loading live trades…" : "Waiting for live trades…"}
                  </div>
                ) : (
                  recentTrades.map((t) => (
                    <div key={t.id} className="grid grid-cols-3 items-center py-0.5">
                      <span className={t.side === "buy" ? "font-semibold text-up" : "font-semibold text-down"}>
                        {fmtPrice(t.price, market.priceDecimals)}
                      </span>
                      <span className="text-right text-fg">{t.size.toFixed(effectiveSzDecimals)}</span>
                      <span className="text-right text-fg-subtle">{t.time}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: BTC-PERP Layout Live Hyperliquid Order Ticket + Add Funds Deposit Modal */}
        <PerpOrderTicket
          market={market}
          isConnected={isConnected}
          walletAddress={address}
          side={side}
          onSideChange={(next) => {
            setSide(next);
            setOrderError(null);
          }}
          marginMode={marginMode}
          onMarginModeChange={setMarginMode}
          orderType={orderType}
          onOrderTypeChange={(next) => {
            setOrderType(next);
            setOrderError(null);
          }}
          leverage={leverage}
          effectiveMaxLeverage={effectiveMaxLeverage}
          leverageDiffers={leverageDiffers}
          onLeverageChange={setLeverage}
          onApplyLeverage={handleApplyLeverage}
          limitPriceInput={limitPriceInput}
          onLimitPriceChange={(val) => {
            setLimitPriceInput(val);
            setOrderError(null);
          }}
          effectiveMarkPrice={effectiveMarkPrice}
          estFillPrice={entryPrice}
          marginInput={marginInput}
          onMarginInputChange={(val) => {
            setMarginInput(val);
            setOrderError(null);
          }}
          notionalUsd={notionalUsd}
          onSizeUsdChange={handleSizeUsdChange}
          sizeBase={sizeBase}
          effectiveSzDecimals={effectiveSzDecimals}
          estLiqPrice={estLiqPrice}
          estFeeUsd={estFeeUsd}
          showTpSl={showTpSl}
          onToggleTpSl={() => setShowTpSl((v) => !v)}
          tpInput={tpInput}
          slInput={slInput}
          onTpInputChange={setTpInput}
          onSlInputChange={setSlInput}
          estTpPnl={estTpPnl}
          estSlPnl={estSlPnl}
          availableMarginUsd={availableMarginUsd}
          perpCollateralUsd={perpCollateralUsd}
          spotUsdcAvailableUsd={spotUsdcAvailableUsd}
          portfolioMarginEnabled={portfolioMarginEnabled}
          accountLoading={accountLoading}
          activePosition={activeMarketPosition}
          sessionActive={Boolean(agentAccount)}
          submitting={submitting}
          busyLabel={busyLabel}
          validationError={orderError}
          onApplyMarginPct={applyMarginPct}
          onEnableSession={handleEnableSessionClick}
          onDisconnectSession={handleDisconnectSession}
          onConnectWallet={() => openConnectModal?.()}
          onSubmitOrder={handleOpenPosition}
          onTransferUsdClass={handleTransferUsdClass}
          onRefreshAccount={refetchAccount}
        />
      </div>

      {/* Bottom Open Positions / Open Orders / Trade History Panel */}
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "positions", label: `Open Positions (${positions.length})` },
                { id: "orders", label: `Open Orders (${openOrders.length})` },
                { id: "history", label: `Trade History (${fills.length})` },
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
          <div className="flex items-center gap-3 font-mono tabular-nums text-xs text-fg-subtle">
            {isConnected ? (
              <>
                {accountValueUsd !== null && (
                  <span className="hidden sm:inline">
                    Equity: <strong className="text-fg">${fmtPrice(accountValueUsd, 2)}</strong>
                  </span>
                )}
                <span>
                  Available Margin:{" "}
                  <strong className="text-fg">
                    {availableMarginUsd !== null ? `$${fmtPrice(availableMarginUsd, 2)} USDC` : "—"}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => void refetchAccount()}
                  className="font-sans text-xs font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                >
                  Refresh
                </button>
              </>
            ) : (
              <span className="font-sans text-xs text-fg-subtle">Wallet disconnected</span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          {!isConnected ? (
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
              <p className="text-sm text-fg-muted">
                Connect your wallet to view live Hyperliquid positions, open orders, margin balance, and trade history.
              </p>
              <button
                type="button"
                onClick={() => openConnectModal?.()}
                className="rounded-full bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90 cursor-pointer"
              >
                Connect Wallet
              </button>
            </div>
          ) : bottomTab === "positions" ? (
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
                      {accountLoading
                        ? "Loading Hyperliquid positions…"
                        : "No open Hyperliquid positions for this wallet."}
                    </td>
                  </tr>
                ) : (
                  positions.map((pos) => {
                    const liveMark =
                      (pos.marketId ? liveMarkById.get(pos.marketId) : undefined) ??
                      (pos.sizeBase > 0 ? pos.positionValueUsd / pos.sizeBase : pos.entryPrice);
                    const profit = pos.unrealizedPnlUsd >= 0;
                    const closing = closingPosId === pos.id;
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
                          ${fmtPrice(pos.positionValueUsd, 2)}
                        </td>
                        <td className="px-3 py-3 text-right text-fg-muted">
                          ${fmtPrice(pos.marginUsd, 2)}
                        </td>
                        <td className="px-3 py-3 text-right text-fg">${fmtPrice(pos.entryPrice, 2)}</td>
                        <td className="px-3 py-3 text-right text-fg">${fmtPrice(liveMark, 2)}</td>
                        <td className="px-3 py-3 text-right text-amber-600 dark:text-amber-300">
                          {pos.liqPrice !== null ? `$${fmtPrice(pos.liqPrice, 2)}` : "—"}
                        </td>
                        <td className={`px-3 py-3 text-right font-bold ${profit ? "text-up" : "text-down"}`}>
                          {profit ? "+" : "-"}${fmtPrice(Math.abs(pos.unrealizedPnlUsd), 2)} (
                          {profit ? "+" : ""}
                          {pos.roePct.toFixed(1)}%)
                        </td>
                        <td className="px-4 py-3 text-right font-sans">
                          <button
                            type="button"
                            disabled={closing || submitting}
                            onClick={() => void closePosition(pos)}
                            className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg disabled:opacity-50 cursor-pointer"
                          >
                            {closing ? "Closing…" : "Close"}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : bottomTab === "orders" ? (
            <table className="w-full min-w-[660px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  <th className="px-4 py-2.5">Market</th>
                  <th className="px-3 py-2.5">Side / Type</th>
                  <th className="px-3 py-2.5 text-right">Price</th>
                  <th className="px-3 py-2.5 text-right">Size</th>
                  <th className="px-3 py-2.5 text-right">Time</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                {openOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center font-sans text-sm text-fg-subtle">
                      {accountLoading ? "Loading open orders…" : "No open Hyperliquid orders."}
                    </td>
                  </tr>
                ) : (
                  openOrders.map((o) => {
                    const cancelling = cancellingOid === o.oid;
                    return (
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
                            {o.side}
                          </span>
                          <span className="ml-1.5 text-xs text-fg-subtle">
                            {o.orderType}
                            {o.reduceOnly ? " · Reduce" : ""}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right text-fg">
                          $
                          {fmtPrice(
                            o.isTrigger && o.triggerPrice ? o.triggerPrice : o.limitPrice,
                            2,
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-fg-muted">{o.sizeBase}</td>
                        <td className="px-3 py-2.5 text-right text-xs text-fg-subtle">{o.time}</td>
                        <td className="px-4 py-2.5 text-right font-sans">
                          <button
                            type="button"
                            disabled={cancelling || submitting}
                            onClick={() => void cancelOrder(o)}
                            className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-semibold text-fg-muted transition hover:border-rose-500/50 hover:text-down disabled:opacity-50 cursor-pointer"
                          >
                            {cancelling ? "Cancelling…" : "Cancel"}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[680px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  <th className="px-4 py-2.5">Market</th>
                  <th className="px-3 py-2.5">Direction</th>
                  <th className="px-3 py-2.5 text-right">Fill Price</th>
                  <th className="px-3 py-2.5 text-right">Size</th>
                  <th className="px-3 py-2.5 text-right">Closed PnL</th>
                  <th className="px-3 py-2.5 text-right">Fee</th>
                  <th className="px-4 py-2.5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                {fills.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center font-sans text-sm text-fg-subtle">
                      {accountLoading ? "Loading trade history…" : "No Hyperliquid fills for this wallet yet."}
                    </td>
                  </tr>
                ) : (
                  fills.map((f) => {
                    const hasPnl = f.closedPnlUsd !== 0;
                    const profit = f.closedPnlUsd >= 0;
                    return (
                      <tr key={f.id} className="hover:bg-panel-2/60">
                        <td className="px-4 py-2.5 font-sans font-bold text-fg">{f.pair}</td>
                        <td className="px-3 py-2.5 font-sans">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              f.side === "long"
                                ? "bg-emerald-500/12 text-up"
                                : "bg-rose-500/12 text-down"
                            }`}
                          >
                            {f.dir}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right text-fg">${fmtPrice(f.price, 2)}</td>
                        <td className="px-3 py-2.5 text-right text-fg-muted">{f.sizeBase}</td>
                        <td
                          className={`px-3 py-2.5 text-right font-semibold ${
                            !hasPnl ? "text-fg-subtle" : profit ? "text-up" : "text-down"
                          }`}
                        >
                          {hasPnl
                            ? `${profit ? "+" : "-"}$${fmtPrice(Math.abs(f.closedPnlUsd), 2)}`
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right text-fg-subtle">
                          ${fmtPrice(Math.abs(f.feeUsd), 4)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs text-fg-subtle">{f.time}</td>
                      </tr>
                    );
                  })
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
