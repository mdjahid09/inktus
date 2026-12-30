"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address } from "viem";
import type {
  ActiveAssetDataResponse,
  ClearinghouseStateResponse,
  ExtraAgentsResponse,
  FrontendOpenOrdersResponse,
  SpotClearinghouseStateResponse,
  UserFillsResponse,
} from "@nktkas/hyperliquid/api/info";
import {
  getHlDexForCoin,
  getHlInfoClient,
  HL_BUILDER_ADDRESS,
  HL_BUILDER_FEE_TENTHS_BPS,
  hlCoinToDisplayPair,
} from "@/lib/hyperliquid";

export interface LivePerpPosition {
  id: string;
  coin: string;
  dex: string;
  pair: string;
  marketId?: string;
  base: string;
  side: "long" | "short";
  marginMode: "cross" | "isolated";
  leverage: number;
  sizeBase: number;
  entryPrice: number;
  positionValueUsd: number;
  marginUsd: number;
  liqPrice: number | null;
  unrealizedPnlUsd: number;
  roePct: number;
}

export interface LivePerpOpenOrder {
  id: string;
  oid: number;
  coin: string;
  pair: string;
  side: "long" | "short";
  orderType: string;
  limitPrice: number;
  triggerPrice: number | null;
  sizeBase: number;
  origSizeBase: number;
  reduceOnly: boolean;
  isTrigger: boolean;
  time: string;
  timestamp: number;
}

export interface LivePerpFill {
  id: string;
  oid: number;
  coin: string;
  pair: string;
  side: "long" | "short";
  dir: string;
  price: number;
  sizeBase: number;
  notionalUsd: number;
  closedPnlUsd: number;
  feeUsd: number;
  time: string;
  timestamp: number;
}

export interface ActiveAssetLeverageInfo {
  mode: "cross" | "isolated";
  value: number;
  availableToTradeLong: number;
  availableToTradeShort: number;
}

