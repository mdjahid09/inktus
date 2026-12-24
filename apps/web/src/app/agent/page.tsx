"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { InktusLogo } from "@/components/InktusLogo";
import { useLiveMarkets } from "@/components/LiveMarketProvider";
import { PairLogo } from "@/components/PairLogo";
import { useDexTokens } from "@/hooks/useDexTokens";
import { computePricePrecision, type DexTokenPair } from "@/lib/dexTokens";
import {
  fmtCompactUsd,
  fmtPrice,
  PERP_MARKETS,
  type PerpMarket,
  type SpotMarket,
} from "@/lib/showcaseMarkets";

const QUICK_PROMPTS = [
  "Build a 5x HYPE-USDC long setup",
  "Scan live Ink DEX top pools",
  "Compare BTC vs ZEC funding & momentum",
  "Analyze ETH-USDC liquidation risk",
  "Show me top spot gainers on Ink",
] as const;

interface TradeSetupData {
  marketId: string;
  pair: string;
  base: string;
  logo?: string;
  logoPadded?: boolean;
  href: string;
  side: "long" | "short";
  suggestedLeverage: number;
  maxLeverage: number;
  entryPrice: number;
  entryZone: string;
  tp1: number;
  tp2: number;
  stopLoss: number;
  estLiqPrice: number;
  riskReward: string;
  fundingRate8h: number;
  priceDecimals: number;
  regimeNote: string;
}

interface SnapshotRow {
  id: string;
  pair: string;
  symbol: string;
  logo?: string;
  logoPadded?: boolean;
  badge: string;
  priceText: string;
  change24h: number | null;
  volumeText: string;
  secondaryMetricLabel: string;
  secondaryMetricValue: string;
  href: string;
}

interface MarketSnapshotData {
  title: string;
  subtitle?: string;
  mode: "live-dex" | "perps" | "spot-gainers" | "btc-zec";
  action?: { href: string; label: string };
  staticRows?: SnapshotRow[];
}

interface RiskCalcPreset {
  pair: string;
  base: string;
  side: "long" | "short";
  entryPrice: number;
  stopLoss: number;
  defaultAccountUsd: number;
  defaultRiskPct: number;
  defaultLeverage: number;
  maxLeverage: number;
  priceDecimals: number;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  toolSteps?: string[];
  setup?: TradeSetupData;
  snapshot?: MarketSnapshotData;
  riskCalc?: RiskCalcPreset;
}

interface ThreadItem {
  id: string;
  title: string;
  subtitle: string;
  messages: ChatMessage[];
}

function findLivePerp(livePerps: PerpMarket[], symbolOrPair: string): PerpMarket {
  const key = symbolOrPair.toLowerCase();
  return (
    livePerps.find(
      (m) =>
        m.id.toLowerCase() === key ||
        m.pair.toLowerCase() === key ||
        m.base.toLowerCase() === key ||
        m.priceKey.toLowerCase() === key,
    ) ?? livePerps[0]
  );
}

function buildPerpSetup(
  market: PerpMarket,
  side: "long" | "short",
  leverage: number,
  regimeNote: string,
): TradeSetupData | undefined {
  if (market.markPrice === null || market.markPrice <= 0) return undefined;
  const lev = Math.min(Math.max(1, leverage), market.maxLeverage);
  const entry = market.markPrice;
  const entryLow = entry * (side === "long" ? 0.988 : 0.996);
  const entryHigh = entry * (side === "long" ? 1.004 : 1.012);
  const stopDist = side === "long" ? 0.048 : 0.045;
  const stopLoss = side === "long" ? entry * (1 - stopDist) : entry * (1 + stopDist);
  const tp1 = side === "long" ? entry * (1 + stopDist * 1.65) : entry * (1 - stopDist * 1.65);
  const tp2 = side === "long" ? entry * (1 + stopDist * 2.85) : entry * (1 - stopDist * 2.85);
  const liqDelta = Math.max(0.015, 1 / lev - 0.005);
  const estLiqPrice = side === "long" ? Math.max(0, entry * (1 - liqDelta)) : entry * (1 + liqDelta);

  return {
    marketId: market.id,
    pair: market.pair,
    base: market.base,
    logo: market.logo,
    logoPadded: market.logoPadded,
    href: `/perp?market=${encodeURIComponent(market.pair)}`,
    side,
    suggestedLeverage: lev,
    maxLeverage: market.maxLeverage,
    entryPrice: entry,
    entryZone: `$${fmtPrice(entryLow, market.priceDecimals)} – $${fmtPrice(entryHigh, market.priceDecimals)}`,
    tp1,
    tp2,
    stopLoss,
    estLiqPrice,
    riskReward: "1 : 2.8",
    fundingRate8h: market.fundingRate8h ?? 0,
    priceDecimals: market.priceDecimals,
    regimeNote,
  };
}

function extractRequestedLeverage(prompt: string, fallback: number): number {
  const m = prompt.match(/(\d{1,2})\s*x/i);
  if (!m) return fallback;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 50 ? parsed : fallback;
}

