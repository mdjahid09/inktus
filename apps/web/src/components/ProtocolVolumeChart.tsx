"use client";

import { useMemo, useState } from "react";
import {
  formatQuoteMetric,
  formatStatsUsd,
  type StatsTimeframe,
  type VolumeBucket,
} from "@/lib/protocolStats";

type ChartMode = "both" | "cumulative" | "bucketed";

interface Props {
  buckets: VolumeBucket[];
  timeframe: StatsTimeframe;
  unitMode: "usd" | "quote";
  quoteSymbol?: string;
  priceUnavailable?: boolean;
}

const CHART_W = 760;
const CHART_H = 270;
const PAD_L = 56;
const PAD_R = 56;
const PAD_T = 18;
const PAD_B = 34;

function compactAxis(v: number, isUsd: boolean): string {
  if (!Number.isFinite(v) || v <= 0) return isUsd ? "$0" : "0";
  const prefix = isUsd ? "$" : "";
  if (v >= 1_000_000) return `${prefix}${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${prefix}${(v / 1_000).toFixed(1)}K`;
  if (v >= 10) return `${prefix}${v.toFixed(0)}`;
  if (v >= 1) return `${prefix}${v.toFixed(2)}`;
  if (v >= 0.01) return `${prefix}${v.toFixed(2)}`;
  return `${prefix}${v.toFixed(4)}`;
}

