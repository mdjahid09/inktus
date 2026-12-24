"use client";

import { useId, useMemo, useState } from "react";
import {
  fmtPrice,
  type MarketTimeframe,
  type ShowcaseCandle,
} from "@/lib/showcaseMarkets";

const TIMEFRAMES: MarketTimeframe[] = ["5m", "15m", "1H", "4H", "1D"];

interface Props {
  pair: string;
  candles: ShowcaseCandle[];
  priceDecimals: number;
  timeframe: MarketTimeframe;
  onTimeframeChange: (tf: MarketTimeframe) => void;
  markPrice?: number | null;
  loading?: boolean;
  offline?: boolean;
}

const W = 780;
const H = 340;
const PAD_L = 12;
const PAD_R = 72;
const PAD_T = 16;
const PAD_B = 28;
const VOL_H = 54;

export function ShowcaseMarketChart({
  pair,
  candles,
  priceDecimals,
  timeframe,
  onTimeframeChange,
  markPrice,
  loading = false,
  offline = false,
}: Props) {
  const uid = useId().replace(/:/g, "");
  const areaGradId = `showcaseAreaGrad-${uid}`;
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
    const pad = (hi - lo) * 0.1 || hi * 0.02 || 1;
    return { minPrice: lo - pad, maxPrice: hi + pad, maxVol: mv > 0 ? mv : 1 };
  }, [candles]);

  const n = candles.length;
  const stepW = n > 0 ? plotW / n : plotW;
  const candleW = Math.max(4, Math.min(13, stepW * 0.64));

  const xAt = (i: number) => PAD_L + i * stepW + stepW / 2;
  const yPrice = (p: number) =>
    PAD_T + ((maxPrice - p) / Math.max(maxPrice - minPrice, 1e-9)) * pricePlotH;

  const last = candles[n - 1];
  const active = hoverIdx !== null ? candles[hoverIdx] : last;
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

  const currentLinePrice = markPrice ?? last?.close ?? 0;

  if (n === 0) {
    return (
      <div className="flex flex-col rounded-2xl border border-line bg-panel p-3.5 sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition cursor-pointer ${
                  timeframe === tf
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
          <span className="font-mono text-xs text-fg-subtle">{pair}</span>
        </div>
        <div className="grid h-[260px] sm:h-[340px] place-items-center rounded-xl border border-dashed border-line/80 bg-panel-2/40 text-center">
          {offline ? (
            <div className="space-y-1 px-4">
              <div className="text-sm font-semibold text-fg">Live market feed unavailable</div>
              <div className="text-xs text-fg-subtle">
                Waiting for live price telemetry from Hyperliquid &amp; Pyth…
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2.5">
              <div className="h-5 w-32 animate-pulse rounded-md bg-panel-2" />
              <div className="text-xs text-fg-subtle">
                {loading ? `Loading live ${pair} price…` : `Syncing ${pair} chart…`}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-panel p-3.5 sm:p-4">
      {/* Toolbar: Timeframes + Chart Type */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {TIMEFRAMES.map((tf) => {
            const selected = timeframe === tf;
            return (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition cursor-pointer ${
                  selected
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>

        <div className="inline-flex items-center rounded-lg border border-line bg-panel-2 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setChartType("candles")}
            className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
              chartType === "candles"
                ? "bg-[#0F172A] text-white dark:bg-white dark:text-[#07060A]"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            Candles
          </button>
          <button
            type="button"
            onClick={() => setChartType("area")}
            className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
              chartType === "area"
                ? "bg-[#0F172A] text-white dark:bg-white dark:text-[#07060A]"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            Area
          </button>
        </div>
      </div>

      {/* OHLCV Header Strip */}
      {active && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono tabular-nums text-[11px] sm:text-xs">
          <span className="font-bold text-fg">{pair}</span>
          <span className="text-fg-subtle">{active.label}</span>
          <span className="text-fg-muted">
            O <strong className={activeUp ? "text-up" : "text-down"}>{fmtPrice(active.open, priceDecimals)}</strong>
          </span>
          <span className="text-fg-muted">
            H <strong className={activeUp ? "text-up" : "text-down"}>{fmtPrice(active.high, priceDecimals)}</strong>
          </span>
          <span className="text-fg-muted">
            L <strong className={activeUp ? "text-up" : "text-down"}>{fmtPrice(active.low, priceDecimals)}</strong>
          </span>
          <span className="text-fg-muted">
            C <strong className={activeUp ? "text-up" : "text-down"}>{fmtPrice(active.close, priceDecimals)}</strong>
          </span>
          <span className="text-fg-subtle">
            Vol <span className="text-fg-muted">{active.volume.toLocaleString()}</span>
          </span>
        </div>
      )}

      {/* SVG Canvas */}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-[260px] sm:h-[340px] w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={`${pair} ${timeframe} market chart`}
      >
        <defs>
          <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8F3BFF" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#5A189A" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + right price axis */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const p = minPrice + (maxPrice - minPrice) * frac;
          const y = yPrice(p);
          return (
            <g key={frac}>
              <line
                x1={PAD_L}
                x2={W - PAD_R}
                y1={y}
                y2={y}
                className="stroke-line/65"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <text
                x={W - PAD_R + 7}
                y={y + 3.5}
                className="fill-fg-subtle font-mono text-[10px]"
              >
                {fmtPrice(p, priceDecimals)}
              </text>
            </g>
          );
        })}

        {/* Volume divider */}
        <line
          x1={PAD_L}
          x2={W - PAD_R}
          y1={volTopY}
          y2={volTopY}
          className="stroke-line/60"
          strokeWidth="1"
        />

        {/* Volume bars */}
        {candles.map((c, i) => {
          const up = c.close >= c.open;
          const vh = (c.volume / maxVol) * (VOL_H - 4);
          return (
            <rect
              key={`v-${c.index}`}
              x={xAt(i) - candleW / 2}
              y={volTopY + VOL_H - vh}
              width={candleW}
              height={Math.max(1.5, vh)}
              rx="1.5"
              fill={up ? "#10B981" : "#F43F5E"}
              opacity={hoverIdx === i ? 0.65 : 0.24}
            />
          );
        })}

        {/* Price Series: Candles OR Area */}
        {chartType === "area" ? (
          <>
            {areaFill && <path d={areaFill} fill={`url(#${areaGradId})`} />}
            {areaLine && (
              <path
                d={areaLine}
                fill="none"
                stroke="#8F3BFF"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </>
        ) : (
          candles.map((c, i) => {
            const up = c.close >= c.open;
            const color = up ? "#10B981" : "#F43F5E";
            const x = xAt(i);
            const yHigh = yPrice(c.high);
            const yLow = yPrice(c.low);
            const yOpen = yPrice(c.open);
            const yClose = yPrice(c.close);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(2, Math.abs(yClose - yOpen));

            return (
              <g key={`c-${c.index}`} opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.72}>
                <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.4" />
                <rect
                  x={x - candleW / 2}
                  y={bodyTop}
                  width={candleW}
                  height={bodyH}
                  rx="1.5"
                  fill={color}
                />
              </g>
            );
          })
        )}

        {/* Current / Mark Price Dashed Line + Pill */}
        {currentLinePrice > 0 && (
          <g pointerEvents="none">
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={yPrice(currentLinePrice)}
              y2={yPrice(currentLinePrice)}
              stroke="#8F3BFF"
              strokeWidth="1.2"
              strokeDasharray="4 3"
              opacity="0.85"
            />
            <rect
              x={W - PAD_R + 2}
              y={yPrice(currentLinePrice) - 9}
              width={PAD_R - 4}
              height={18}
              rx="5"
              fill="#8F3BFF"
            />
            <text
              x={W - PAD_R + 6}
              y={yPrice(currentLinePrice) + 3.5}
              className="fill-white font-mono text-[10px] font-bold"
            >
              {fmtPrice(currentLinePrice, priceDecimals)}
            </text>
          </g>
        )}

        {/* Hover Crosshair */}
        {hoverIdx !== null && candles[hoverIdx] && (
          <g pointerEvents="none">
            <line
              x1={xAt(hoverIdx)}
              x2={xAt(hoverIdx)}
              y1={PAD_T}
              y2={H - PAD_B}
              stroke="#9D4EDD"
              strokeOpacity="0.45"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            {chartType === "area" && (
              <circle
                cx={xAt(hoverIdx)}
                cy={yPrice(candles[hoverIdx].close)}
                r="4"
                fill="#9D4EDD"
                stroke="#ffffff"
                strokeWidth="2"
              />
            )}
          </g>
        )}

        {/* X-Axis Labels */}
        {xTicks.map((idx) => (
          <text
            key={`x-${idx}`}
            x={xAt(idx)}
            y={H - 8}
            textAnchor={idx === 0 ? "start" : idx === n - 1 ? "end" : "middle"}
            className="fill-fg-subtle font-mono text-[10px]"
          >
            {candles[idx]?.label ?? ""}
          </text>
        ))}

        {/* Interactive Hover Columns */}
        {candles.map((c, i) => (
          <rect
            key={`hit-${c.index}`}
            x={PAD_L + i * stepW}
            y={PAD_T}
            width={stepW}
            height={H - PAD_T - PAD_B}
            fill="transparent"
            className="cursor-crosshair"
            onMouseEnter={() => setHoverIdx(i)}
          />
        ))}
      </svg>
    </div>
  );
}
