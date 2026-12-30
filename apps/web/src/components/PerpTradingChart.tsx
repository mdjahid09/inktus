"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useTheme } from "@/components/ThemeProvider";
import type {
  HyperliquidConnectionStatus,
  LiveHyperliquidCandle,
} from "@/hooks/useHyperliquidMarket";
import {
  PERP_TIMEFRAMES,
  TIMEFRAME_TO_HL_INTERVAL,
  type PerpTimeframe,
} from "@/lib/hyperliquid";
import { fmtPrice } from "@/lib/showcaseMarkets";

export interface PerpTradingChartProps {
  pair: string;
  baseSymbol: string;
  candles: LiveHyperliquidCandle[];
  latestCandle: LiveHyperliquidCandle | null;
  candlesRevision: number;
  priceDecimals: number;
  timeframe: PerpTimeframe;
  onTimeframeChange: (tf: PerpTimeframe) => void;
  markPrice: number | null;
  change24h: number | null;
  loading: boolean;
  connectionStatus: HyperliquidConnectionStatus;
  error?: string | null;
  onRetry?: () => void;
}

type ChartMode = "candles" | "area";

function formatVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return "0";
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(2)}K`;
  if (vol >= 10) return vol.toFixed(2);
  return vol.toFixed(4);
}

function formatCrosshairTime(unixSec: number, timeframe: PerpTimeframe): string {
  const d = new Date(unixSec * 1000);
  if (timeframe === "1D") {
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function getThemeColors(isDark: boolean) {
  return {
    canvasBg: isDark ? "#020204" : "#FFFFFF",
    textColor: isDark ? "#8E92A4" : "#475569",
    gridColor: isDark ? "rgba(139, 44, 245, 0.07)" : "rgba(15, 23, 42, 0.055)",
    borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0",
    crosshairLine: isDark ? "rgba(139, 44, 245, 0.58)" : "rgba(106, 20, 209, 0.45)",
    crosshairLabelBg: isDark ? "#8B2CF5" : "#6A14D1",
    upColor: isDark ? "#10B981" : "#059669",
    downColor: isDark ? "#F43F5E" : "#E11D48",
    volUpColor: isDark ? "rgba(16, 185, 129, 0.30)" : "rgba(5, 150, 105, 0.25)",
    volDownColor: isDark ? "rgba(244, 63, 94, 0.30)" : "rgba(225, 29, 72, 0.25)",
    areaLine: isDark ? "#8B2CF5" : "#6A14D1",
    areaTop: isDark ? "rgba(139, 44, 245, 0.30)" : "rgba(106, 20, 209, 0.20)",
    areaBottom: isDark ? "rgba(139, 44, 245, 0.0)" : "rgba(106, 20, 209, 0.0)",
  };
}

export function PerpTradingChart({
  pair,
  baseSymbol,
  candles,
  latestCandle,
  candlesRevision,
  priceDecimals,
  timeframe,
  onTimeframeChange,
  markPrice,
  change24h,
  loading,
  connectionStatus,
  error,
  onRetry,
}: PerpTradingChartProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [chartMode, setChartMode] = useState<ChartMode>("candles");
  const [hoveredCandle, setHoveredCandle] = useState<LiveHyperliquidCandle | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const areaSeriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);

  const candlesRef = useRef<LiveHyperliquidCandle[]>(candles);
  const candlesByTimeRef = useRef<Map<number, LiveHyperliquidCandle>>(new Map());
  const lastBarTimeRef = useRef<number | null>(null);
  const appliedRevisionRef = useRef<number>(-1);
  const isDarkRef = useRef<boolean>(isDark);
  const priceDecimalsRef = useRef<number>(priceDecimals);

  candlesRef.current = candles;
  isDarkRef.current = isDark;
  priceDecimalsRef.current = priceDecimals;

  const minMove = useMemo(() => Number((10 ** -Math.min(6, Math.max(0, priceDecimals))).toFixed(6)), [priceDecimals]);

  const applyDefaultViewport = useCallback(
    (barCount: number) => {
      const chart = chartRef.current;
      if (!chart || barCount <= 0) return;
      const desired = TIMEFRAME_TO_HL_INTERVAL[timeframe].defaultVisibleBars;
      chart.priceScale("right").applyOptions({ autoScale: true });
      if (barCount > desired) {
        chart.timeScale().setVisibleLogicalRange({
          from: barCount - desired,
          to: barCount + 4,
        });
      } else {
        chart.timeScale().fitContent();
      }
    },
    [timeframe],
  );

  const handleResetView = useCallback(() => {
    applyDefaultViewport(candlesRef.current.length);
  }, [applyDefaultViewport]);

  const populateSeriesData = useCallback(
    (bars: LiveHyperliquidCandle[], resetViewport: boolean) => {
      const colors = getThemeColors(isDarkRef.current);
      const map = new Map<number, LiveHyperliquidCandle>();
      const candleData: CandlestickData<UTCTimestamp>[] = [];
      const areaData: LineData<UTCTimestamp>[] = [];
      const volumeData: HistogramData<UTCTimestamp>[] = [];

      for (const c of bars) {
        map.set(c.time, c);
        const t = c.time as UTCTimestamp;
        candleData.push({
          time: t,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        });
        areaData.push({
          time: t,
          value: c.close,
        });
        volumeData.push({
          time: t,
          value: c.volume,
          color: c.close >= c.open ? colors.volUpColor : colors.volDownColor,
        });
      }

      candlesByTimeRef.current = map;
      lastBarTimeRef.current = bars.length > 0 ? bars[bars.length - 1].time : null;

      if (candleSeriesRef.current) {
        candleSeriesRef.current.setData(candleData);
      }
      if (areaSeriesRef.current) {
        areaSeriesRef.current.setData(areaData);
      }
      if (volumeSeriesRef.current) {
        volumeSeriesRef.current.setData(volumeData);
      }

      if (resetViewport && bars.length > 0) {
        applyDefaultViewport(bars.length);
      }
    },
    [applyDefaultViewport],
  );

  // 1. Create / recreate chart when mode changes (Candles vs Area); theme updates happen cleanly in place
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const colors = getThemeColors(isDarkRef.current);
    const width = Math.max(240, el.clientWidth);
    const height = Math.max(300, el.clientHeight);

    const chart = createChart(el, {
      width,
      height,
      layout: {
        background: { type: ColorType.Solid, color: colors.canvasBg },
        textColor: colors.textColor,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: colors.gridColor },
        horzLines: { color: colors.gridColor },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: colors.crosshairLine,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: colors.crosshairLabelBg,
        },
        horzLine: {
          color: colors.crosshairLine,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: colors.crosshairLabelBg,
        },
      },
      rightPriceScale: {
        borderColor: colors.borderColor,
        scaleMargins: { top: 0.14, bottom: 0.22 },
      },
      timeScale: {
        borderColor: colors.borderColor,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 5,
        barSpacing: 8,
        minBarSpacing: 2.5,
      },
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
      },
      localization: {
        priceFormatter: (p: number) => fmtPrice(p, priceDecimalsRef.current),
      },
    });

    chartRef.current = chart;
    candleSeriesRef.current = null;
    areaSeriesRef.current = null;

    const priceFormat = {
      type: "price" as const,
      precision: priceDecimalsRef.current,
      minMove: Number((10 ** -Math.min(6, Math.max(0, priceDecimalsRef.current))).toFixed(6)),
    };

    if (chartMode === "candles") {
      candleSeriesRef.current = chart.addSeries(CandlestickSeries, {
        upColor: colors.upColor,
        downColor: colors.downColor,
        borderUpColor: colors.upColor,
        borderDownColor: colors.downColor,
        wickUpColor: colors.upColor,
        wickDownColor: colors.downColor,
        priceFormat,
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineStyle: LineStyle.Dotted,
      });
    } else {
      areaSeriesRef.current = chart.addSeries(AreaSeries, {
        lineColor: colors.areaLine,
        topColor: colors.areaTop,
        bottomColor: colors.areaBottom,
        lineWidth: 2,
        priceFormat,
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineStyle: LineStyle.Dotted,
      });
    }

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });
    volumeSeriesRef.current = volumeSeries;

    const handleCrosshairMove = (param: MouseEventParams<Time>) => {
      if (
        !param.point ||
        !param.time ||
        param.point.x < 0 ||
        param.point.y < 0 ||
        typeof param.time !== "number"
      ) {
        setHoveredCandle(null);
        return;
      }
      const match = candlesByTimeRef.current.get(param.time);
      setHoveredCandle(match ?? null);
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);

    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      chart.applyOptions({
        width: Math.floor(rect.width),
        height: Math.floor(rect.height),
      });
    });
    resizeObserver.observe(el);

    // Immediately hydrate series if candles are already loaded
    if (candlesRef.current.length > 0) {
      populateSeriesData(candlesRef.current, true);
    }

    return () => {
      resizeObserver.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      areaSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [chartMode, populateSeriesData]);

  // 2. Apply theme & price precision changes smoothly without resetting user zoom/pan
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const colors = getThemeColors(isDark);

    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: colors.canvasBg },
        textColor: colors.textColor,
      },
      grid: {
        vertLines: { color: colors.gridColor },
        horzLines: { color: colors.gridColor },
      },
      crosshair: {
        vertLine: {
          color: colors.crosshairLine,
          labelBackgroundColor: colors.crosshairLabelBg,
        },
        horzLine: {
          color: colors.crosshairLine,
          labelBackgroundColor: colors.crosshairLabelBg,
        },
      },
      rightPriceScale: { borderColor: colors.borderColor },
      timeScale: { borderColor: colors.borderColor },
      localization: {
        priceFormatter: (p: number) => fmtPrice(p, priceDecimals),
      },
    });

    const priceFormat = {
      type: "price" as const,
      precision: priceDecimals,
      minMove,
    };

    if (candleSeriesRef.current) {
      candleSeriesRef.current.applyOptions({
        upColor: colors.upColor,
        downColor: colors.downColor,
        borderUpColor: colors.upColor,
        borderDownColor: colors.downColor,
        wickUpColor: colors.upColor,
        wickDownColor: colors.downColor,
        priceFormat,
      });
    }
    if (areaSeriesRef.current) {
      areaSeriesRef.current.applyOptions({
        lineColor: colors.areaLine,
        topColor: colors.areaTop,
        bottomColor: colors.areaBottom,
        priceFormat,
      });
    }
    if (volumeSeriesRef.current && candlesRef.current.length > 0) {
      volumeSeriesRef.current.setData(
        candlesRef.current.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? colors.volUpColor : colors.volDownColor,
        })),
      );
    }
  }, [isDark, priceDecimals, minMove]);

  // 3. Full snapshot load (market switch, timeframe switch, or retry)
  useEffect(() => {
    if (candles.length === 0) {
      setHoveredCandle(null);
      candlesByTimeRef.current.clear();
      lastBarTimeRef.current = null;
      if (candleSeriesRef.current) candleSeriesRef.current.setData([]);
      if (areaSeriesRef.current) areaSeriesRef.current.setData([]);
      if (volumeSeriesRef.current) volumeSeriesRef.current.setData([]);
      return;
    }

    if (appliedRevisionRef.current !== candlesRevision) {
      appliedRevisionRef.current = candlesRevision;
      setHoveredCandle(null);
      populateSeriesData(candles, true);
    }
  }, [candles, candlesRevision, populateSeriesData]);

  // 4. Real-time incremental WS candle updates (never resets zoom/pan)
  useEffect(() => {
    if (!latestCandle || candlesRef.current.length === 0) return;
    if (appliedRevisionRef.current !== candlesRevision) return;

    const lastLoaded = lastBarTimeRef.current;
    if (lastLoaded !== null && latestCandle.time < lastLoaded) {
      // Out-of-order historical bar: safely resync without touching viewport
      populateSeriesData(candlesRef.current, false);
      return;
    }

    const colors = getThemeColors(isDarkRef.current);
    const t = latestCandle.time as UTCTimestamp;
    candlesByTimeRef.current.set(latestCandle.time, latestCandle);
    lastBarTimeRef.current = latestCandle.time;

    try {
      if (candleSeriesRef.current) {
        candleSeriesRef.current.update({
          time: t,
          open: latestCandle.open,
          high: latestCandle.high,
          low: latestCandle.low,
          close: latestCandle.close,
        });
      }
      if (areaSeriesRef.current) {
        areaSeriesRef.current.update({
          time: t,
          value: latestCandle.close,
        });
      }
      if (volumeSeriesRef.current) {
        volumeSeriesRef.current.update({
          time: t,
          value: latestCandle.volume,
          color: latestCandle.close >= latestCandle.open ? colors.volUpColor : colors.volDownColor,
        });
      }
    } catch {
      // Fallback safely if lightweight-charts rejects an out-of-sequence update
      populateSeriesData(candlesRef.current, false);
    }
  }, [latestCandle, candlesRevision, populateSeriesData]);

  const activeBar = hoveredCandle ?? latestCandle ?? candles[candles.length - 1] ?? null;
  const barUp = activeBar ? activeBar.close >= activeBar.open : (change24h ?? 0) >= 0;
  const barDeltaPct =
    activeBar && activeBar.open > 0
      ? ((activeBar.close - activeBar.open) / activeBar.open) * 100
      : null;

  const statusUi = useMemo(() => {
    switch (connectionStatus) {
      case "live":
        return {
          dot: "bg-emerald-500 dark:bg-emerald-400",
          label: "Live · Hyperliquid L1",
          tone: "text-fg-subtle",
        };
      case "connecting":
        return {
          dot: "bg-amber-400 animate-pulse",
          label: "Connecting…",
          tone: "text-amber-600 dark:text-amber-300",
        };
      case "reconnecting":
        return {
          dot: "bg-amber-500 animate-pulse",
          label: "Reconnecting…",
          tone: "text-amber-600 dark:text-amber-300",
        };
      case "offline":
      default:
        return {
          dot: "bg-rose-500",
          label: "Disconnected",
          tone: "text-down",
        };
    }
  }, [connectionStatus]);

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-panel p-3.5 sm:p-4">
      {/* Top Toolbar: Timeframes, Candles/Area Toggle, Reset View, Live Status */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {PERP_TIMEFRAMES.map((tf) => {
            const active = timeframe === tf;
            return (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition cursor-pointer ${
                  active
                    ? "border border-[#8B2CF5]/45 bg-[#8B2CF5]/15 text-[#6A14D1] dark:text-white"
                    : "border border-transparent text-fg-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-line bg-panel-2 p-0.5 text-[11px] font-semibold">
            {(
              [
                { id: "candles", label: "Candles" },
                { id: "area", label: "Area" },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setChartMode(mode.id)}
                className={`rounded-md px-2.5 py-0.5 transition cursor-pointer ${
                  chartMode === mode.id
                    ? "bg-[#8B2CF5] text-white"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleResetView}
            disabled={candles.length === 0}
            title="Reset zoom and pan"
            className="rounded-lg border border-line bg-panel-2 px-2 py-1 text-[11px] font-semibold text-fg-muted transition hover:border-[#8B2CF5]/40 hover:text-fg disabled:opacity-40 cursor-pointer"
          >
            Reset
          </button>

          <span className={`hidden sm:inline-flex items-center gap-1.5 font-mono text-[11px] ${statusUi.tone}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${statusUi.dot}`} />
            {statusUi.label}
          </span>
        </div>
      </div>

      {/* Live Crosshair OHLCV Legend Strip */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="font-sans text-xs font-bold text-fg">{pair}</span>
          {activeBar ? (
            <>
              <span className="text-fg-subtle">
                {formatCrosshairTime(activeBar.time, timeframe)}
              </span>
              <span className="text-fg-subtle">
                O <strong className={barUp ? "text-up" : "text-down"}>{fmtPrice(activeBar.open, priceDecimals)}</strong>
              </span>
              <span className="text-fg-subtle">
                H <strong className={barUp ? "text-up" : "text-down"}>{fmtPrice(activeBar.high, priceDecimals)}</strong>
              </span>
              <span className="text-fg-subtle">
                L <strong className={barUp ? "text-up" : "text-down"}>{fmtPrice(activeBar.low, priceDecimals)}</strong>
              </span>
              <span className="text-fg-subtle">
                C <strong className={barUp ? "text-up" : "text-down"}>{fmtPrice(activeBar.close, priceDecimals)}</strong>
              </span>
              {barDeltaPct !== null && (
                <span className={`font-semibold ${barUp ? "text-up" : "text-down"}`}>
                  {barDeltaPct >= 0 ? "+" : ""}
                  {barDeltaPct.toFixed(2)}%
                </span>
              )}
              <span className="text-fg-subtle">
                Vol{" "}
                <strong className="text-fg">
                  {formatVolume(activeBar.volume)} {baseSymbol}
                </strong>
              </span>
            </>
          ) : (
            <span className="text-fg-subtle">
              {loading ? "Syncing Hyperliquid candles…" : "No candle data"}
            </span>
          )}
        </div>

        {markPrice !== null && (
          <span className="hidden lg:inline text-fg-subtle">
            Mark <strong className="text-fg">${fmtPrice(markPrice, priceDecimals)}</strong>
          </span>
        )}
      </div>

      {/* Interactive TradingView Lightweight-Charts Canvas */}
      <div className="relative h-[380px] sm:h-[420px] w-full overflow-hidden rounded-xl border border-line/80 bg-[#FFFFFF] dark:bg-[#020204]">
        <div ref={containerRef} className="absolute inset-0" />

        {/* Loading Overlay (never shows fake candles) */}
        {loading && candles.length === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#FFFFFF]/92 dark:bg-[#020204]/92 backdrop-blur-[1px]">
            <div className="flex items-end gap-1.5" aria-hidden="true">
              {[26, 42, 32, 54, 38, 48, 30].map((h, idx) => (
                <span
                  key={idx}
                  className="w-1.5 animate-pulse rounded-sm bg-[#8B2CF5]/35"
                  style={{ height: `${h}px`, animationDelay: `${idx * 90}ms` }}
                />
              ))}
            </div>
            <p className="font-mono text-xs text-fg-subtle">
              Connecting to Hyperliquid L1 candles…
            </p>
          </div>
        )}

        {/* Disconnected / Empty State (zero silent fallback) */}
        {!loading && candles.length === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-6 text-center bg-[#FFFFFF]/95 dark:bg-[#020204]/95">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/35 bg-rose-500/10 px-3 py-1 font-mono text-[11px] font-semibold text-down">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
              {connectionStatus === "reconnecting" ? "Reconnecting to Hyperliquid L1" : "Market feed unavailable"}
            </span>
            <p className="max-w-sm text-xs text-fg-subtle">
              {error ?? `Live candlestick history for ${pair} could not be fetched from Hyperliquid L1.`}
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-lg border border-[#8B2CF5]/45 bg-[#8B2CF5]/15 px-3.5 py-1.5 text-xs font-semibold text-[#6A14D1] transition hover:bg-[#8B2CF5]/25 dark:text-white cursor-pointer"
              >
                Retry connection
              </button>
            )}
          </div>
        )}
      </div>

      {/* Subtle Interaction Hint Footer */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-subtle">
        <span>Scroll to zoom · Drag to pan · Hover for live OHLCV</span>
        <span className="font-mono">
          {candles.length > 0 ? `${candles.length} bars · ${timeframe}` : "Waiting for bars"}
        </span>
      </div>
    </div>
  );
}
