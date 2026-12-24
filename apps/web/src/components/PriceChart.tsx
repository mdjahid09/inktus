"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp,
} from "lightweight-charts";
import { formatEther } from "viem";
import type { TradeLog } from "@/hooks/useTradeLogs";
import { useTheme } from "@/components/ThemeProvider";
import { formatSmall } from "@/lib/format";

const INTERVALS = [
  { label: "1m", sec: 60 },
  { label: "5m", sec: 300 },
  { label: "15m", sec: 900 },
  { label: "1h", sec: 3600 },
] as const;

type ChartMode = "candle" | "line";

function toCandles(trades: TradeLog[], interval: number, initialPrice?: number): CandlestickData<UTCTimestamp>[] {
  const candles: CandlestickData<UTCTimestamp>[] = [];
  let prevClose = initialPrice;
  for (const t of trades) {
    const p = Number(formatEther(t.price));
    if (!Number.isFinite(p) || p <= 0) continue;
    const bucket = (Math.floor(t.timestamp / interval) * interval) as UTCTimestamp;
    const last = candles[candles.length - 1];
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, p);
      last.low = Math.min(last.low, p);
      last.close = p;
    } else {
      const open = prevClose && prevClose > 0 ? prevClose : p;
      candles.push({ time: bucket, open, high: Math.max(open, p), low: Math.min(open, p), close: p });
    }
    prevClose = p;
  }
  return candles;
}

function toLinePoints(candles: CandlestickData<UTCTimestamp>[]): LineData<UTCTimestamp>[] {
  return candles.map((c) => ({ time: c.time, value: c.close }));
}

export function PriceChart({
  trades,
  initialPrice,
  quoteSymbol = "ETH",
}: {
  trades: TradeLog[];
  initialPrice?: number;
  quoteSymbol?: string;
}) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);

  const [interval, setIntervalSec] = useState<number>(60);
  const [chartMode, setChartMode] = useState<ChartMode>("candle");

  const candles = useMemo(() => toCandles(trades, interval, initialPrice), [trades, interval, initialPrice]);
  const lineData = useMemo(() => toLinePoints(candles), [candles]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme === "dark";
    const textColor = isDark ? "#9D8BB5" : "#4A4863";
    const gridColor = isDark ? "rgba(38, 21, 66, 0.7)" : "rgba(228, 225, 242, 0.85)";
    const borderColor = isDark ? "#261542" : "#E4E1F2";
    const accent = isDark ? "#8F3BFF" : "#7C3AED";

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor,
        fontFamily: "ui-sans-serif, system-ui",
        attributionLogo: false,
      },
      grid: { vertLines: { color: gridColor }, horzLines: { color: gridColor } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor },
      timeScale: { borderColor, timeVisible: true, secondsVisible: false },
    });

    chartRef.current = chart;
    candleRef.current = null;
    areaRef.current = null;

    if (chartMode === "candle") {
      candleRef.current = chart.addSeries(CandlestickSeries, {
        upColor: "#22c55e",
        downColor: "#f43f5e",
        borderVisible: false,
        wickUpColor: "#22c55e",
        wickDownColor: "#f43f5e",
        priceFormat: { type: "custom", minMove: 1e-12, formatter: (p: number) => formatSmall(p, 4) },
      });
    } else {
      areaRef.current = chart.addSeries(AreaSeries, {
        lineColor: accent,
        topColor: isDark ? "rgba(157, 78, 221, 0.35)" : "rgba(124, 58, 237, 0.25)",
        bottomColor: "rgba(124, 58, 237, 0.0)",
        lineWidth: 2,
        priceFormat: { type: "custom", minMove: 1e-12, formatter: (p: number) => formatSmall(p, 4) },
      });
    }

    return () => {
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      areaRef.current = null;
    };
  }, [chartMode, theme]);

  useEffect(() => {
    if (chartMode === "candle" && candleRef.current) {
      candleRef.current.setData(candles);
    } else if (chartMode === "line" && areaRef.current) {
      areaRef.current.setData(lineData);
    }
    if (candles.length) chartRef.current?.timeScale().fitContent();
  }, [candles, lineData, chartMode]);

  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-fg">Price Chart ({quoteSymbol})</span>
          <div className="flex rounded-lg border border-line bg-panel-2 p-0.5 text-xs">
            {(
              [
                { id: "line", label: "Line" },
                { id: "candle", label: "Candle" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setChartMode(m.id)}
                className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
                  chartMode === m.id ? "bg-ink-500 text-white shadow-xs" : "text-fg-muted hover:text-fg"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-1">
          {INTERVALS.map((i) => (
            <button
              key={i.label}
              type="button"
              onClick={() => setIntervalSec(i.sec)}
              className={`chip px-2.5 py-1 ${interval === i.sec ? "chip-active" : ""}`}
            >
              {i.label}
            </button>
          ))}
        </div>
      </div>
      <div className="relative h-[340px]">
        <div ref={containerRef} className="absolute inset-0" />
        {candles.length === 0 && (
          <div className="absolute inset-0 grid place-items-center text-sm text-fg-subtle">
            No trades yet — be the first swapper on Uniswap v4.
          </div>
        )}
      </div>
    </div>
  );
}
