"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import type { LivePerpPosition } from "@/hooks/useHyperliquidAccount";
import { shortAddress } from "@/lib/format";
import { fmtPrice, type PerpMarket } from "@/lib/showcaseMarkets";

const LEVERAGE_PRESETS = [1, 5, 10, 25, 50] as const;
const HL_ARBITRUM_BRIDGE_ADDRESS = "0x2Df1c51E09aECF9cacB7bc98cB1742757f163dF7";

export interface PerpOrderTicketProps {
  market: PerpMarket;
  isConnected: boolean;
  walletAddress?: Address;
  side: "long" | "short";
  onSideChange: (next: "long" | "short") => void;
  marginMode: "cross" | "isolated";
  onMarginModeChange: (next: "cross" | "isolated") => void;
  orderType: "market" | "limit";
  onOrderTypeChange: (next: "market" | "limit") => void;
  leverage: number;
  effectiveMaxLeverage: number;
  leverageDiffers: boolean;
  onLeverageChange: (next: number) => void;
  onApplyLeverage: () => Promise<void>;
  limitPriceInput: string;
  onLimitPriceChange: (val: string) => void;
  effectiveMarkPrice: number | null;
  estFillPrice: number;
  marginInput: string;
  onMarginInputChange: (val: string) => void;
  notionalUsd: number;
  onSizeUsdChange: (val: string) => void;
  sizeBase: number;
  effectiveSzDecimals: number;
  estLiqPrice: number;
  estFeeUsd: number;
  showTpSl: boolean;
  onToggleTpSl: () => void;
  tpInput: string;
  slInput: string;
  onTpInputChange: (val: string) => void;
  onSlInputChange: (val: string) => void;
  estTpPnl: number | null;
  estSlPnl: number | null;
  availableMarginUsd: number | null;
  perpCollateralUsd: number | null;
  spotUsdcAvailableUsd: number | null;
  portfolioMarginEnabled: boolean;
  accountLoading: boolean;
  activePosition: LivePerpPosition | null;
  sessionActive: boolean;
  submitting: boolean;
  busyLabel: string | null;
  validationError: string | null;
  onApplyMarginPct: (pct: 10 | 25 | 50 | 100) => void;
  onEnableSession: () => Promise<void>;
  onDisconnectSession: () => void;
  onConnectWallet: () => void;
  onSubmitOrder: (e: React.FormEvent) => Promise<void>;
  onTransferUsdClass: (amount: string, toPerp: boolean) => Promise<boolean>;
  onRefreshAccount: () => Promise<void>;
}

