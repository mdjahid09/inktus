"use client";

import { useId, useMemo, useState } from "react";
import type { DexChartTimeframe } from "@/app/api/dex-pool/route";
import { formatSmall } from "@/lib/format";
import { fmtCompactUsd, fmtPrice } from "@/lib/showcaseMarkets";

const DEFAULT_TIMEFRAMES: readonly DexChartTimeframe[] = [
  "1m",
  "5m",
  "15m",
  "1h",
  "4h",
  "1d",
] as const;

export interface ChartCandle {
  index: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  timestamp?: number;
}

export interface ChartDeltaChips {
  m5?: number | null;
  h1?: number | null;
  h6?: number | null;
  h24?: number | null;
}

interface InkDexChartProps<T extends string = DexChartTimeframe> {
  pair: string;
  candles: ChartCandle[];
  priceDecimals: number;
  timeframe: T;
  timeframes?: readonly T[];
  onTimeframeChange: (tf: T) => void;
  markPrice?: number | null;
  deltas?: ChartDeltaChips;
  loading?: boolean;
  offline?: boolean;
  ungraduated?: boolean;
  stale?: boolean;
  statusTone?: "ok" | "rate_limited" | "not_found" | "empty" | "error";
  emptyReason?: string | null;
  onRetry?: () => void;
  sourceLabel?: string;
  volumeIsUsd?: boolean;
}

const W = 820;
const H = 370;
const PAD_L = 12;
const PAD_R = 78;
const PAD_T = 16;
const PAD_B = 28;
const VOL_H = 56;

function fmtChartPrice(price: number, priceDecimals: number): string {
  if (!Number.isFinite(price) || price <= 0) return "—";
  if (price < 0.001) return formatSmall(price, 4);
  return fmtPrice(price, priceDecimals);
}

function fmtChartVolume(vol: number, isUsd: boolean): string {
  if (!Number.isFinite(vol) || vol <= 0) return "—";
  if (isUsd) return fmtCompactUsd(vol);
  return Intl.NumberFormat("en-US", {
    notation: vol >= 1_000 ? "compact" : "standard",
    maximumFractionDigits: 2,
  }).format(vol);
}