function getToolStepsForPrompt(prompt: string): string[] {
  const q = prompt.toLowerCase();
  if (q.includes("dex") || q.includes("pool") || q.includes("liquidity")) {
    return [
      "Fetching Ink DEX pools…",
      "Ranking liquidity & 24h volume…",
      "Building live market snapshot…",
    ];
  }
  if (q.includes("compare") || (q.includes("btc") && q.includes("zec"))) {
    return [
      "Fetching BTC-USDC & ZEC-USDC telemetry…",
      "Checking funding rates…",
      "Comparing momentum & open interest…",
    ];
  }
  if (q.includes("liquidation") || q.includes("risk")) {
    return [
      "Reading ETH-USDC mark & volatility…",
      "Checking funding rates…",
      "Simulating margin & liquidation buffer…",
    ];
  }
  if (q.includes("spot") || q.includes("gainer")) {
    return [
      "Scanning Ink Spot & xStocks pairs…",
      "Fetching Ink DEX pools…",
      "Ranking 24h top gainers…",
    ];
  }
  return [
    "Reading Ink perpetual orderbook…",
    "Checking funding rates…",
    "Building trade setup…",
  ];
}

function fmtSignedPct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

function fmtSignedFunding(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(4)}%`;
}

function buildCopilotResponse(
  prompt: string,
  livePerps: PerpMarket[],
  liveSpots: SpotMarket[],
  liveDexPairs: DexTokenPair[],
): Omit<ChatMessage, "id" | "role" | "timestamp"> {
  const q = prompt.toLowerCase();
  const toolSteps = getToolStepsForPrompt(prompt);

  // 1. HYPE-USDC setup (or ZEC / BTC / SOL / ETH trade setup)
  if (
    q.includes("hype") ||
    (q.includes("setup") && !q.includes("eth") && !q.includes("btc") && !q.includes("zec"))
  ) {
    const hype = findLivePerp(livePerps, "hype-perp");
    const lev = extractRequestedLeverage(prompt, 5);
    const side = q.includes("short") ? "short" : "long";
    const setup = buildPerpSetup(
      hype,
      side,
      lev,
      `Live mark $${fmtPrice(hype.markPrice, hype.priceDecimals)} · 24h Vol ${fmtCompactUsd(hype.volume24hUsd)} · OI ${fmtCompactUsd(hype.openInterestUsd)}.`,
    );
    if (!setup || hype.markPrice === null) {
      return {
        toolSteps,
        content: `Live price telemetry for ${hype.pair} is currently unavailable or still syncing. Retry once live market prices connect.`,
      };
    }
    return {
      toolSteps,
      content: `Structured a ${lev}x ${side.toUpperCase()} trade plan for ${hype.pair} at live mark $${fmtPrice(hype.markPrice, hype.priceDecimals)}. HYPE is ${fmtSignedPct(hype.change24h)} over 24h with ${fmtCompactUsd(hype.openInterestUsd)} open interest and ${fmtSignedFunding(hype.fundingRate8h)} 8h funding — keeping stop invalidation cleanly below intraday structure preserves a 1:2.8 R:R while maintaining a wide liquidation buffer.`,
      setup,
      riskCalc: {
        pair: hype.pair,
        base: hype.base,
        side,
        entryPrice: hype.markPrice,
        stopLoss: setup.stopLoss,
        defaultAccountUsd: 10_000,
        defaultRiskPct: 1,
        defaultLeverage: lev,
        maxLeverage: hype.maxLeverage,
        priceDecimals: hype.priceDecimals,
      },
    };
  }

  // 2. Scan live Ink DEX top pools
  if (q.includes("dex") || q.includes("pool") || q.includes("scan")) {
    const topPool = liveDexPairs[0];
    const totalLiq = liveDexPairs.reduce((acc, p) => acc + p.liquidityUsd, 0);
    const totalVol = liveDexPairs.reduce((acc, p) => acc + p.volume24hUsd, 0);
    return {
      toolSteps,
      content: topPool
        ? `Scanned ${liveDexPairs.length} active Ink Mainnet DEX pools totaling ${fmtCompactUsd(totalLiq)} liquidity and ${fmtCompactUsd(totalVol)} 24h volume. ${topPool.pair} on ${topPool.dexName} leads flow at ${fmtCompactUsd(topPool.volume24hUsd)} 24h volume (${topPool.change24h >= 0 ? "+" : ""}${topPool.change24h.toFixed(2)}%). Click any pool below to inspect its chart in Spot.`
        : "Fetched active Ink Mainnet DEX pools. Click any pair below to inspect live price, liquidity, and chart telemetry in the Spot terminal.",
      snapshot: {
        title: "Live Ink DEX Top Pools",
        subtitle: "Read-only Ink Mainnet (57073) feed",
        mode: "live-dex",
        action: { href: "/spot", label: "Open Spot Terminal →" },
      },
    };
  }

  // 3. Compare BTC vs ZEC funding & momentum
  if ((q.includes("btc") && q.includes("zec")) || q.includes("compare") || q.includes("zec")) {
    const btc = findLivePerp(livePerps, "btc-perp");
    const zec = findLivePerp(livePerps, "zec-perp");
    const eth = findLivePerp(livePerps, "eth-perp");
    const hype = findLivePerp(livePerps, "hype-perp");
    const zecSetup = buildPerpSetup(
      zec,
      "long",
      5,
      `Live funding ${fmtSignedFunding(zec.fundingRate8h)} vs BTC ${fmtSignedFunding(btc.fundingRate8h)}.`,
    );
    return {
      toolSteps,
      content: `Live comparison: ${zec.pair} trades at ${zec.markPrice !== null ? `$${fmtPrice(zec.markPrice, zec.priceDecimals)}` : "—"} (${fmtSignedPct(zec.change24h)} 24h, ${fmtSignedFunding(zec.fundingRate8h)} 8h FR) vs ${btc.pair} at ${btc.markPrice !== null ? `$${fmtPrice(btc.markPrice, btc.priceDecimals)}` : "—"} (${fmtSignedPct(btc.change24h)} 24h, ${fmtSignedFunding(btc.fundingRate8h)} 8h FR). BTC leads depth with ${fmtCompactUsd(btc.volume24hUsd)} 24h volume and ${fmtCompactUsd(btc.openInterestUsd)} OI.`,
      snapshot: {
        title: "Perpetuals Funding & Momentum Comparison",
        subtitle: "BTC · ZEC · ETH · HYPE (Live)",
        mode: "btc-zec",
        action: { href: `/perp?market=${encodeURIComponent(zec.pair)}`, label: `Trade ${zec.pair} →` },
        staticRows: [btc, zec, eth, hype].map((m) => ({
          id: m.id,
          pair: m.pair,
          symbol: m.base,
          logo: m.logo,
          logoPadded: m.logoPadded,
          badge: `${m.maxLeverage}x`,
          priceText: m.markPrice !== null ? `$${fmtPrice(m.markPrice, m.priceDecimals)}` : "—",
          change24h: m.change24h,
          volumeText: fmtCompactUsd(m.volume24hUsd),
          secondaryMetricLabel: "8h FR",
          secondaryMetricValue: fmtSignedFunding(m.fundingRate8h),
          href: `/perp?market=${encodeURIComponent(m.pair)}`,
        })),
      },
      setup: zecSetup,
    };
  }

  // 4. Analyze ETH-USDC liquidation risk
  if (q.includes("liquidation") || q.includes("risk") || q.includes("eth")) {
    const eth = findLivePerp(livePerps, "eth-perp");
    const lev = extractRequestedLeverage(prompt, 10);
    const side = q.includes("short") ? "short" : "long";
    const setup = buildPerpSetup(
      eth,
      side,
      lev,
      `Live mark $${fmtPrice(eth.markPrice, eth.priceDecimals)} · OI ${fmtCompactUsd(eth.openInterestUsd)}.`,
    );
    if (!setup || eth.markPrice === null) {
      return {
        toolSteps,
        content: `Live ${eth.pair} mark price is still syncing or offline. Retry once the live price feed connects.`,
      };
    }
    return {
      toolSteps,
      content: `At ${lev}x ${side.toUpperCase()} on ${eth.pair} (live mark $${fmtPrice(eth.markPrice, eth.priceDecimals)}), your estimated liquidation sits near $${fmtPrice(setup.estLiqPrice, eth.priceDecimals)} (~${((Math.abs(eth.markPrice - setup.estLiqPrice) / eth.markPrice) * 100).toFixed(1)}% cushion). Keep your stop-loss well inside liquidation (~$${fmtPrice(setup.stopLoss, eth.priceDecimals)}) and tune account size, risk %, or leverage interactively below.`,
      setup,
      riskCalc: {
        pair: eth.pair,
        base: eth.base,
        side,
        entryPrice: eth.markPrice,
        stopLoss: setup.stopLoss,
        defaultAccountUsd: 10_000,
        defaultRiskPct: 1,
        defaultLeverage: lev,
        maxLeverage: eth.maxLeverage,
        priceDecimals: eth.priceDecimals,
      },
    };
  }

  // 5. Show me top spot gainers on Ink
  if (q.includes("spot") || q.includes("gainer") || q.includes("top")) {
    const liveOnly = liveSpots.filter((s) => s.price !== null);
    const topSpot = [...(liveOnly.length > 0 ? liveOnly : liveSpots)]
      .sort((a, b) => (b.change24h ?? -Infinity) - (a.change24h ?? -Infinity))
      .slice(0, 5);
    const first = topSpot[0];
    const second = topSpot[1];
    return {
      toolSteps,
      content:
        first && first.change24h !== null
          ? `Top 24h spot movers on Ink are led by ${first.pair} (${fmtSignedPct(first.change24h)})${second && second.change24h !== null ? ` and ${second.pair} (${fmtSignedPct(second.change24h)})` : ""}. All prices sync live from Hyperliquid & Pyth alongside on-chain Ink DEX pools.`
          : "Live spot prices are syncing — check the table below once market telemetry finishes loading.",
      snapshot: {
        title: "Top Spot Movers on Ink",
        subtitle: "Live 24h performance across Crypto & xStocks",
        mode: "spot-gainers",
        action: { href: "/spot", label: "Open Spot Terminal →" },
        staticRows: topSpot.map((s) => ({
          id: s.id,
          pair: s.pair,
          symbol: s.base,
          logo: s.logo,
          logoPadded: s.logoPadded,
          badge: s.category,
          priceText: s.price !== null ? `$${fmtPrice(s.price, s.priceDecimals)}` : "—",
          change24h: s.change24h,
          volumeText: fmtCompactUsd(s.volume24hUsd),
          secondaryMetricLabel: "24h High",
          secondaryMetricValue: s.high24h !== null ? `$${fmtPrice(s.high24h, s.priceDecimals)}` : "—",
          href: `/spot?market=${encodeURIComponent(s.id)}`,
        })),
      },
    };
  }

  // Default fallback: Live perp + DEX overview
  const eth = findLivePerp(livePerps, "eth-perp");
  const btc = findLivePerp(livePerps, "btc-perp");
  const hype = findLivePerp(livePerps, "hype-perp");
  const zec = findLivePerp(livePerps, "zec-perp");
  return {
    toolSteps,
    content: `Checked your query ("${prompt}") against live Ink perpetuals and DEX feeds. ${eth.pair} is at ${eth.markPrice !== null ? `$${fmtPrice(eth.markPrice, eth.priceDecimals)}` : "—"} (${fmtSignedPct(eth.change24h)}), ${btc.pair} at ${btc.markPrice !== null ? `$${fmtPrice(btc.markPrice, btc.priceDecimals)}` : "—"} (${fmtSignedPct(btc.change24h)}), ${hype.pair} at ${hype.markPrice !== null ? `$${fmtPrice(hype.markPrice, hype.priceDecimals)}` : "—"}, and ${zec.pair} at ${zec.markPrice !== null ? `$${fmtPrice(zec.markPrice, zec.priceDecimals)}` : "—"}. Pick a market below or ask for a leverage trade setup.`,
    snapshot: {
      title: "Ink Markets Snapshot",
      subtitle: "Live perpetuals telemetry",
      mode: "perps",
      action: { href: "/perp", label: "Open Perp Terminal →" },
      staticRows: [btc, eth, hype, zec].map((m) => ({
        id: m.id,
        pair: m.pair,
        symbol: m.base,
        logo: m.logo,
        logoPadded: m.logoPadded,
        badge: `${m.maxLeverage}x`,
        priceText: m.markPrice !== null ? `$${fmtPrice(m.markPrice, m.priceDecimals)}` : "—",
        change24h: m.change24h,
        volumeText: fmtCompactUsd(m.volume24hUsd),
        secondaryMetricLabel: "OI",
        secondaryMetricValue: fmtCompactUsd(m.openInterestUsd),
        href: `/perp?market=${encodeURIComponent(m.pair)}`,
      })),
    },
  };
}

function buildInitialThreads(): ThreadItem[] {
  return [
    {
      id: "thread-welcome",
      title: "Ink Trading Copilot",
      subtitle: "Perps, Spot & Live DEX",
      messages: [
        {
          id: "m-welcome",
          role: "assistant",
          timestamp: "Now",
          content:
            "Welcome to Inktus Agent. Ask me to build a leverage trade setup with interactive risk sizing using live Hyperliquid & Pyth prices, scan live Ink DEX pools, or compare perpetual funding and momentum across BTC, ETH, HYPE, and ZEC.",
        },
      ],
    },
    {
      id: "thread-dex",
      title: "Live Ink DEX Top Pools",
      subtitle: "Read-only /api/dex-tokens",
      messages: [
        {
          id: "m-d1",
          role: "user",
          timestamp: "Live",
          content: "Scan live Ink DEX top pools",
        },
        {
          id: "m-d2",
          role: "assistant",
          timestamp: "Live",
          toolSteps: [
            "Fetching Ink DEX pools…",
            "Ranking liquidity & 24h volume…",
            "Building live market snapshot…",
          ],
          content:
            "Live Ink Mainnet DEX liquidity snapshot loaded below. Top volume pools are sorted by 24h USD turnover — click any pair to open its chart in Spot.",
          snapshot: {
            title: "Live Ink DEX Top Pools",
            subtitle: "Read-only Ink Mainnet (57073) feed",
            mode: "live-dex",
            action: { href: "/spot", label: "Open Spot Terminal →" },
          },
        },
      ],
    },
  ];
}

function formatMessageForCopy(msg: ChatMessage): string {
  const parts = [msg.content];
  if (msg.setup) {
    const s = msg.setup;
    parts.push(
      `\n${s.pair} ${s.side.toUpperCase()} (${s.suggestedLeverage}x)\nEntry: ${s.entryZone}\nTP1: $${fmtPrice(s.tp1, s.priceDecimals)} | TP2: $${fmtPrice(s.tp2, s.priceDecimals)}\nSL: $${fmtPrice(s.stopLoss, s.priceDecimals)} | Est. Liq: $${fmtPrice(s.estLiqPrice, s.priceDecimals)} | R:R ${s.riskReward}`,
    );
  }
  return parts.join("\n");
}

interface PendingRun {
  threadId: string;
  steps: string[];
  activeStepIdx: number;
  streamingText: string;
  phase: "tools" | "streaming";
}

export default function AgentPage() {
  const { perps, spots, status: marketStatus } = useLiveMarkets();
  const { pairs: dexPairs, isLive: dexIsLive, source: dexSource } = useDexTokens();
  const [threads, setThreads] = useState<ThreadItem[]>(() => buildInitialThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>("thread-welcome");
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<PendingRun | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<number[]>([]);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  const clearScheduled = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
      window.clearInterval(id);
    }
    timersRef.current = [];
  };

  useEffect(() => clearScheduled, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeThread.messages.length, pending?.activeStepIdx, pending?.streamingText.length]);

  const liveDexRows = useMemo<SnapshotRow[]>(() => {
    return dexPairs.slice(0, 5).map((p) => {
      const { priceDecimals } = computePricePrecision(p.priceUsd);
      return {
        id: p.id,
        pair: p.pair,
        symbol: p.baseSymbol,
        logo: p.logo,
        logoPadded: p.logoPadded,
        badge: p.dexName,
        priceText: `$${fmtPrice(p.priceUsd, priceDecimals)}`,
        change24h: p.change24h,
        volumeText: fmtCompactUsd(p.volume24hUsd),
        secondaryMetricLabel: "Liq",
        secondaryMetricValue: fmtCompactUsd(p.liquidityUsd),
        href: `/spot?market=${encodeURIComponent(p.id)}`,
      };
    });
  }, [dexPairs]);

  const sendMessage = (rawText: string) => {
    const text = rawText.trim();
    if (!text || pending) return;

    clearScheduled();

    const nowTime = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    const targetId = activeThread.id;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: nowTime,
    };

    setThreads((prev) =>
      prev.map((th) =>
        th.id === targetId
          ? {
              ...th,
              title: th.messages.length <= 1 ? text.slice(0, 34) : th.title,
              messages: [...th.messages, userMsg],
            }
          : th,
      ),
    );
    setInput("");

    const built = buildCopilotResponse(text, perps, spots, dexPairs);
    const steps = built.toolSteps ?? ["Analyzing Ink markets…"];
    setPending({
      threadId: targetId,
      steps,
      activeStepIdx: 0,
      streamingText: "",
      phase: "tools",
    });

    // Step through multi-step tool badges, then stream the text smoothly
    const stepDelay = 300;
    steps.forEach((_, idx) => {
      if (idx === 0) return;
      const t = window.setTimeout(() => {
        setPending((cur) => (cur ? { ...cur, activeStepIdx: idx } : null));
      }, idx * stepDelay);
      timersRef.current.push(t);
    });

    const startStreamAt = steps.length * stepDelay + 120;
    const streamStarter = window.setTimeout(() => {
      const words = built.content.split(" ");
      let wordIdx = 0;
      setPending((cur) =>
        cur ? { ...cur, activeStepIdx: steps.length, phase: "streaming" } : null,
      );

      const interval = window.setInterval(() => {
        wordIdx = Math.min(words.length, wordIdx + 4);
        const partial = words.slice(0, wordIdx).join(" ");
        if (wordIdx >= words.length) {
          window.clearInterval(interval);
          const botMsg: ChatMessage = {
            id: `a-${Date.now()}`,
            role: "assistant",
            timestamp: new Date().toLocaleTimeString("en-US", {
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            }),
            ...built,
          };
          setThreads((prev) =>
            prev.map((th) =>
              th.id === targetId ? { ...th, messages: [...th.messages, botMsg] } : th,
            ),
          );
          setPending(null);
        } else {
          setPending((cur) => (cur ? { ...cur, streamingText: partial } : null));
        }
      }, 36);
      timersRef.current.push(interval);
    }, startStreamAt);
    timersRef.current.push(streamStarter);
  };

  const handleNewChat = () => {
    clearScheduled();
    setPending(null);
    const newId = `thread-${Date.now()}`;
    const fresh: ThreadItem = {
      id: newId,
      title: "New Chat",
      subtitle: "Ink Trading Copilot",
      messages: [
        {
          id: `welcome-${Date.now()}`,
          role: "assistant",
          timestamp: new Date().toLocaleTimeString("en-US", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }),
          content:
            "Started a clean session. Choose a prompt below or ask for a trade setup, live Ink DEX scan, funding comparison, or liquidation analysis.",
        },
      ],
    };
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(newId);
    setInput("");
  };

  const handleClearActiveThread = () => {
    clearScheduled();
    setPending(null);
    const targetId = activeThread.id;
    setThreads((prev) =>
      prev.map((th) =>
        th.id === targetId
          ? {
              ...th,
              title: "Cleared Chat",
              messages: [
                {
                  id: `cleared-${Date.now()}`,
                  role: "assistant",
                  timestamp: new Date().toLocaleTimeString("en-US", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  }),
                  content:
                    "History cleared. Ask me to build a trade setup, scan live Ink DEX pools, or analyze funding and liquidation risk.",
                },
              ],
            }
          : th,
      ),
    );
  };

  const handleSwitchThread = (id: string) => {
    if (id === activeThreadId) return;
    clearScheduled();
    setPending(null);
    setActiveThreadId(id);
  };

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    const t = window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
    timersRef.current.push(t);
  };

  const isWelcomeOnly = activeThread.messages.length === 1 && !pending;

  const dexStatusLabel =
    dexSource === "geckoterminal"
      ? "GeckoTerminal Live"
      : dexSource === "dexscreener"
        ? "DexScreener Live"
        : "Cached Feed";

  return (
    <div className="grid grid-cols-1 gap-4 pb-8 lg:grid-cols-12">
      {/* Left Sidebar: Threads & Live Context */}
      <aside className="flex flex-col gap-4 lg:col-span-3">
        <div className="rounded-2xl border border-line bg-panel p-4 space-y-3 shadow-[var(--card-shadow)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <InktusLogo size={24} />
              <span className="font-display text-base font-extrabold text-fg">Agent</span>
            </div>
            <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[10px] font-semibold text-fg-muted">
              AI Copilot
            </span>
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] py-2.5 text-sm font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90 cursor-pointer"
          >
            <span>+ New Chat</span>
          </button>

          <div className="pt-1">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              Threads
            </div>
            <div className="space-y-1">
              {threads.map((th) => {
                const active = th.id === activeThread.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => handleSwitchThread(th.id)}
                    className={`w-full rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                      active
                        ? "bg-slate-900/[0.08] text-fg dark:bg-white/[0.09] dark:text-white"
                        : "text-fg-muted hover:bg-panel-2 hover:text-fg"
                    }`}
                  >
                    <div className="truncate text-xs sm:text-sm font-semibold">{th.title}</div>
                    <div className="truncate text-[11px] text-fg-subtle">{th.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Context & Quick Links */}
        <div className="rounded-2xl border border-line bg-panel p-4 space-y-3 shadow-[var(--card-shadow)]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
            Connected Feeds
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-fg-muted">Network</span>
              <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-fg">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                Ink 57073
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fg-muted">DEX Telemetry</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-fg">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    dexIsLive ? "bg-emerald-500 dark:bg-emerald-400" : "bg-fg-subtle"
                  }`}
                />
                {dexStatusLabel}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fg-muted">Perps ({PERP_MARKETS.length})</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-fg">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    marketStatus === "live"
                      ? "bg-emerald-500 dark:bg-emerald-400"
                      : marketStatus === "offline"
                        ? "bg-rose-500"
                        : "bg-amber-500"
                  }`}
                />
                {marketStatus === "live"
                  ? "Live"
                  : marketStatus === "offline"
                    ? "Offline"
                    : marketStatus === "loading"
                      ? "Syncing…"
                      : "Delayed"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-line pt-3 text-center text-xs font-semibold">
            <Link
              href="/perp"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
            >
              Perp
            </Link>
            <Link
              href="/spot"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
            >
              Spot
            </Link>
            <Link
              href="/swap"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
            >
              Swap
            </Link>
            <Link
              href="/portfolio"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
            >
              Portfolio
            </Link>
          </div>
        </div>
      </aside>

      {/* Right Main Copilot Chat Workspace */}
      <section className="flex min-h-[640px] flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-[var(--card-shadow)] lg:col-span-9">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-panel-2">
              <InktusLogo size={20} />
            </div>
            <div>
              <h1 className="font-display text-base sm:text-lg font-extrabold leading-tight text-fg">
                Inktus Agent
              </h1>
              <p className="text-xs text-fg-subtle">
                Interactive AI trading copilot · Perps, live Ink DEX pools &amp; risk sizing
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClearActiveThread}
            className="rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-xs font-semibold text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2] cursor-pointer"
          >
            Clear chat
          </button>
        </div>

        {/* Messages Area */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
          {activeThread.messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
              >
                {!isUser && (
                  <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-panel-2">
                    <InktusLogo size={17} />
                  </div>
                )}

                <div
                  className={`max-w-[92%] sm:max-w-[84%] space-y-3 rounded-2xl px-4 py-3.5 text-sm leading-relaxed ${
                    isUser
                      ? "bg-[#0F172A] font-medium text-white dark:bg-white dark:text-[#07060A]"
                      : "border border-line bg-panel-2/60 text-fg dark:bg-[#111117]"
                  }`}
                >
                  {/* Completed Tool Status Trail */}
                  {!isUser && msg.toolSteps && msg.toolSteps.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.toolSteps.map((step) => (
                        <span
                          key={step}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-fg-muted dark:bg-white/[0.03]"
                        >
                          <span className="text-up">✓</span>
                          <span>{step.replace(/…$/, "")}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <p>{msg.content}</p>

                  {/* Actionable Trade Setup Card */}
                  {msg.setup && (
                    <TradeSetupCard
                      setup={msg.setup}
                      copied={copiedId === `setup-${msg.id}`}
                      onCopy={() => handleCopy(`setup-${msg.id}`, formatMessageForCopy(msg))}
                    />
                  )}

                  {/* Live Market Snapshot Card */}
                  {msg.snapshot && (
                    <MarketSnapshotCard
                      snapshot={msg.snapshot}
                      rows={
                        msg.snapshot.mode === "live-dex"
                          ? liveDexRows
                          : msg.snapshot.staticRows ?? []
                      }
                      liveLabel={msg.snapshot.mode === "live-dex" ? dexStatusLabel : undefined}
                      isLive={msg.snapshot.mode === "live-dex" ? dexIsLive : true}
                    />
                  )}

                  {/* Interactive Position & Risk Calculator */}
                  {msg.riskCalc && <RiskCalculatorCard preset={msg.riskCalc} />}

                  {/* Message Footer */}
                  <div
                    className={`flex items-center justify-between gap-3 pt-0.5 text-[11px] ${
                      isUser ? "text-white/70 dark:text-[#07060A]/60" : "text-fg-subtle"
                    }`}
                  >
                    <span className="font-mono">{msg.timestamp}</span>
                    {!isUser && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, formatMessageForCopy(msg))}
                        className="font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                      >
                        {copiedId === msg.id ? "Copied ✓" : "Copy summary"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Empty / Welcome Quick-Start Prompts Grid */}
          {isWelcomeOnly && (
            <div className="ml-0 sm:ml-11 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={`empty-${prompt}`}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/70 px-3.5 py-2.5 text-left text-xs sm:text-[13px] font-medium text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:hover:border-white/[0.2] dark:hover:bg-white/[0.05] cursor-pointer"
                >
                  <span>{prompt}</span>
                  <span className="shrink-0 text-fg-subtle transition group-hover:text-fg">→</span>
                </button>
              ))}
            </div>
          )}

          {/* Active Multi-Step Tool Thinking + Streaming Reply */}
          {pending && pending.threadId === activeThread.id && (
            <div className="flex gap-3">
              <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-panel-2">
                <InktusLogo size={17} />
              </div>
              <div className="max-w-[92%] sm:max-w-[84%] space-y-2.5 rounded-2xl border border-line bg-panel-2/60 px-4 py-3.5 text-sm dark:bg-[#111117]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {pending.steps.map((step, idx) => {
                    const done = idx < pending.activeStepIdx;
                    const active = idx === pending.activeStepIdx && pending.phase === "tools";
                    if (idx > pending.activeStepIdx) return null;
                    return (
                      <span
                        key={step}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                          done
                            ? "border-line bg-panel text-fg-muted dark:bg-white/[0.03]"
                            : "border-violet-500/35 bg-violet-500/10 text-fg"
                        }`}
                      >
                        {done ? (
                          <span className="text-up">✓</span>
                        ) : active ? (
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-500 dark:bg-violet-400" />
                        ) : null}
                        <span>{done ? step.replace(/…$/, "") : step}</span>
                      </span>
                    );
                  })}
                </div>

                {pending.phase === "streaming" && pending.streamingText ? (
                  <p className="leading-relaxed text-fg">
                    {pending.streamingText}
                    <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-fg/75 align-middle" />
                  </p>
                ) : (
                  <div className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-fg-muted" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-fg-muted [animation-delay:120ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-fg-muted [animation-delay:240ms]" />
                  </div>
                )}
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Bottom Quick Chips & Composer */}
        <div className="border-t border-line bg-panel-2/40 p-3.5 sm:p-4 space-y-3 dark:bg-[#0D0D12]">
          <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5">
            {QUICK_PROMPTS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={!!pending}
                onClick={() => sendMessage(chip)}
                className="shrink-0 whitespace-nowrap rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-medium text-fg-muted transition hover:border-slate-300 hover:text-fg disabled:opacity-50 dark:bg-[#121218] dark:hover:border-white/[0.2] cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-end gap-2"
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage(input);
                }
              }}
              placeholder="Ask for a HYPE/ZEC/ETH trade setup, live Ink DEX scan, or liquidation risk…"
              className="input min-h-[44px] max-h-32 resize-none py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={!input.trim() || !!pending}
              className="inline-flex h-[44px] shrink-0 items-center justify-center rounded-xl bg-[#0F172A] px-5 text-sm font-semibold text-white transition hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90 cursor-pointer"
            >
              Send
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}