export function PerpOrderTicket({
  market,
  isConnected,
  walletAddress,
  side,
  onSideChange,
  marginMode,
  onMarginModeChange,
  orderType,
  onOrderTypeChange,
  leverage,
  effectiveMaxLeverage,
  leverageDiffers,
  onLeverageChange,
  onApplyLeverage,
  limitPriceInput,
  onLimitPriceChange,
  effectiveMarkPrice,
  estFillPrice,
  marginInput,
  onMarginInputChange,
  notionalUsd,
  onSizeUsdChange,
  sizeBase,
  effectiveSzDecimals,
  estLiqPrice,
  estFeeUsd,
  showTpSl,
  onToggleTpSl,
  tpInput,
  slInput,
  onTpInputChange,
  onSlInputChange,
  estTpPnl,
  estSlPnl,
  availableMarginUsd,
  perpCollateralUsd,
  spotUsdcAvailableUsd,
  portfolioMarginEnabled,
  accountLoading,
  activePosition,
  sessionActive,
  submitting,
  busyLabel,
  validationError,
  onApplyMarginPct,
  onEnableSession,
  onDisconnectSession,
  onConnectWallet,
  onSubmitOrder,
  onTransferUsdClass,
  onRefreshAccount,
}: PerpOrderTicketProps) {
  const [leverageOpen, setLeverageOpen] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);

  const leverageFillPct = ((leverage - 1) / Math.max(1, effectiveMaxLeverage - 1)) * 100;
  const hasZeroCollateral =
    isConnected && !accountLoading && availableMarginUsd !== null && availableMarginUsd <= 0;
  const hasSpotWaiting =
    hasZeroCollateral && spotUsdcAvailableUsd !== null && spotUsdcAvailableUsd > 0;
  const parsedMargin = Math.max(0, Number(marginInput) || 0);
  const exceedsCollateral =
    isConnected &&
    availableMarginUsd !== null &&
    parsedMargin > 0 &&
    parsedMargin > availableMarginUsd;

  return (
    <>
      <form
        onSubmit={onSubmitOrder}
        className="flex flex-col justify-between rounded-2xl border border-line bg-panel p-4 xl:col-span-3"
      >
        <div className="space-y-3">
          {/* 1. Cross / 5x Pills */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onMarginModeChange(marginMode === "cross" ? "isolated" : "cross")}
                title="Switch between Cross and Isolated margin"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-panel-2 px-3 text-xs font-semibold capitalize text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2] cursor-pointer"
              >
                <span>{marginMode}</span>
                <ChevronSmall />
              </button>

              <button
                type="button"
                onClick={() => setLeverageOpen((v) => !v)}
                aria-expanded={leverageOpen}
                title="Adjust leverage"
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-mono text-xs font-bold transition cursor-pointer ${
                  leverageOpen
                    ? "border-[#8B2CF5]/50 bg-[#8B2CF5]/12 text-[#6A14D1] dark:border-[#8B2CF5]/55 dark:bg-[#8B2CF5]/18 dark:text-[#C29BFF]"
                    : "border-line bg-panel-2 text-fg hover:border-slate-300 dark:hover:border-white/[0.2]"
                }`}
              >
                <span>{leverage}x</span>
                <ChevronSmall />
              </button>
            </div>

            {leverageDiffers && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void onApplyLeverage()}
                className="rounded-md border border-[#8B2CF5]/40 bg-[#8B2CF5]/12 px-2 py-1 text-[10.5px] font-semibold text-[#6A14D1] transition hover:bg-[#8B2CF5]/20 disabled:opacity-50 dark:border-[#8B2CF5]/45 dark:bg-[#8B2CF5]/18 dark:text-[#C29BFF] cursor-pointer"
              >
                Apply {leverage}x
              </button>
            )}
          </div>

          {/* Expandable Leverage Drawer */}
          {leverageOpen && (
            <div className="space-y-2.5 rounded-xl border border-line/80 bg-panel-2/60 p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-fg-muted">
                  Leverage <span className="font-mono text-fg-subtle">(max {effectiveMaxLeverage}x)</span>
                </span>
                <span className="font-mono font-bold text-fg">{leverage}x</span>
              </div>
              <input
                type="range"
                min={1}
                max={effectiveMaxLeverage}
                step={1}
                value={leverage}
                onChange={(e) => onLeverageChange(Number(e.target.value))}
                aria-label="Position leverage"
                className="ink-slider w-full"
                style={{
                  background: `linear-gradient(to right, var(--slider-track-fill) 0%, var(--slider-track-fill) ${leverageFillPct}%, var(--slider-track-rest) ${leverageFillPct}%, var(--slider-track-rest) 100%)`,
                }}
              />
              <div className="grid grid-cols-5 gap-1">
                {LEVERAGE_PRESETS.filter((p) => p <= effectiveMaxLeverage).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onLeverageChange(preset)}
                    className={`rounded-md border py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                      leverage === preset
                        ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-[#8B2CF5] dark:bg-[#8B2CF5] dark:text-white"
                        : "border-line bg-panel text-fg-muted hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
                    }`}
                  >
                    {preset}x
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2. Market / Limit Tabs */}
          <div className="grid grid-cols-2 border-b border-line text-xs font-semibold">
            {(["market", "limit"] as const).map((t) => {
              const active = orderType === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => onOrderTypeChange(t)}
                  className={`relative pb-2 text-center capitalize transition cursor-pointer ${
                    active ? "font-bold text-fg" : "text-fg-subtle hover:text-fg"
                  }`}
                >
                  {t}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 -bottom-px h-[2px] rounded-full bg-[#0F172A] dark:bg-white"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* 3. Buy / Long | Sell / Short Toggle */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-panel-2 p-1">
            <button
              type="button"
              onClick={() => onSideChange("long")}
              className={`rounded-lg py-2 text-xs sm:text-[13px] font-bold transition cursor-pointer ${
                side === "long"
                  ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#07060A]"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              Buy / Long
            </button>
            <button
              type="button"
              onClick={() => onSideChange("short")}
              className={`rounded-lg py-2 text-xs sm:text-[13px] font-bold transition cursor-pointer ${
                side === "short"
                  ? "bg-rose-600 text-white dark:bg-rose-500"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              Sell / Short
            </button>
          </div>

          {/* 4. Available & Collateral Balance Rows */}
          <div className="space-y-1.5 rounded-xl border border-line/70 bg-panel-2/45 px-3 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Available</span>
              <span className="font-mono tabular-nums font-semibold text-fg">
                {!isConnected
                  ? "— USDC"
                  : availableMarginUsd !== null
                    ? `$${fmtPrice(availableMarginUsd, 2)} USDC`
                    : accountLoading
                      ? "Loading…"
                      : "$0.00 USDC"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-line/50 pt-1.5 text-[11px]">
              <span className="text-fg-subtle">
                {portfolioMarginEnabled ? "Collateral (Unified)" : "Collateral Balance"}
              </span>
              <span className="font-mono tabular-nums text-fg-muted">
                {!isConnected ? (
                  "—"
                ) : (
                  <>
                    Perp{" "}
                    <span className="font-semibold text-fg">
                      ${fmtPrice(perpCollateralUsd ?? 0, 2)}
                    </span>
                    <span className="mx-1 text-fg-subtle">·</span>
                    Spot{" "}
                    <span className="font-semibold text-fg">
                      ${fmtPrice(spotUsdcAvailableUsd ?? 0, 2)}
                    </span>
                  </>
                )}
              </span>
            </div>
          </div>

          {/* 5. Limit Price Input (when Limit tab active) */}
          {orderType === "limit" && (
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-fg-muted">
                <span>Limit Price (USDC)</span>
                <button
                  type="button"
                  disabled={effectiveMarkPrice === null}
                  onClick={() => {
                    if (effectiveMarkPrice !== null) {
                      onLimitPriceChange(effectiveMarkPrice.toFixed(market.priceDecimals));
                    }
                  }}
                  className="font-mono text-[11px] font-semibold text-[#6A14D1] hover:underline disabled:opacity-40 dark:text-[#C29BFF] cursor-pointer"
                >
                  Mid
                </button>
              </label>
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={limitPriceInput}
                onChange={(e) => onLimitPriceChange(e.target.value.replace(/[^0-9.]/g, ""))}
                className="input h-10 font-mono tabular-nums text-sm font-semibold"
              />
            </div>
          )}

          {/* 6. Margin (USDC) & Size (USD) Inputs */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">Margin (USDC)</label>
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={marginInput}
                onChange={(e) => onMarginInputChange(e.target.value.replace(/[^0-9.]/g, ""))}
                className="input h-10 font-mono tabular-nums text-sm font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">Size (USD)</label>
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={notionalUsd > 0 ? notionalUsd.toFixed(0) : ""}
                onChange={(e) => onSizeUsdChange(e.target.value)}
                className="input h-10 font-mono tabular-nums text-sm font-semibold"
              />
            </div>
          </div>

          {/* Quick Margin % Chips */}
          <div className="grid grid-cols-4 gap-1.5">
            {([10, 25, 50, 100] as const).map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={!isConnected || availableMarginUsd === null || availableMarginUsd <= 0}
                onClick={() => onApplyMarginPct(pct)}
                className="rounded-lg border border-line bg-panel-2 py-1 font-mono text-[11px] font-semibold text-fg-muted transition hover:border-slate-300 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 dark:hover:border-white/[0.2] cursor-pointer"
              >
                {pct}%
              </button>
            ))}
          </div>

          {/* Optional Take Profit / Stop Loss */}
          <div>
            <button
              type="button"
              onClick={onToggleTpSl}
              className="flex items-center gap-1.5 text-xs font-semibold text-fg-muted hover:text-fg cursor-pointer"
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded border text-center leading-3 text-[10px] ${
                  showTpSl
                    ? "border-[#8B2CF5] bg-[#8B2CF5] text-white"
                    : "border-line bg-panel-2"
                }`}
              >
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
                    onChange={(e) => onTpInputChange(e.target.value.replace(/[^0-9.]/g, ""))}
                    className="input h-9 font-mono tabular-nums text-xs"
                  />
                  <input
                    inputMode="decimal"
                    placeholder="SL Price"
                    value={slInput}
                    onChange={(e) => onSlInputChange(e.target.value.replace(/[^0-9.]/g, ""))}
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

          {/* 7. Order Breakdown: Position, Order value, Est. fill, Liq, Fee, HL Signing */}
          <div className="space-y-1.5 rounded-xl border border-line/70 bg-panel-2/50 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Position</span>
              <span className="font-mono tabular-nums font-semibold text-fg">
                {activePosition ? (
                  <span className={activePosition.side === "long" ? "text-up" : "text-down"}>
                    {activePosition.side === "long" ? "+" : "-"}
                    {activePosition.sizeBase.toFixed(effectiveSzDecimals)} {market.base}
                  </span>
                ) : sizeBase > 0 ? (
                  `${sizeBase.toFixed(effectiveSzDecimals)} ${market.base}`
                ) : (
                  `0.${"0".repeat(Math.min(4, Math.max(2, effectiveSzDecimals)))} ${market.base}`
                )}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Order value</span>
              <span className="font-mono tabular-nums font-semibold text-fg">
                {notionalUsd > 0 ? `$${fmtPrice(notionalUsd, 2)}` : "$0.00"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Est. fill</span>
              <span className="font-mono tabular-nums font-semibold text-fg">
                {estFillPrice > 0 ? `$${fmtPrice(estFillPrice, market.priceDecimals)}` : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-subtle">Est. liq. price</span>
              <span className="font-mono tabular-nums text-amber-600 dark:text-amber-300">
                {estLiqPrice > 0 ? `$${fmtPrice(estLiqPrice, market.priceDecimals)}` : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-subtle">Est. fee (0.035%)</span>
              <span className="font-mono tabular-nums text-fg-subtle">
                ${fmtPrice(estFeeUsd, 2)}
              </span>
            </div>

            {isConnected && (
              <div className="flex items-center justify-between border-t border-line/60 pt-1.5 text-[11px]">
                <span className="text-fg-subtle">HL Signing</span>
                {sessionActive ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 font-semibold text-up">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Session active
                    </span>
                    <button
                      type="button"
                      onClick={onDisconnectSession}
                      className="text-[10px] text-fg-subtle underline hover:text-fg cursor-pointer"
                    >
                      Reset
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void onEnableSession()}
                    className="font-semibold text-[#6A14D1] hover:underline disabled:opacity-50 dark:text-[#C29BFF] cursor-pointer"
                  >
                    Enable 1-click (EIP-712)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 8. Clear Zero-Collateral / Validation Error Banner */}
          {(validationError || hasZeroCollateral || exceedsCollateral) && (
            <div
              role="alert"
              className={`rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
                validationError || exceedsCollateral
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200"
              }`}
            >
              {validationError ? (
                <span>{validationError}</span>
              ) : exceedsCollateral ? (
                <span>
                  Entered margin (${fmtPrice(parsedMargin, 2)}) exceeds available collateral ($
                  {fmtPrice(availableMarginUsd ?? 0, 2)} USDC).
                </span>
              ) : hasSpotWaiting ? (
                <span>
                  Perp collateral is <strong className="font-mono">$0.00</strong>, but you have{" "}
                  <strong className="font-mono">${fmtPrice(spotUsdcAvailableUsd ?? 0, 2)} USDC</strong>{" "}
                  in Hyperliquid Spot. Click <strong>Add funds</strong> to transfer to Perps.
                </span>
              ) : (
                <span>
                  Available Hyperliquid collateral is <strong className="font-mono">$0.00 USDC</strong>.
                  Click <strong>Add funds</strong> to deposit USDC before placing an order.
                </span>
              )}
            </div>
          )}
        </div>

        {/* 9. Primary Connect / Submit CTA + Secondary Add Funds Button */}
        <div className="mt-4 space-y-2">
          {!isConnected ? (
            <button
              type="button"
              onClick={onConnectWallet}
              className="w-full rounded-xl bg-[#0F172A] py-3 text-sm font-bold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#06060A] dark:hover:bg-white/90 cursor-pointer"
            >
              Connect Wallet
            </button>
          ) : (
            <button
              type="submit"
              disabled={submitting}
              className={`w-full rounded-xl py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer ${
                side === "long"
                  ? "bg-emerald-600 text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-[#07060A] dark:hover:bg-emerald-400"
                  : "bg-rose-600 text-white hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400"
              }`}
            >
              {busyLabel ??
                `${side === "long" ? "Buy / Long" : "Sell / Short"} ${market.base}`}
            </button>
          )}

          <button
            type="button"
            onClick={() => setDepositOpen(true)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-panel-2 py-2.5 text-xs sm:text-[13px] font-semibold text-fg transition hover:border-slate-300 hover:bg-panel dark:hover:border-white/[0.2] cursor-pointer"
          >
            <PlusIcon />
            <span>Add funds</span>
          </button>
        </div>
      </form>

      <PerpDepositModal
        open={depositOpen}
        onClose={() => setDepositOpen(false)}
        isConnected={isConnected}
        walletAddress={walletAddress}
        perpCollateralUsd={perpCollateralUsd}
        spotUsdcAvailableUsd={spotUsdcAvailableUsd}
        portfolioMarginEnabled={portfolioMarginEnabled}
        onConnectWallet={onConnectWallet}
        onTransferUsdClass={onTransferUsdClass}
        onRefreshAccount={onRefreshAccount}
      />
    </>
  );
}

interface PerpDepositModalProps {
  open: boolean;
  onClose: () => void;
  isConnected: boolean;
  walletAddress?: Address;
  perpCollateralUsd: number | null;
  spotUsdcAvailableUsd: number | null;
  portfolioMarginEnabled: boolean;
  onConnectWallet: () => void;
  onTransferUsdClass: (amount: string, toPerp: boolean) => Promise<boolean>;
  onRefreshAccount: () => Promise<void>;
}

function PerpDepositModal({
  open,
  onClose,
  isConnected,
  walletAddress,
  perpCollateralUsd,
  spotUsdcAvailableUsd,
  portfolioMarginEnabled,
  onConnectWallet,
  onTransferUsdClass,
  onRefreshAccount,
}: PerpDepositModalProps) {
  const [tab, setTab] = useState<"deposit" | "transfer">("deposit");
  const [toPerp, setToPerp] = useState<boolean>(true);
  const [transferAmount, setTransferAmount] = useState<string>("");
  const [transferring, setTransferring] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // Default to Transfer tab if user already holds Hyperliquid Spot USDC and Perp collateral is 0
    if ((spotUsdcAvailableUsd ?? 0) > 0 && (perpCollateralUsd ?? 0) === 0 && !portfolioMarginEnabled) {
      setTab("transfer");
      setToPerp(true);
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, spotUsdcAvailableUsd, perpCollateralUsd, portfolioMarginEnabled]);

  if (!open) return null;

  const sourceBalance = toPerp ? (spotUsdcAvailableUsd ?? 0) : (perpCollateralUsd ?? 0);
  const parsedTransfer = Number(transferAmount) || 0;
  const canTransfer =
    isConnected &&
    !transferring &&
    parsedTransfer > 0 &&
    parsedTransfer <= sourceBalance + 1e-6;

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTransfer) return;
    setTransferring(true);
    try {
      const ok = await onTransferUsdClass(parsedTransfer.toFixed(2), toPerp);
      if (ok) {
        setTransferAmount("");
        onClose();
      }
    } finally {
      setTransferring(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshAccount();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add funds to Hyperliquid Perpetuals"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020204]/75 p-3 sm:p-6 backdrop-blur-sm dark:bg-[#020204]/85"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-fg">
              Add Funds
            </h2>
            <p className="text-xs text-fg-subtle">
              Fund USDC collateral for Hyperliquid L1 perpetuals
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close deposit modal"
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel-2 text-fg-muted transition hover:text-fg cursor-pointer"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-4 p-5">
          {/* Live Collateral Split Card */}
          <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-line bg-panel-2/60 p-3 font-mono tabular-nums text-xs">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-fg-subtle">
                Perp Collateral
              </div>
              <div className="mt-0.5 text-sm font-bold text-fg">
                {isConnected ? `$${fmtPrice(perpCollateralUsd ?? 0, 2)}` : "—"}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-fg-subtle">
                HL Spot USDC
              </div>
              <div className="mt-0.5 text-sm font-bold text-fg">
                {isConnected ? `$${fmtPrice(spotUsdcAvailableUsd ?? 0, 2)}` : "—"}
              </div>
            </div>
          </div>

          {/* Deposit / Spot <-> Perp Transfer Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-panel-2 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab("deposit")}
              className={`rounded-lg py-1.5 transition cursor-pointer ${
                tab === "deposit"
                  ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              Deposit USDC
            </button>
            <button
              type="button"
              onClick={() => setTab("transfer")}
              className={`rounded-lg py-1.5 transition cursor-pointer ${
                tab === "transfer"
                  ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              Spot ↔ Perp
            </button>
          </div>

          {tab === "deposit" ? (
            <div className="space-y-3 text-xs">
              <div className="space-y-2 rounded-xl border border-line bg-panel-2/50 p-3.5 leading-relaxed text-fg-muted">
                <div className="font-semibold text-fg">How Hyperliquid L1 Deposits Work</div>
                <p>
                  Deposit native <strong className="text-fg">USDC on Arbitrum One</strong> (min{" "}
                  <span className="font-mono font-semibold text-fg">$5 USDC</span>) from your
                  connected wallet to the official Hyperliquid Bridge. Funds credit directly to your
                  non-custodial Hyperliquid margin balance within ~1 minute.
                </p>
              </div>

              {isConnected && walletAddress ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/60 px-3 py-2.5 font-mono text-[11px]">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-fg-subtle">
                      Connected Wallet
                    </div>
                    <div className="truncate font-semibold text-fg">
                      {shortAddress(walletAddress, 6)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue("wallet", walletAddress)}
                    className="rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                  >
                    {copiedKey === "wallet" ? "Copied" : "Copy"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onConnectWallet();
                  }}
                  className="w-full rounded-xl bg-[#0F172A] py-2.5 text-xs font-bold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#06060A] dark:hover:bg-white/90 cursor-pointer"
                >
                  Connect Wallet
                </button>
              )}

              <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/60 px-3 py-2.5 font-mono text-[11px]">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-fg-subtle">
                    Official Arbitrum Bridge
                  </div>
                  <div className="truncate font-semibold text-fg">
                    {shortAddress(HL_ARBITRUM_BRIDGE_ADDRESS, 6)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void copyValue("bridge", HL_ARBITRUM_BRIDGE_ADDRESS)}
                  className="rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                >
                  {copiedKey === "bridge" ? "Copied" : "Copy"}
                </button>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <a
                  href="https://app.hyperliquid.xyz/trade"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] py-2.5 text-xs font-bold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#06060A] dark:hover:bg-white/90"
                >
                  <span>Deposit on Hyperliquid</span>
                  <span aria-hidden="true">↗</span>
                </a>
                <button
                  type="button"
                  disabled={refreshing || !isConnected}
                  onClick={() => void handleRefresh()}
                  className="inline-flex items-center justify-center rounded-xl border border-line bg-panel-2 px-3.5 py-2.5 text-xs font-semibold text-fg transition hover:border-slate-300 disabled:opacity-50 dark:hover:border-white/[0.2] cursor-pointer"
                >
                  {refreshing ? "Syncing…" : "Refresh"}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleTransferSubmit} className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/60 px-3.5 py-2.5">
                <div className="font-semibold text-fg">
                  {toPerp ? "HL Spot → Perp Collateral" : "Perp Collateral → HL Spot"}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setToPerp((v) => !v);
                    setTransferAmount("");
                  }}
                  className="rounded-lg border border-line bg-panel px-2.5 py-1 font-mono text-[11px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                >
                  Flip ⇅
                </button>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-fg-muted">
                  <span>Amount (USDC)</span>
                  <button
                    type="button"
                    disabled={!isConnected || sourceBalance <= 0}
                    onClick={() => setTransferAmount(sourceBalance.toFixed(2))}
                    className="font-mono text-[11px] font-semibold text-[#6A14D1] hover:underline disabled:opacity-40 dark:text-[#C29BFF] cursor-pointer"
                  >
                    Max: ${fmtPrice(sourceBalance, 2)}
                  </button>
                </div>
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value.replace(/[^0-9.]/g, ""))}
                  className="input h-10 font-mono tabular-nums text-sm font-semibold"
                />
              </div>

              {!isConnected ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onConnectWallet();
                  }}
                  className="w-full rounded-xl bg-[#0F172A] py-2.5 text-xs font-bold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#06060A] dark:hover:bg-white/90 cursor-pointer"
                >
                  Connect Wallet
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canTransfer}
                  className="w-full rounded-xl bg-[#0F172A] py-2.5 text-xs font-bold text-white transition hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-white dark:text-[#06060A] dark:hover:bg-white/90 cursor-pointer"
                >
                  {transferring
                    ? "Signing EIP-712 transfer…"
                    : sourceBalance <= 0
                      ? `No ${toPerp ? "Spot" : "Perp"} USDC available`
                      : `Transfer to ${toPerp ? "Perps" : "Spot"} (EIP-712)`}
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function ChevronSmall() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-fg-subtle"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}