export function InkDexChart<T extends string = DexChartTimeframe>({
  pair,
  candles,
  priceDecimals,
  timeframe,
  timeframes,
  onTimeframeChange,
  markPrice,
  deltas,
  loading = false,
  offline = false,
  ungraduated = false,
  stale = false,
  statusTone,
  emptyReason = null,
  onRetry,
  sourceLabel = "Live Ink DEX feed",
  volumeIsUsd = true,
}: InkDexChartProps<T>) {
  // All hooks run unconditionally at the top of the component (no conditional/early-return hooks)
  const uid = useId().replace(/:/g, "");
  const areaGradId = `inkDexAreaGrad-${uid}`;
  const [chartType, setChartType] = useState<"candles" | "area">("candles");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const plotW = W - PAD_L - PAD_R;
  const pricePlotH = H - PAD_T - PAD_B - VOL_H - 10;
  const volTopY = PAD_T + pricePlotH + 10;

  const { minPrice, maxPrice, maxVol } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    let mv = 0;
    for (const c of candles) {
      if (c.low < lo) lo = c.low;
      if (c.high > hi) hi = c.high;
      if (c.volume > mv) mv = c.volume;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      return { minPrice: 0, maxPrice: 1, maxVol: 1 };
    }
    const pad = (hi - lo) * 0.1 || hi * 0.02 || 1e-6;
    return { minPrice: Math.max(0, lo - pad), maxPrice: hi + pad, maxVol: mv > 0 ? mv : 1 };
  }, [candles]);

  const n = candles.length;
  const stepW = n > 0 ? plotW / n : plotW;
  const candleW = Math.max(3.5, Math.min(12, stepW * 0.64));

  const xAt = (i: number) => PAD_L + i * stepW + stepW / 2;
  const yPrice = (p: number) =>
    PAD_T + ((maxPrice - p) / Math.max(maxPrice - minPrice, 1e-12)) * pricePlotH;

  const last = candles[n - 1];
  const safeHoverIdx = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n ? hoverIdx : null;
  const active = safeHoverIdx !== null ? candles[safeHoverIdx] : last;
  const activeUp = active ? active.close >= active.open : true;

  const areaLine = useMemo(() => {
    if (n === 0) return "";
    return candles
      .map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yPrice(c.close).toFixed(1)}`)
      .join(" ");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, minPrice, maxPrice, n]);

  const areaFill = useMemo(() => {
    if (n === 0 || !areaLine) return "";
    const baseY = (PAD_T + pricePlotH).toFixed(1);
    return `${areaLine} L${xAt(n - 1).toFixed(1)},${baseY} L${xAt(0).toFixed(1)},${baseY} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaLine, n]);

  const xTicks = useMemo(() => {
    if (n <= 1) return [0];
    const desired = Math.min(6, n);
    const out: number[] = [];
    for (let i = 0; i < desired; i++) {
      out.push(Math.round((i * (n - 1)) / (desired - 1)));
    }
    return [...new Set(out)];
  }, [n]);

  const tfList = (timeframes ?? DEFAULT_TIMEFRAMES) as readonly T[];
  const currentLinePrice = markPrice ?? last?.close ?? 0;

  const deltaItems: Array<{ label: string; value: number | null | undefined }> = [];
  if (deltas) {
    if ("m5" in deltas) deltaItems.push({ label: "5m", value: deltas.m5 });
    if ("h1" in deltas) deltaItems.push({ label: "1h", value: deltas.h1 });
    if ("h6" in deltas) deltaItems.push({ label: "6h", value: deltas.h6 });
    if ("h24" in deltas) deltaItems.push({ label: "24h", value: deltas.h24 });
  }

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.floor((relX - PAD_L) / stepW);
    if (idx >= 0 && idx < n) setHoverIdx(idx);
    else setHoverIdx(null);
  };

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-panel p-3.5 sm:p-4">
      {/* Top Toolbar: Timeframes + Chart Type | Live Delta Chips */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {tfList.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onTimeframeChange(tf)}
              className={`rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                timeframe === tf
                  ? "bg-[#0F172A] text-white dark:bg-white dark:text-[#161619]"
                  : "text-fg-muted hover:bg-panel-2 hover:text-fg"
              }`}
            >
              {tf}
            </button>
          ))}

          <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />

          <div className="inline-flex rounded-lg border border-line bg-panel-2 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setChartType("candles")}
              className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                chartType === "candles"
                  ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              Candles
            </button>
            <button
              type="button"
              onClick={() => setChartType("area")}
              className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                chartType === "area"
                  ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              Area
            </button>
          </div>
        </div>

        {/* Live Multi-Timeframe Delta Chips */}
        {deltaItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums text-[11px]">
            {deltaItems.map((d) => {
              const hasVal = d.value !== null && d.value !== undefined && Number.isFinite(d.value);
              const up = hasVal ? d.value! >= 0 : true;
              return (
                <span
                  key={d.label}
                  className="inline-flex items-center gap-1 rounded-md border border-line bg-panel-2/75 px-2 py-0.5"
                >
                  <span className="text-[10px] text-fg-subtle">{d.label}</span>
                  <span
                    className={
                      !hasVal ? "text-fg-subtle" : up ? "font-semibold text-up" : "font-semibold text-down"
                    }
                  >
                    {hasVal ? `${up ? "+" : ""}${d.value!.toFixed(2)}%` : "—"}
                  </span>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* OHLC Readout Row */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-[11px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-sans text-xs font-bold text-fg">{pair}</span>
          {active ? (
            <>
              <span className="text-fg-subtle">
                O <span className="text-fg">{fmtChartPrice(active.open, priceDecimals)}</span>
              </span>
              <span className="text-fg-subtle">
                H <span className="text-fg">{fmtChartPrice(active.high, priceDecimals)}</span>
              </span>
              <span className="text-fg-subtle">
                L <span className="text-fg">{fmtChartPrice(active.low, priceDecimals)}</span>
              </span>
              <span className="text-fg-subtle">
                C{" "}
                <span className={activeUp ? "font-semibold text-up" : "font-semibold text-down"}>
                  {fmtChartPrice(active.close, priceDecimals)}
                </span>
              </span>
              <span className="text-fg-subtle">
                Vol <span className="text-fg">{fmtChartVolume(active.volume, volumeIsUsd)}</span>
              </span>
            </>
          ) : (
            <span className="text-fg-subtle">
              {loading ? `Loading ${pair} OHLCV…` : sourceLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {stale && n > 0 && (
            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
              Cached
            </span>
          )}
          {active && <span className="text-fg-subtle">{active.label}</span>}
        </div>
      </div>

      {/* Chart Canvas or Honest Empty/Loading State */}
      {n === 0 ? (
        <div className="flex h-[320px] sm:h-[370px] w-full flex-col items-center justify-center rounded-xl border border-line/60 bg-panel-2/30 px-4 text-center">
          {loading ? (
            <div className="space-y-2.5 text-center">
              <div className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-line border-t-fg" />
              <div className="font-mono text-xs text-fg-subtle">
                Loading {pair} {timeframe} candles…
              </div>
            </div>
          ) : ungraduated ? (
            <div className="space-y-1">
              <div className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                No DEX pool yet (bonding curve / ungraduated)
              </div>
              <div className="text-xs text-fg-subtle">
                OHLCV candles appear automatically once graduated Ink Mainnet DEX liquidity is active.
              </div>
            </div>
          ) : offline ? (
            <div className="space-y-1">
              <div className="text-sm font-semibold text-down">Live candle feed offline</div>
              <div className="text-xs text-fg-subtle">
                Reconnecting automatically to restore {pair} chart data.
              </div>
            </div>
          ) : statusTone === "rate_limited" ? (
            <div className="space-y-2">
              <div className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                Chart feed temporarily rate-limited
              </div>
              <div className="max-w-md text-xs text-fg-subtle">
                {emptyReason || "GeckoTerminal rate limit reached (429). Retrying automatically shortly."}
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1 inline-flex items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition hover:bg-panel-2 cursor-pointer"
                >
                  Retry now
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-sm font-semibold text-fg-muted">
                No live OHLCV candles returned for {timeframe}
              </div>
              <div className="max-w-md text-xs text-fg-subtle">
                {emptyReason || `Try another timeframe to view historical activity for ${pair}.`}
              </div>
              {onRetry && (statusTone === "error" || statusTone === "not_found") && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1 inline-flex items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition hover:bg-panel-2 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="relative w-full select-none overflow-hidden rounded-xl border border-line/60 bg-panel-2/35">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-[320px] sm:h-[370px] w-full cursor-crosshair"
            onMouseMove={handlePointerMove}
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label={`${pair} ${timeframe} live price chart`}
          >
            <defs>
              <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9B8CFF" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#9B8CFF" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid & right-axis price ticks */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = PAD_T + t * pricePlotH;
              const val = maxPrice - t * (maxPrice - minPrice);
              return (
                <g key={t}>
                  <line
                    x1={PAD_L}
                    x2={W - PAD_R}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity="0.07"
                    strokeWidth="1"
                  />
                  <text
                    x={W - PAD_R + 6}
                    y={y + 3.5}
                    className="fill-fg-subtle font-mono text-[10px]"
                  >
                    {fmtChartPrice(val, priceDecimals)}
                  </text>
                </g>
              );
            })}

            {/* Divider above volume histogram */}
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={volTopY - 4}
              y2={volTopY - 4}
              stroke="currentColor"
              strokeOpacity="0.07"
              strokeWidth="1"
            />

            {/* Volume bars */}
            {candles.map((c, i) => {
              const up = c.close >= c.open;
              const h = Math.max(1.5, (c.volume / maxVol) * VOL_H);
              const y = volTopY + (VOL_H - h);
              return (
                <rect
                  key={`vol-${c.timestamp ?? c.index}-${i}`}
                  x={xAt(i) - candleW / 2}
                  y={y}
                  width={candleW}
                  height={h}
                  rx="1"
                  fill={up ? "#10B981" : "#F43F5E"}
                  fillOpacity={safeHoverIdx === i ? 0.55 : 0.24}
                />
              );
            })}

            {/* Price series */}
            {chartType === "candles" ? (
              candles.map((c, i) => {
                const up = c.close >= c.open;
                const color = up ? "#10B981" : "#F43F5E";
                const cx = xAt(i);
                const yHi = yPrice(c.high);
                const yLo = yPrice(c.low);
                const yOpen = yPrice(c.open);
                const yClose = yPrice(c.close);
                const bodyY = Math.min(yOpen, yClose);
                const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                return (
                  <g key={`c-${c.timestamp ?? c.index}-${i}`}>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yHi}
                      y2={yLo}
                      stroke={color}
                      strokeWidth="1.25"
                      strokeOpacity={safeHoverIdx === i ? 1 : 0.88}
                    />
                    <rect
                      x={cx - candleW / 2}
                      y={bodyY}
                      width={candleW}
                      height={bodyH}
                      rx="1"
                      fill={color}
                      fillOpacity={safeHoverIdx === i ? 1 : 0.9}
                    />
                  </g>
                );
              })
            ) : (
              <>
                <path d={areaFill} fill={`url(#${areaGradId})`} />
                <path
                  d={areaLine}
                  fill="none"
                  stroke="#9B8CFF"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}

            {/* Live mark price line + right tag */}
            {currentLinePrice > 0 && (
              <g>
                <line
                  x1={PAD_L}
                  x2={W - PAD_R}
                  y1={yPrice(currentLinePrice)}
                  y2={yPrice(currentLinePrice)}
                  stroke={activeUp ? "#10B981" : "#F43F5E"}
                  strokeDasharray="3 3"
                  strokeOpacity="0.65"
                  strokeWidth="1"
                />
                <rect
                  x={W - PAD_R + 3}
                  y={yPrice(currentLinePrice) - 9}
                  width={PAD_R - 6}
                  height={18}
                  rx="4"
                  fill={activeUp ? "#059669" : "#E11D48"}
                />
                <text
                  x={W - PAD_R + 7}
                  y={yPrice(currentLinePrice) + 3.5}
                  className="fill-white font-mono text-[9.5px] font-bold"
                >
                  {fmtChartPrice(currentLinePrice, priceDecimals)}
                </text>
              </g>
            )}

            {/* Hover crosshair */}
            {safeHoverIdx !== null && active && (
              <g pointerEvents="none">
                <line
                  x1={xAt(safeHoverIdx)}
                  x2={xAt(safeHoverIdx)}
                  y1={PAD_T}
                  y2={volTopY + VOL_H}
                  stroke="currentColor"
                  strokeOpacity="0.22"
                  strokeDasharray="3 3"
                />
                <line
                  x1={PAD_L}
                  x2={W - PAD_R}
                  y1={yPrice(active.close)}
                  y2={yPrice(active.close)}
                  stroke="currentColor"
                  strokeOpacity="0.16"
                  strokeDasharray="3 3"
                />
              </g>
            )}

            {/* Bottom X-axis timestamps */}
            {xTicks.map((idx) => (
              <text
                key={`x-${idx}`}
                x={xAt(idx)}
                y={H - 8}
                textAnchor="middle"
                className="fill-fg-subtle font-mono text-[10px]"
              >
                {candles[idx]?.label ?? ""}
              </text>
            ))}
          </svg>
        </div>
      )}
    </div>
  );
}