/** Rich Actionable Trade Setup Card embedded inside assistant responses. */
function TradeSetupCard({
  setup,
  copied,
  onCopy,
}: {
  setup: TradeSetupData;
  copied: boolean;
  onCopy: () => void;
}) {
  const isLong = setup.side === "long";
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel-2/60 px-3.5 py-2.5 dark:bg-white/[0.02]">
        <div className="flex items-center gap-2">
          <PairLogo logo={setup.logo} symbol={setup.base} padded={setup.logoPadded} size={22} />
          <span className="font-display text-sm font-bold text-fg">{setup.pair}</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
              isLong ? "bg-emerald-500/15 text-up" : "bg-rose-500/15 text-down"
            }`}
          >
            {setup.side} {setup.suggestedLeverage}x
          </span>
          <span className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
            R:R {setup.riskReward}
          </span>
        </div>

        <span className="font-mono text-[11px] text-fg-subtle">
          8h FR{" "}
          <strong className={setup.fundingRate8h >= 0 ? "text-up" : "text-down"}>
            {setup.fundingRate8h >= 0 ? "+" : ""}
            {setup.fundingRate8h.toFixed(4)}%
          </strong>
        </span>
      </div>

      <div className="grid grid-cols-2 divide-x divide-y divide-line sm:grid-cols-4 sm:divide-y-0 font-mono text-xs">
        <div className="bg-panel p-3">
          <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            Entry Zone
          </div>
          <div className="mt-1 font-semibold text-fg">{setup.entryZone}</div>
        </div>
        <div className="bg-panel p-3">
          <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            TP1 / TP2
          </div>
          <div className="mt-1 font-semibold text-up">
            ${fmtPrice(setup.tp1, setup.priceDecimals)} / ${fmtPrice(setup.tp2, setup.priceDecimals)}
          </div>
        </div>
        <div className="bg-panel p-3">
          <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            Stop Loss
          </div>
          <div className="mt-1 font-semibold text-down">
            ${fmtPrice(setup.stopLoss, setup.priceDecimals)}
          </div>
        </div>
        <div className="bg-panel p-3">
          <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            Est. Liq ({setup.suggestedLeverage}x)
          </div>
          <div className="mt-1 font-semibold text-amber-600 dark:text-amber-300">
            ${fmtPrice(setup.estLiqPrice, setup.priceDecimals)}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3.5 py-2.5">
        <span className="text-[11px] text-fg-muted">{setup.regimeNote}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCopy}
            className="rounded-full border border-line bg-panel-2 px-3 py-1 text-xs font-medium text-fg transition hover:border-slate-300 dark:bg-white/[0.03] dark:hover:border-white/[0.24] cursor-pointer"
          >
            {copied ? "Copied ✓" : "Copy setup"}
          </button>
          <Link
            href={setup.href}
            className="inline-flex items-center justify-center rounded-full bg-[#0F172A] px-3.5 py-1 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90"
          >
            Trade {setup.pair} →
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Live Read-Only Market Snapshot Card (powered by /api/dex-tokens + Perp/Spot telemetry). */
function MarketSnapshotCard({
  snapshot,
  rows,
  liveLabel,
  isLive,
}: {
  snapshot: MarketSnapshotData;
  rows: SnapshotRow[];
  liveLabel?: string;
  isLive?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel-2/60 px-3.5 py-2 dark:bg-white/[0.02]">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-fg">{snapshot.title}</span>
          {liveLabel && (
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 text-[10px] font-medium text-fg-muted">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLive ? "bg-emerald-500 dark:bg-emerald-400" : "bg-fg-subtle"
                }`}
              />
              {liveLabel}
            </span>
          )}
        </div>
        {snapshot.action && (
          <Link
            href={snapshot.action.href}
            className="text-xs font-semibold text-fg-muted transition hover:text-fg hover:underline"
          >
            {snapshot.action.label}
          </Link>
        )}
      </div>

      <div className="divide-y divide-line">
        {rows.map((row) => {
          const up = (row.change24h ?? 0) >= 0;
          return (
            <Link
              key={row.id}
              href={row.href}
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs transition hover:bg-panel-2/60 dark:hover:bg-white/[0.03]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <PairLogo logo={row.logo} symbol={row.symbol} padded={row.logoPadded} size={22} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-semibold text-fg">{row.pair}</span>
                    <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                      {row.badge}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3 sm:gap-4 font-mono">
                <div className="text-right">
                  <div className="font-semibold text-fg">{row.priceText}</div>
                  <div
                    className={`text-[11px] font-semibold ${
                      row.change24h === null ? "text-fg-subtle" : up ? "text-up" : "text-down"
                    }`}
                  >
                    {row.change24h !== null ? `${up ? "+" : ""}${row.change24h.toFixed(2)}%` : "—"}
                  </div>
                </div>
                <div className="hidden text-right sm:block">
                  <div className="text-fg-muted">{row.volumeText}</div>
                  <div className="text-[10px] text-fg-subtle">24h Vol</div>
                </div>
                <div className="text-right">
                  <div className="text-fg-muted">{row.secondaryMetricValue}</div>
                  <div className="text-[10px] text-fg-subtle">{row.secondaryMetricLabel}</div>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/** Interactive Position & Risk Sizing Calculator embedded directly in chat. */
function RiskCalculatorCard({ preset }: { preset: RiskCalcPreset }) {
  const [accountUsd, setAccountUsd] = useState<number>(preset.defaultAccountUsd);
  const [riskPct, setRiskPct] = useState<number>(preset.defaultRiskPct);
  const [leverage, setLeverage] = useState<number>(preset.defaultLeverage);

  const stopDistPct = Math.max(
    0.005,
    Math.abs(preset.entryPrice - preset.stopLoss) / Math.max(preset.entryPrice, 1e-9),
  );
  const maxRiskUsd = (accountUsd * riskPct) / 100;
  const uncappedNotional = maxRiskUsd / stopDistPct;
  const maxNotionalByLev = accountUsd * leverage;
  const positionUsd = Math.min(uncappedNotional, maxNotionalByLev);
  const capped = uncappedNotional > maxNotionalByLev;
  const positionBase = preset.entryPrice > 0 ? positionUsd / preset.entryPrice : 0;
  const requiredMargin = leverage > 0 ? positionUsd / leverage : positionUsd;

  const liqDelta = Math.max(0.012, 1 / Math.max(1, leverage) - 0.005);
  const estLiq =
    preset.side === "long"
      ? Math.max(0, preset.entryPrice * (1 - liqDelta))
      : preset.entryPrice * (1 + liqDelta);

  const leverageChoices = [2, 5, 10, 20].filter((l) => l <= preset.maxLeverage);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg">
          Position &amp; Risk Calculator · {preset.pair}
        </span>
        <span className="font-mono text-[11px] text-fg-subtle">
          Stop distance {(stopDistPct * 100).toFixed(1)}%
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs">
        {/* Account Size */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-fg-muted">Account Size (USD)</div>
          <div className="grid grid-cols-4 gap-1">
            {[1_000, 5_000, 10_000, 25_000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setAccountUsd(amt)}
                className={`rounded-lg border py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                  accountUsd === amt
                    ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-white dark:bg-white dark:text-[#07060A]"
                    : "border-line bg-panel-2 text-fg-muted hover:text-fg"
                }`}
              >
                ${amt / 1000}K
              </button>
            ))}
          </div>
        </div>

        {/* Risk % */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-fg-muted">Risk per Trade</div>
          <div className="grid grid-cols-4 gap-1">
            {[0.5, 1, 2, 3].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRiskPct(r)}
                className={`rounded-lg border py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                  riskPct === r
                    ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-white dark:bg-white dark:text-[#07060A]"
                    : "border-line bg-panel-2 text-fg-muted hover:text-fg"
                }`}
              >
                {r}%
              </button>
            ))}
          </div>
        </div>

        {/* Leverage */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-fg-muted">Leverage</div>
          <div className="grid grid-cols-4 gap-1">
            {leverageChoices.map((lev) => (
              <button
                key={lev}
                type="button"
                onClick={() => setLeverage(lev)}
                className={`rounded-lg border py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                  leverage === lev
                    ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-white dark:bg-white dark:text-[#07060A]"
                    : "border-line bg-panel-2 text-fg-muted hover:text-fg"
                }`}
              >
                {lev}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Computed Risk Output */}
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-panel-2/70 p-2.5 sm:grid-cols-4 font-mono text-xs">
        <div>
          <div className="font-sans text-[10px] text-fg-subtle">Max Risk</div>
          <div className="mt-0.5 font-semibold text-down">${fmtPrice(maxRiskUsd, 2)}</div>
        </div>
        <div>
          <div className="font-sans text-[10px] text-fg-subtle">
            Suggested Size {capped ? "(Max Lev)" : ""}
          </div>
          <div className="mt-0.5 font-semibold text-fg">
            ${fmtPrice(positionUsd, 0)}
            <span className="ml-1 text-[10px] font-normal text-fg-muted">
              ({positionBase.toFixed(preset.entryPrice > 1000 ? 3 : 1)} {preset.base})
            </span>
          </div>
        </div>
        <div>
          <div className="font-sans text-[10px] text-fg-subtle">Req. Margin</div>
          <div className="mt-0.5 font-semibold text-fg-muted">${fmtPrice(requiredMargin, 2)}</div>
        </div>
        <div>
          <div className="font-sans text-[10px] text-fg-subtle">Est. Liq ({leverage}x)</div>
          <div className="mt-0.5 font-semibold text-amber-600 dark:text-amber-300">
            ${fmtPrice(estLiq, preset.priceDecimals)}
          </div>
        </div>
      </div>
    </div>
  );
}
