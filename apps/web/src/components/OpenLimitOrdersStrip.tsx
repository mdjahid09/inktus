"use client";

import { useMemo, useState } from "react";
import { formatUnits, type Address } from "viem";
import { useCancelLimitOrder, useMakerLimitOrders } from "@/hooks/useLimitOrders";
import {
  computeTargetGapPct,
  formatEditablePrice,
  formatExpiryCountdown,
  type StoredLimitOrder,
} from "@/lib/limitOrders";
import { formatSmall } from "@/lib/format";
import { isOfficialToken } from "@/lib/officialTokens";

interface OpenLimitOrdersStripProps {
  maker?: Address;
  /** Optional filter to highlight/scope orders touching a specific token (e.g. on a token page). */
  filterTokenAddress?: Address;
  /** Optional resolver returning live current price matching an order's `(tokenIn, tokenOut, priceDirection)`. */
  resolveCurrentPrice?: (order: StoredLimitOrder) => number | null;
  defaultExpanded?: boolean;
  className?: string;
}

function formatPayAmount(raw: string, decimals: number): string {
  try {
    const num = Number(formatUnits(BigInt(raw), decimals));
    if (!Number.isFinite(num) || num <= 0) return "0";
    if (num >= 1_000) return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
    if (num >= 1) return num.toLocaleString("en-US", { maximumFractionDigits: 4 });
    return formatSmall(num, 4);
  } catch {
    return "—";
  }
}