export interface UseHyperliquidAccountResult {
  accountValueUsd: number | null;
  /** Real tradable USDC collateral for the active market (respects active dex & unified/portfolio margin). */
  availableMarginUsd: number | null;
  /** Direct Hyperliquid Perp clearinghouse withdrawable USDC collateral on the active dex. */
  perpCollateralUsd: number | null;
  /** Hyperliquid Spot USDC available balance (`total - hold`). */
  spotUsdcAvailableUsd: number | null;
  /** Hyperliquid Spot USDC total balance. */
  spotUsdcTotalUsd: number | null;
  /** True when Hyperliquid portfolio / unified margin mode is enabled on the account. */
  portfolioMarginEnabled: boolean;
  totalMarginUsedUsd: number | null;
  positions: LivePerpPosition[];
  openOrders: LivePerpOpenOrder[];
  fills: LivePerpFill[];
  activeAssetLeverage: ActiveAssetLeverageInfo | null;
  extraAgents: ExtraAgentsResponse;
  builderFeeApproved: boolean;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

function formatTs(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function parsePositionsFromState(
  state: ClearinghouseStateResponse | null,
  dex: string,
): LivePerpPosition[] {
  if (!state?.assetPositions) return [];
  const rows: LivePerpPosition[] = [];
  for (const ap of state.assetPositions) {
    const pos = ap.position;
    const szi = Number(pos.szi);
    if (!Number.isFinite(szi) || szi === 0) continue;
    const display = hlCoinToDisplayPair(pos.coin);
    const liq = pos.liquidationPx !== null ? Number(pos.liquidationPx) : null;
    rows.push({
      id: `${dex || "main"}-${pos.coin}`,
      coin: pos.coin,
      dex,
      pair: display.pair,
      marketId: display.marketId,
      base: display.base,
      side: szi > 0 ? "long" : "short",
      marginMode: pos.leverage.type,
      leverage: pos.leverage.value,
      sizeBase: Math.abs(szi),
      entryPrice: Number(pos.entryPx) || 0,
      positionValueUsd: Math.abs(Number(pos.positionValue) || 0),
      marginUsd: Number(pos.marginUsed) || 0,
      liqPrice: liq !== null && Number.isFinite(liq) && liq > 0 ? liq : null,
      unrealizedPnlUsd: Number(pos.unrealizedPnl) || 0,
      roePct: (Number(pos.returnOnEquity) || 0) * 100,
    });
  }
  return rows;
}

function parseOpenOrders(raw: FrontendOpenOrdersResponse | null): LivePerpOpenOrder[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((o) => {
    const display = hlCoinToDisplayPair(o.coin);
    const trig = o.isTrigger ? Number(o.triggerPx) : null;
    return {
      id: `${o.coin}-${o.oid}`,
      oid: o.oid,
      coin: o.coin,
      pair: display.pair,
      side: o.side === "B" ? "long" : "short",
      orderType: o.orderType,
      limitPrice: Number(o.limitPx) || 0,
      triggerPrice: trig !== null && Number.isFinite(trig) && trig > 0 ? trig : null,
      sizeBase: Number(o.sz) || 0,
      origSizeBase: Number(o.origSz) || 0,
      reduceOnly: Boolean(o.reduceOnly),
      isTrigger: Boolean(o.isTrigger),
      time: formatTs(o.timestamp),
      timestamp: o.timestamp,
    };
  });
}

function parseFills(raw: UserFillsResponse | null): LivePerpFill[] {
  if (!Array.isArray(raw)) return [];
  return [...raw]
    .sort((a, b) => b.time - a.time)
    .slice(0, 50)
    .map((f) => {
      const display = hlCoinToDisplayPair(f.coin);
      const px = Number(f.px) || 0;
      const sz = Number(f.sz) || 0;
      return {
        id: `${f.tid}-${f.oid}`,
        oid: f.oid,
        coin: f.coin,
        pair: display.pair,
        side: f.side === "B" ? "long" : "short",
        dir: f.dir || (f.side === "B" ? "Buy" : "Sell"),
        price: px,
        sizeBase: sz,
        notionalUsd: px * sz,
        closedPnlUsd: Number(f.closedPnl) || 0,
        feeUsd: Number(f.fee) || 0,
        time: formatTs(f.time),
        timestamp: f.time,
      };
    });
}

/**
 * Fetches live Hyperliquid account state (margin, positions, open orders, fills,
 * active asset leverage, approved agents, and optional builder fee status) for a connected wallet.
 */
export function useHyperliquidAccount(
  userAddress: Address | undefined,
  activeCoin: string | null,
): UseHyperliquidAccountResult {
  const [accountValueUsd, setAccountValueUsd] = useState<number | null>(null);
  const [availableMarginUsd, setAvailableMarginUsd] = useState<number | null>(null);
  const [perpCollateralUsd, setPerpCollateralUsd] = useState<number | null>(null);
  const [spotUsdcAvailableUsd, setSpotUsdcAvailableUsd] = useState<number | null>(null);
  const [spotUsdcTotalUsd, setSpotUsdcTotalUsd] = useState<number | null>(null);
  const [portfolioMarginEnabled, setPortfolioMarginEnabled] = useState<boolean>(false);
  const [totalMarginUsedUsd, setTotalMarginUsedUsd] = useState<number | null>(null);
  const [positions, setPositions] = useState<LivePerpPosition[]>([]);
  const [openOrders, setOpenOrders] = useState<LivePerpOpenOrder[]>([]);
  const [fills, setFills] = useState<LivePerpFill[]>([]);
  const [activeAssetLeverage, setActiveAssetLeverage] = useState<ActiveAssetLeverageInfo | null>(null);
  const [extraAgents, setExtraAgents] = useState<ExtraAgentsResponse>([]);
  const [builderFeeApproved, setBuilderFeeApproved] = useState<boolean>(!HL_BUILDER_ADDRESS);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchAccount = useCallback(async () => {
    if (!userAddress) {
      setAccountValueUsd(null);
      setAvailableMarginUsd(null);
      setPerpCollateralUsd(null);
      setSpotUsdcAvailableUsd(null);
      setSpotUsdcTotalUsd(null);
      setPortfolioMarginEnabled(false);
      setTotalMarginUsedUsd(null);
      setPositions([]);
      setOpenOrders([]);
      setFills([]);
      setActiveAssetLeverage(null);
      setExtraAgents([]);
      setBuilderFeeApproved(!HL_BUILDER_ADDRESS);
      setError(null);
      setIsLoading(false);
      return;
    }

    const info = getHlInfoClient();

    try {
      const [
        mainStateRes,
        xyzStateRes,
        spotStateRes,
        mainOrdersRes,
        xyzOrdersRes,
        fillsRes,
        agentsRes,
        activeAssetRes,
        builderFeeRes,
      ] = await Promise.allSettled([
        info.clearinghouseState({ user: userAddress }),
        info.clearinghouseState({ user: userAddress, dex: "xyz" }),
        info.spotClearinghouseState({ user: userAddress }),
        info.frontendOpenOrders({ user: userAddress }),
        info.frontendOpenOrders({ user: userAddress, dex: "xyz" }),
        info.userFills({ user: userAddress, aggregateByTime: true }),
        info.extraAgents({ user: userAddress }),
        activeCoin ? info.activeAssetData({ user: userAddress, coin: activeCoin }) : Promise.resolve(null),
        HL_BUILDER_ADDRESS
          ? info.maxBuilderFee({ user: userAddress, builder: HL_BUILDER_ADDRESS })
          : Promise.resolve(null),
      ]);

      if (!mountedRef.current) return;

      const mainState = mainStateRes.status === "fulfilled" ? mainStateRes.value : null;
      const xyzState = xyzStateRes.status === "fulfilled" ? xyzStateRes.value : null;
      const spotState: SpotClearinghouseStateResponse | null =
        spotStateRes.status === "fulfilled" ? spotStateRes.value : null;

      // Parse Hyperliquid Spot USDC balance & portfolio-margin flag
      let parsedSpotUsdcTotal: number | null = null;
      let parsedSpotUsdcAvail: number | null = null;
      const pmEnabled = Boolean(spotState?.portfolioMarginEnabled);
      if (spotState && Array.isArray(spotState.balances)) {
        const usdcEntry = spotState.balances.find(
          (b) => typeof b.coin === "string" && b.coin.toUpperCase() === "USDC",
        );
        const totalNum = usdcEntry ? Number(usdcEntry.total) : 0;
        const holdNum = usdcEntry ? Number(usdcEntry.hold) : 0;
        parsedSpotUsdcTotal = Number.isFinite(totalNum) ? Math.max(0, totalNum) : 0;
        parsedSpotUsdcAvail =
          Number.isFinite(totalNum) && Number.isFinite(holdNum)
            ? Math.max(0, totalNum - holdNum)
            : parsedSpotUsdcTotal;
      }
      setSpotUsdcTotalUsd(parsedSpotUsdcTotal);
      setSpotUsdcAvailableUsd(parsedSpotUsdcAvail);
      setPortfolioMarginEnabled(pmEnabled);

      let parsedActiveAsset: ActiveAssetLeverageInfo | null = null;
      if (activeAssetRes.status === "fulfilled" && activeAssetRes.value) {
        const d: ActiveAssetDataResponse = activeAssetRes.value;
        parsedActiveAsset = {
          mode: d.leverage.type,
          value: d.leverage.value,
          availableToTradeLong: Number(d.availableToTrade[0]) || 0,
          availableToTradeShort: Number(d.availableToTrade[1]) || 0,
        };
      }
      setActiveAssetLeverage(parsedActiveAsset);

      const isXyzCoin = Boolean(activeCoin && getHlDexForCoin(activeCoin) === "xyz");

      if (mainState || xyzState) {
        const mainAcctVal = mainState ? Number(mainState.marginSummary.accountValue) || 0 : 0;
        const xyzAcctVal = xyzState ? Number(xyzState.marginSummary.accountValue) || 0 : 0;
        const mainWithdrawable = mainState ? Math.max(0, Number(mainState.withdrawable) || 0) : 0;
        const xyzWithdrawable = xyzState ? Math.max(0, Number(xyzState.withdrawable) || 0) : 0;
        const activePerpCollateral = isXyzCoin && xyzState ? xyzWithdrawable : mainWithdrawable;
        const mainMarginUsed = mainState ? Math.max(0, Number(mainState.marginSummary.totalMarginUsed) || 0) : 0;
        const xyzMarginUsed = xyzState ? Math.max(0, Number(xyzState.marginSummary.totalMarginUsed) || 0) : 0;

        // In unified/portfolio margin mode, Spot USDC backs perps and `activeAssetData.availableToTrade`
        // reflects the real tradable collateral even when `clearinghouseState.withdrawable` is 0.
        const activeAssetAvail = parsedActiveAsset
          ? Math.max(0, parsedActiveAsset.availableToTradeLong, parsedActiveAsset.availableToTradeShort)
          : 0;
        const effectiveTradable =
          pmEnabled || (activePerpCollateral === 0 && (parsedSpotUsdcAvail ?? 0) > 0 && activeAssetAvail > 0)
            ? Math.max(activePerpCollateral, activeAssetAvail)
            : activePerpCollateral;

        setAccountValueUsd(mainAcctVal + xyzAcctVal);
        setPerpCollateralUsd(activePerpCollateral);
        setAvailableMarginUsd(effectiveTradable);
        setTotalMarginUsedUsd(mainMarginUsed + xyzMarginUsed);
      } else if (mainStateRes.status === "rejected") {
        setError("Unable to reach Hyperliquid clearinghouse.");
      }

      const mergedPositions = [
        ...parsePositionsFromState(mainState, ""),
        ...parsePositionsFromState(xyzState, "xyz"),
      ];
      setPositions(mergedPositions);

      const mainOrders = mainOrdersRes.status === "fulfilled" ? parseOpenOrders(mainOrdersRes.value) : [];
      const xyzOrders = xyzOrdersRes.status === "fulfilled" ? parseOpenOrders(xyzOrdersRes.value) : [];
      const orderById = new Map<string, LivePerpOpenOrder>();
      for (const ord of [...mainOrders, ...xyzOrders]) orderById.set(ord.id, ord);
      setOpenOrders(
        Array.from(orderById.values()).sort((a, b) => b.timestamp - a.timestamp),
      );

      if (fillsRes.status === "fulfilled") {
        setFills(parseFills(fillsRes.value));
      }

      if (agentsRes.status === "fulfilled" && Array.isArray(agentsRes.value)) {
        setExtraAgents(agentsRes.value);
      }

      if (HL_BUILDER_ADDRESS) {
        if (builderFeeRes.status === "fulfilled" && typeof builderFeeRes.value === "number") {
          setBuilderFeeApproved(builderFeeRes.value >= HL_BUILDER_FEE_TENTHS_BPS);
        }
      } else {
        setBuilderFeeApproved(true);
      }

      setError(null);
    } catch {
      if (mountedRef.current) {
        setError("Failed to load Hyperliquid account state.");
      }
    } finally {
      if (mountedRef.current) setIsLoading(false);
    }
  }, [userAddress, activeCoin]);

  useEffect(() => {
    if (userAddress) setIsLoading(true);
    void fetchAccount();

    if (!userAddress) return;
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchAccount();
    }, 5_000);
    return () => window.clearInterval(id);
  }, [userAddress, fetchAccount]);

  return useMemo(
    () => ({
      accountValueUsd,
      availableMarginUsd,
      perpCollateralUsd,
      spotUsdcAvailableUsd,
      spotUsdcTotalUsd,
      portfolioMarginEnabled,
      totalMarginUsedUsd,
      positions,
      openOrders,
      fills,
      activeAssetLeverage,
      extraAgents,
      builderFeeApproved,
      isLoading,
      error,
      refetch: fetchAccount,
    }),
    [
      accountValueUsd,
      availableMarginUsd,
      perpCollateralUsd,
      spotUsdcAvailableUsd,
      spotUsdcTotalUsd,
      portfolioMarginEnabled,
      totalMarginUsedUsd,
      positions,
      openOrders,
      fills,
      activeAssetLeverage,
      extraAgents,
      builderFeeApproved,
      isLoading,
      error,
      fetchAccount,
    ],
  );
}