export function ProtocolVolumeChart({
  buckets,
  timeframe,
  unitMode,
  quoteSymbol = "ETH",
  priceUnavailable = false,
}: Props) {
  const [mode, setMode] = useState<ChartMode>("both");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const plotW = CHART_W - PAD_L - PAD_R;
  const plotH = CHART_H - PAD_T - PAD_B;

  const { maxBucket, maxCum, hasVolume } = useMemo(() => {
    let mb = 0;
    let mc = 0;
    for (const b of buckets) {
      if (b.bucketValue > mb) mb = b.bucketValue;
      if (b.cumulativeValue > mc) mc = b.cumulativeValue;
    }
    return {
      maxBucket: mb > 0 ? mb * 1.15 : 1,
      maxCum: mc > 0 ? mc * 1.12 : 1,
      hasVolume: mc > 0,
    };
  }, [buckets]);

  const formatVal = (v: number) =>
    unitMode === "usd" ? formatStatsUsd(v) : formatQuoteMetric(v, quoteSymbol);

  const n = buckets.length;
  const stepW = n > 0 ? plotW / n : plotW;
  const barW = Math.max(4, Math.min(26, stepW * 0.62));

  const xCenter = (i: number) => PAD_L + i * stepW + stepW / 2;
  const yBucket = (v: number) => PAD_T + plotH - (v / maxBucket) * plotH;
  const yCum = (v: number) => PAD_T + plotH - (v / maxCum) * plotH;

  const linePath = useMemo(() => {
    if (n === 0) return "";
    return buckets
      .map((b, i) => `${i === 0 ? "M" : "L"}${xCenter(i).toFixed(1)},${yCum(b.cumulativeValue).toFixed(1)}`)
      .join(" ");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buckets, maxCum, n]);

  const areaPath = useMemo(() => {
    if (n === 0 || !linePath) return "";
    const firstX = xCenter(0).toFixed(1);
    const lastX = xCenter(n - 1).toFixed(1);
    const baseY = (PAD_T + plotH).toFixed(1);
    return `${linePath} L${lastX},${baseY} L${firstX},${baseY} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linePath, n]);

  const hovered = hoverIdx !== null ? buckets[hoverIdx] : null;
  const windowTotal = n > 0 ? buckets[n - 1].cumulativeValue : 0;
  const windowSwaps = buckets.reduce((acc, b) => acc + b.swaps, 0);

  // Pick 5 evenly spaced X labels so ticks never collide
  const xTickIndices = useMemo(() => {
    if (n <= 1) return [0];
    const desired = Math.min(5, n);
    const set = new Set<number>();
    for (let i = 0; i < desired; i++) {
      set.add(Math.round((i * (n - 1)) / (desired - 1)));
    }
    return [...set];
  }, [n]);

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-panel p-4 sm:p-5">
      {/* Header row */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-fg">Volume Trend</h2>
            <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg-muted">
              {timeframe === "ALL" ? "All time" : timeframe}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-2xl sm:text-[1.65rem] font-extrabold tracking-tight text-fg">
              {priceUnavailable && unitMode === "usd" ? "N/A" : formatVal(windowTotal)}
            </span>
            <span className="text-xs text-fg-muted">
              {windowSwaps.toLocaleString()} {windowSwaps === 1 ? "swap" : "swaps"} in window
            </span>
          </div>
        </div>

        {/* Series toggle: Both | Cumulative | Bucketed */}
        <div className="inline-flex items-center rounded-xl border border-line bg-panel-2 p-1 text-xs font-semibold">
          {(
            [
              { id: "both", label: "Both" },
              { id: "cumulative", label: "Cumulative" },
              { id: "bucketed", label: "Bucketed" },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  active
                    ? "bg-[#7C3AED] text-white dark:bg-[#9D4EDD]"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hover inspection bar (always fixed height so layout never jumps) */}
      <div className="mb-2 flex min-h-[24px] flex-wrap items-center justify-between gap-2 text-xs">
        {hovered ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
            <span className="font-semibold text-fg">{hovered.label}</span>
            <span className="text-fg-muted">
              Bucket:{" "}
              <strong className="text-ink-600 dark:text-ink-300">
                {priceUnavailable && unitMode === "usd" ? "N/A" : formatVal(hovered.bucketValue)}
              </strong>
            </span>
            <span className="text-fg-muted">
              Cumulative:{" "}
              <strong className="text-fg">
                {priceUnavailable && unitMode === "usd" ? "N/A" : formatVal(hovered.cumulativeValue)}
              </strong>
            </span>
            <span className="text-fg-subtle">
              {hovered.swaps} {hovered.swaps === 1 ? "swap" : "swaps"}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-4 text-xs text-fg-subtle">
            {(mode === "both" || mode === "bucketed") && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#7C3AED]/45 dark:bg-[#9D4EDD]/55" />
                Bucket volume
              </span>
            )}
            {(mode === "both" || mode === "cumulative") && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 rounded-full bg-[#7C3AED] dark:bg-[#B37BF0]" />
                Cumulative volume
              </span>
            )}
          </div>
        )}
        <span className="hidden sm:inline text-[11px] text-fg-subtle">Hover bars to inspect</span>
      </div>

      {/* Responsive SVG chart */}
      <div className="relative w-full">
        {!hasVolume ? (
          <div className="grid h-[240px] place-items-center rounded-xl border border-dashed border-line bg-panel-2/40 text-center px-4">
            <div>
              <p className="text-sm font-semibold text-fg-muted">No swaps recorded in this window</p>
              <p className="mt-1 text-xs text-fg-subtle">
                Switch timeframe to <span className="font-mono font-semibold text-fg">All</span> or select{" "}
                <span className="font-mono font-semibold text-fg">All pairs · USD</span> to view full history.
              </p>
            </div>
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="h-[240px] sm:h-[270px] w-full select-none overflow-visible"
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label="Protocol trading volume chart"
          >
            <defs>
              <linearGradient id="inktusCumFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9D4EDD" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="inktusBarFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#6D28D9" stopOpacity="0.22" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines + Left Y axis (Bucket or Cumulative) + Right Y axis (Cumulative in Both mode) */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = PAD_T + plotH * (1 - frac);
              const leftMax = mode === "cumulative" ? maxCum : maxBucket;
              return (
                <g key={frac}>
                  <line
                    x1={PAD_L}
                    x2={CHART_W - PAD_R}
                    y1={y}
                    y2={y}
                    className="stroke-line/70"
                    strokeDasharray={frac === 0 ? undefined : "3 4"}
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_L - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-fg-subtle font-mono text-[10px]"
                  >
                    {compactAxis(leftMax * frac, unitMode === "usd")}
                  </text>
                  {mode === "both" && (
                    <text
                      x={CHART_W - PAD_R + 8}
                      y={y + 3.5}
                      textAnchor="start"
                      className="fill-ink-600/80 dark:fill-ink-300/80 font-mono text-[10px]"
                    >
                      {compactAxis(maxCum * frac, unitMode === "usd")}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Cumulative Area Fill */}
            {(mode === "both" || mode === "cumulative") && areaPath && (
              <path d={areaPath} fill="url(#inktusCumFill)" />
            )}

            {/* Bucketed Volume Bars */}
            {(mode === "both" || mode === "bucketed") &&
              buckets.map((b, i) => {
                const h = (b.bucketValue / maxBucket) * plotH;
                const y = PAD_T + plotH - h;
                const x = xCenter(i) - barW / 2;
                const isHot = hoverIdx === i;
                return (
                  <rect
                    key={b.startTs}
                    x={x}
                    y={Math.min(y, PAD_T + plotH - (b.bucketValue > 0 ? 2 : 0))}
                    width={barW}
                    height={b.bucketValue > 0 ? Math.max(2, h) : 0}
                    rx="3"
                    fill={isHot ? "#9D4EDD" : "url(#inktusBarFill)"}
                    opacity={hoverIdx === null || isHot ? 1 : 0.45}
                  />
                );
              })}

            {/* Cumulative Line */}
            {(mode === "both" || mode === "cumulative") && linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="#9D4EDD"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Hover crosshair + active point */}
            {hoverIdx !== null && hovered && (
              <g pointerEvents="none">
                <line
                  x1={xCenter(hoverIdx)}
                  x2={xCenter(hoverIdx)}
                  y1={PAD_T}
                  y2={PAD_T + plotH}
                  stroke="#9D4EDD"
                  strokeOpacity="0.45"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {(mode === "both" || mode === "cumulative") && (
                  <circle
                    cx={xCenter(hoverIdx)}
                    cy={yCum(hovered.cumulativeValue)}
                    r="4.5"
                    fill="#9D4EDD"
                    stroke="white"
                    strokeWidth="2"
                  />
                )}
              </g>
            )}

            {/* X-axis tick labels */}
            {xTickIndices.map((idx) => (
              <text
                key={idx}
                x={xCenter(idx)}
                y={CHART_H - 10}
                textAnchor={idx === 0 ? "start" : idx === n - 1 ? "end" : "middle"}
                className="fill-fg-subtle font-mono text-[10px]"
              >
                {buckets[idx]?.label ?? ""}
              </text>
            ))}

            {/* Invisible full-height hover hit targets */}
            {buckets.map((b, i) => (
              <rect
                key={`hit-${b.startTs}`}
                x={PAD_L + i * stepW}
                y={PAD_T}
                width={stepW}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(i)}
              />
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}