export function OpenLimitOrdersStrip({
  maker,
  filterTokenAddress,
  resolveCurrentPrice,
  defaultExpanded = false,
  className = "",
}: OpenLimitOrdersStripProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showAllStatuses, setShowAllStatuses] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const { data: allOrders = [], isLoading } = useMakerLimitOrders(maker);
  const cancelMutation = useCancelLimitOrder();

  const scopedOrders = useMemo(() => {
    if (!filterTokenAddress) return allOrders;
    const targetLow = filterTokenAddress.toLowerCase();
    return allOrders.filter(
      (o) =>
        o.order.tokenIn.toLowerCase() === targetLow ||
        o.order.tokenOut.toLowerCase() === targetLow,
    );
  }, [allOrders, filterTokenAddress]);

  const openOrders = useMemo(
    () => scopedOrders.filter((o) => o.status === "OPEN"),
    [scopedOrders],
  );

  const visibleOrders = showAllStatuses ? scopedOrders : openOrders;

  if (!maker) return null;
  if (!isLoading && scopedOrders.length === 0) return null;

  const handleCancel = async (order: StoredLimitOrder) => {
    setCancellingId(order.id);
    try {
      await cancelMutation.mutateAsync(order);
    } catch {
      // handled in mutation toast
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className={`rounded-2xl border border-line bg-panel ${className}`}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-panel-2/40 cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-fg">Open Limit Orders</span>
          <span className="inline-flex min-w-5 items-center justify-center rounded-full border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-fg">
            {openOrders.length}
          </span>
          {scopedOrders.length > openOrders.length && (
            <span className="font-mono text-[10.5px] text-fg-subtle">
              ({scopedOrders.length} total)
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-fg-subtle">
          <span className="hidden sm:inline font-mono text-[10.5px]">Ink · 57073</span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`transition-transform ${expanded ? "rotate-180" : ""}`}
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-line/70 px-3 py-2.5 sm:px-4">
          {scopedOrders.length > openOrders.length && (
            <div className="mb-2 flex items-center justify-end gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setShowAllStatuses(false)}
                className={`rounded-md px-2 py-0.5 font-semibold transition cursor-pointer ${
                  !showAllStatuses
                    ? "bg-panel-2 text-fg"
                    : "text-fg-subtle hover:text-fg"
                }`}
              >
                Open ({openOrders.length})
              </button>
              <button
                type="button"
                onClick={() => setShowAllStatuses(true)}
                className={`rounded-md px-2 py-0.5 font-semibold transition cursor-pointer ${
                  showAllStatuses
                    ? "bg-panel-2 text-fg"
                    : "text-fg-subtle hover:text-fg"
                }`}
              >
                History ({scopedOrders.length})
              </button>
            </div>
          )}

          {isLoading ? (
            <div className="py-4 text-center text-xs text-fg-subtle">Loading limit orders…</div>
          ) : visibleOrders.length === 0 ? (
            <div className="py-4 text-center text-xs text-fg-subtle">
              No open limit orders. Switch to History to view cancelled or expired intents.
            </div>
          ) : (
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-line/60 font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                    <th className="py-1.5 pr-2">Pair</th>
                    <th className="py-1.5 px-2 text-right">Pay</th>
                    <th className="py-1.5 px-2 text-right">Target</th>
                    <th className="py-1.5 px-2 text-right">Current</th>
                    <th className="py-1.5 px-2 text-right">Gap %</th>
                    <th className="py-1.5 px-2 text-right">Expiry</th>
                    <th className="py-1.5 pl-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/50 font-mono tabular-nums">
                  {visibleOrders.map((item) => {
                    const targetNum = Number(item.meta.targetPrice);
                    const currentNum = resolveCurrentPrice ? resolveCurrentPrice(item) : null;
                    const gapPct = computeTargetGapPct(
                      Number.isFinite(targetNum) && targetNum > 0 ? targetNum : null,
                      currentNum,
                    );
                    const hasOfficial =
                      isOfficialToken(item.order.tokenIn) || isOfficialToken(item.order.tokenOut);
                    const isCancelling = cancellingId === item.id;

                    return (
                      <tr key={item.id} className="hover:bg-panel-2/40">
                        <td className="py-2 pr-2 font-sans">
                          <div className="flex items-center gap-1.5">
                            {item.meta.side && (
                              <span
                                className={`rounded px-1 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                                  item.meta.side === "buy"
                                    ? "bg-emerald-500/15 text-up"
                                    : "bg-rose-500/15 text-down"
                                }`}
                              >
                                {item.meta.side}
                              </span>
                            )}
                            <span className="font-semibold text-fg">
                              {item.meta.tokenInSymbol} → {item.meta.tokenOutSymbol}
                            </span>
                            {hasOfficial && (
                              <span
                                title="Official $INKTUS contract"
                                className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-sky-500 text-[9px] font-bold text-white"
                              >
                                ✓
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right text-fg">
                          {formatPayAmount(item.order.amountIn, item.meta.tokenInDecimals)}{" "}
                          <span className="text-fg-subtle">{item.meta.tokenInSymbol}</span>
                        </td>
                        <td className="py-2 px-2 text-right text-fg">
                          {Number.isFinite(targetNum) && targetNum > 0
                            ? formatEditablePrice(targetNum)
                            : item.meta.targetPrice}
                        </td>
                        <td className="py-2 px-2 text-right text-fg-muted">
                          {currentNum !== null ? formatEditablePrice(currentNum) : "—"}
                        </td>
                        <td
                          className={`py-2 px-2 text-right font-semibold ${
                            gapPct === null
                              ? "text-fg-subtle"
                              : gapPct >= 0
                                ? "text-up"
                                : "text-down"
                          }`}
                        >
                          {gapPct !== null ? `${gapPct >= 0 ? "+" : ""}${gapPct.toFixed(1)}%` : "—"}
                        </td>
                        <td className="py-2 px-2 text-right text-fg-muted">
                          {item.status === "OPEN"
                            ? formatExpiryCountdown(item.order.expiry)
                            : item.status}
                        </td>
                        <td className="py-2 pl-2 text-right font-sans">
                          {item.status === "OPEN" ? (
                            <button
                              type="button"
                              disabled={isCancelling || cancelMutation.isPending}
                              onClick={() => void handleCancel(item)}
                              className="rounded-md border border-line bg-panel-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted transition hover:border-rose-500/50 hover:text-down disabled:opacity-45 cursor-pointer"
                            >
                              {isCancelling ? "Signing…" : "Cancel"}
                            </button>
                          ) : (
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                item.status === "FILLED"
                                  ? "bg-emerald-500/15 text-up"
                                  : "bg-panel-2 text-fg-subtle"
                              }`}
                            >
                              {item.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
