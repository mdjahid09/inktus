"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { InktusLogo } from "@/components/InktusLogo";

interface InsightRow {
  label: string;
  metric: string;
  change?: string;
  positive?: boolean;
  note?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  insights?: {
    title: string;
    rows: InsightRow[];
    action?: { href: string; label: string };
  };
}

interface ThreadPreset {
  id: string;
  title: string;
  subtitle: string;
  messages: ChatMessage[];
}

const SUGGESTED_PROMPTS = [
  "Check perp funding rates",
  "Show top gainers",
  "Scan Ink DEX liquidity & top pairs",
  "Compare wNVDAx vs ETH spot liquidity",
  "Build a 5x ETH-PERP trade plan",
  "Analyze trending Ink tokens",
];

function buildMockAssistantReply(prompt: string): Omit<ChatMessage, "id" | "role" | "timestamp"> {
  const q = prompt.toLowerCase();

  if (q.includes("gainer") || q.includes("top")) {
    return {
      content:
        "Here are the strongest 24h movers across Ink spot and perpetual showcase markets. Momentum is led by SOL-PERP and tokenized AI equities (wPLTRx / wNVDAx) on tightening spreads.",
      insights: {
        title: "24h Top Gainers (Showcase)",
        rows: [
          { label: "SOL-PERP", metric: "$178.45", change: "+6.12%", positive: true, note: "$94.2M vol" },
          { label: "wPLTRx / USDC", metric: "$205.35", change: "+5.71%", positive: true, note: "xStocks" },
          { label: "ETH / USDC", metric: "$2,642.85", change: "+4.18%", positive: true, note: "$48.9M vol" },
          { label: "wNVDAx / USDC", metric: "$144.62", change: "+3.42%", positive: true, note: "NVIDIA" },
        ],
        action: { href: "/spot", label: "Open Spot Terminal →" },
      },
    };
  }

  if (q.includes("trending") || q.includes("analyze")) {
    return {
      content:
        "Scanning Ink Mainnet (57073) v4 pools and orderflow: activity is concentrated in zero-tax ETH-paired launches alongside wNVDAx-paired equity tokens. Permanent LP locks eliminate rug-pull liquidity drains, while 1s block times keep slippage tight.",
      insights: {
        title: "Trending Ink Activity Snapshot",
        rows: [
          { label: "$IGHOST (ETH v4)", metric: "0% creator tax", change: "High activity", positive: true, note: "LP locked" },
          { label: "$IINU (wNVDAx v4)", metric: "0% creator tax", change: "xStock pair", positive: true, note: "Tracks NVDA" },
          { label: "$BEAST (ETH v4)", metric: "0.50% tax", change: "80/20 split", positive: true, note: "Active pool" },
          { label: "ETH / USDC Spot", metric: "$2,642.85", change: "+4.18%", positive: true, note: "0.01% spread" },
        ],
        action: { href: "/", label: "Browse Markets →" },
      },
    };
  }

  if (q.includes("funding") || q.includes("perp") || q.includes("trade plan") || q.includes("5x")) {
    return {
      content:
        "Perpetual funding is moderately positive across crypto majors (+0.0098% to +0.0142% / 8h), while TSLA-PERP sits slightly negative (-0.0042%), offering carry for longs. For a disciplined 5x ETH-PERP long around $2,643, a 19.5% liquidation cushion keeps drawdown well below recent 24h lows ($2,516.50).",
      insights: {
        title: "Perp Funding & 5x ETH Plan",
        rows: [
          { label: "ETH-PERP Funding", metric: "+0.0114% / 8h", change: "OI $62.4M", positive: true },
          { label: "SOL-PERP Funding", metric: "+0.0142% / 8h", change: "OI $31.8M", positive: true },
          { label: "TSLA-PERP Funding", metric: "-0.0042% / 8h", change: "Longs earn", positive: true },
          { label: "5x ETH-PERP Est. Liq", metric: "~$2,127.70", change: "Entry $2,643.10", positive: true },
        ],
        action: { href: "/perp", label: "Launch Perp Terminal →" },
      },
    };
  }

  if (q.includes("wnvdax") || q.includes("spot") || q.includes("liquidity") || q.includes("depth")) {
    return {
      content:
        "ETH / USDC holds the deepest top-of-book depth ($48.9M 24h volume, 0.01% spread), while wNVDAx / USDC leads tokenized equity flow ($16.5M 24h volume, 0.02% spread). On Ink Mainnet, live quote/xStock swaps route through multi-DEX aggregation via LI.FI with zero Inktus markup.",
      insights: {
        title: "Spot Depth Comparison (ETH vs wNVDAx)",
        rows: [
          { label: "ETH / USDC", metric: "$2,642.85", change: "0.01% spread", positive: true, note: "$48.9M 24h" },
          { label: "wNVDAx / USDC", metric: "$144.62", change: "0.02% spread", positive: true, note: "$16.5M 24h" },
          { label: "wSPYx / USDC", metric: "$738.40", change: "0.01% spread", positive: true, note: "$21.3M 24h" },
        ],
        action: { href: "/swap", label: "Swap Quote / xStocks →" },
      },
    };
  }

  if (q.includes("dex") || q.includes("v4") || q.includes("hook") || q.includes("fee") || q.includes("scan")) {
    return {
      content:
        "Live Ink L2 DEX liquidity is anchored by Velodrome Slipstream and Uniswap v3 pools, led by WETH / USDC, WETH / USDT0, kBTC / WETH, and USDC / USDG. You can inspect read-only DEX feeds inside the Spot terminal or execute multi-DEX quote swaps directly via /swap.",
      insights: {
        title: "Ink DEX Liquidity Overview",
        rows: [
          { label: "WETH / USDC", metric: "Velodrome", change: "Deepest pool", positive: true, note: "Core ETH pair" },
          { label: "WETH / USDT0", metric: "Uniswap v3", change: "Tight spread", positive: true, note: "Active flow" },
          { label: "kBTC / WETH", metric: "Velodrome", change: "Kraken BTC", positive: true, note: "High TVL" },
          { label: "USDC / USDG", metric: "Velodrome", change: "Stable pool", positive: true, note: "Low slippage" },
        ],
        action: { href: "/spot", label: "Inspect Spot & DEX Pairs →" },
      },
    };
  }

  return {
    content:
      `Got it — I checked your prompt ("${prompt}") against the Ink L2 showcase telemetry. Right now ETH spot sits near $2,642.85 (+4.18%), perp open interest across Ink markets totals $275.4M, and tokenized stocks like wNVDAx and wPLTRx are leading equity volume. Ask me to drill into top gainers, perp funding, or a specific leverage plan.`,
    insights: {
      title: "Ink L2 Market Pulse",
      rows: [
        { label: "ETH / USDC", metric: "$2,642.85", change: "+4.18%", positive: true },
        { label: "wNVDAx / USDC", metric: "$144.62", change: "+3.42%", positive: true },
        { label: "BTC-PERP", metric: "$91,420.5", change: "+2.84%", positive: true },
      ],
      action: { href: "/stats", label: "View Live Ink Stats →" },
    },
  };
}

const INITIAL_THREADS: ThreadPreset[] = [
  {
    id: "thread-welcome",
    title: "Ink Market Copilot",
    subtitle: "Spot, Perps & v4 Analytics",
    messages: [
      {
        id: "m-welcome",
        role: "assistant",
        timestamp: "14:20",
        content:
          "Welcome to Inktus Agent. I can summarize trending Ink L2 tokens, scan 24h top gainers, compare Spot & xStocks liquidity, or draft a risk-managed Perp setup. Pick a prompt below or type any question.",
      },
    ],
  },
  {
    id: "thread-funding",
    title: "Perp Funding Scan",
    subtitle: "8h carry & OI snapshot",
    messages: [
      {
        id: "m-f1",
        role: "user",
        timestamp: "13:54",
        content: "Check perp funding rates",
      },
      {
        id: "m-f2",
        role: "assistant",
        timestamp: "13:54",
        ...buildMockAssistantReply("Check perp funding rates"),
      },
    ],
  },
  {
    id: "thread-xstocks",
    title: "xStocks Liquidity Brief",
    subtitle: "wNVDAx vs ETH depth",
    messages: [
      {
        id: "m-x1",
        role: "user",
        timestamp: "12:30",
        content: "Compare wNVDAx vs ETH spot liquidity",
      },
      {
        id: "m-x2",
        role: "assistant",
        timestamp: "12:30",
        ...buildMockAssistantReply("Compare wNVDAx vs ETH spot liquidity"),
      },
    ],
  },
];

export default function AgentPage() {
  const [threads, setThreads] = useState<ThreadPreset[]>(INITIAL_THREADS);
  const [activeThreadId, setActiveThreadId] = useState<string>(INITIAL_THREADS[0].id);
  const [input, setInput] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeThread.messages.length, isThinking]);

  const sendMessage = (rawText: string) => {
    const text = rawText.trim();
    if (!text || isThinking) return;

    const nowTime = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: nowTime,
    };

    const targetId = activeThread.id;
    setThreads((prev) =>
      prev.map((th) =>
        th.id === targetId
          ? {
              ...th,
              title: th.messages.length <= 1 ? text.slice(0, 32) : th.title,
              messages: [...th.messages, userMsg],
            }
          : th,
      ),
    );
    setInput("");
    setIsThinking(true);

    setTimeout(() => {
      const reply = buildMockAssistantReply(text);
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        timestamp: new Date().toLocaleTimeString("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
        ...reply,
      };
      setThreads((prev) =>
        prev.map((th) =>
          th.id === targetId ? { ...th, messages: [...th.messages, botMsg] } : th,
        ),
      );
      setIsThinking(false);
    }, 420);
  };

  const handleNewChat = () => {
    const newId = `thread-${Date.now()}`;
    const fresh: ThreadPreset = {
      id: newId,
      title: "New Chat",
      subtitle: "Ink L2 Copilot",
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
            "Started a fresh session. Ask me to analyze trending Ink tokens, check top gainers, inspect perp funding rates, or compare xStocks liquidity.",
        },
      ],
    };
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(newId);
    setInput("");
  };

  const handleCopy = (msg: ChatMessage) => {
    void navigator.clipboard?.writeText(msg.content);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="grid grid-cols-1 gap-4 pb-6 lg:grid-cols-12">
      {/* Left Context & Threads Sidebar */}
      <aside className="flex flex-col gap-4 lg:col-span-3">
        <div className="rounded-2xl border border-[#261542] bg-[#120722]/60 p-4 backdrop-blur-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <InktusLogo size={24} />
              <span className="font-display text-base font-extrabold text-white">Agent</span>
            </div>
            <span className="rounded-full border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 px-2 py-0.5 text-[10px] font-bold text-[#D4B3FF] shadow-[0_0_10px_rgba(143,59,255,0.2)]">
              Preview
            </span>
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#7B2CBF] to-[#5A189A] py-2.5 text-sm font-bold text-white shadow-[0_0_20px_rgba(123,44,191,0.38)] transition hover:brightness-110 cursor-pointer"
          >
            <span>+ New Chat</span>
          </button>

          <div className="pt-1">
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64557A]">
              Recent Threads
            </div>
            <div className="space-y-1">
              {threads.map((th) => {
                const active = th.id === activeThread.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => setActiveThreadId(th.id)}
                    className={`w-full rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                      active
                        ? "border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 text-white shadow-[0_0_15px_rgba(143,59,255,0.2)]"
                        : "border border-transparent text-[#9D8BB5] hover:bg-[#150A27] hover:text-white"
                    }`}
                  >
                    <div className="truncate text-xs sm:text-sm font-semibold">{th.title}</div>
                    <div className="truncate text-[11px] text-[#64557A]">{th.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Context & Quick Links Card */}
        <div className="rounded-2xl border border-[#261542] bg-[#120722]/60 p-4 backdrop-blur-sm space-y-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-fg-subtle">
            Context Scope
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-fg-muted">Network</span>
              <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-fg">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Ink 57073
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fg-muted">Execution</span>
              <span className="font-mono text-fg-muted">Showcase Copilot</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fg-muted">Feeds</span>
              <span className="font-mono text-fg-muted">Spot · Perp · v4</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 border-t border-line/70 pt-3 text-center text-xs font-semibold">
            <Link
              href="/perp"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-ink-500/60 hover:text-fg"
            >
              Perp
            </Link>
            <Link
              href="/spot"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-ink-500/60 hover:text-fg"
            >
              Spot
            </Link>
            <Link
              href="/swap"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-ink-500/60 hover:text-fg"
            >
              Swap
            </Link>
            <Link
              href="/stats"
              className="rounded-lg border border-line bg-panel-2 py-1.5 text-fg-muted transition hover:border-ink-500/60 hover:text-fg"
            >
              Stats
            </Link>
          </div>
        </div>
      </aside>

      {/* Right Main Chat Workspace */}
      <section className="flex min-h-[600px] flex-col overflow-hidden rounded-2xl border border-[#261542] bg-[#120722]/60 backdrop-blur-sm lg:col-span-9">
        {/* Chat Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#261542] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-panel-2">
              <InktusLogo size={22} />
            </div>
            <div>
              <h1 className="font-display text-base sm:text-lg font-extrabold leading-tight text-fg">
                Inktus Agent
              </h1>
              <p className="text-xs text-fg-subtle">
                AI trading copilot for Ink L2 perpetuals, spot markets, and live DEX liquidity
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
          >
            Clear chat
          </button>
        </div>

        {/* Message List */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
          {activeThread.messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
              >
                {!isUser && (
                  <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-panel-2">
                    <InktusLogo size={18} />
                  </div>
                )}

                <div
                  className={`max-w-[88%] sm:max-w-[78%] space-y-3 rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    isUser
                      ? "bg-gradient-to-r from-[#7B2CBF] to-[#5A189A] text-white shadow-[0_4px_20px_rgba(123,44,191,0.35)]"
                      : "border border-[#261542] bg-[#150A27]/80 text-white"
                  }`}
                >
                  <p>{msg.content}</p>

                  {msg.insights && (
                    <div className="overflow-hidden rounded-xl border border-line bg-panel">
                      <div className="flex items-center justify-between border-b border-line/70 px-3.5 py-2">
                        <span className="text-xs font-bold text-fg">{msg.insights.title}</span>
                        {msg.insights.action && (
                          <Link
                            href={msg.insights.action.href}
                            className="text-xs font-semibold text-ink-600 hover:underline dark:text-ink-300"
                          >
                            {msg.insights.action.label}
                          </Link>
                        )}
                      </div>
                      <div className="divide-y divide-line/60">
                        {msg.insights.rows.map((row) => (
                          <div
                            key={row.label}
                            className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-fg">{row.label}</span>
                              {row.note && (
                                <span className="ml-2 text-[11px] text-fg-subtle">{row.note}</span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2 font-mono">
                              <span className="font-bold text-fg">{row.metric}</span>
                              {row.change && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                    row.positive
                                      ? "bg-emerald-500/12 text-up"
                                      : "bg-rose-500/12 text-down"
                                  }`}
                                >
                                  {row.change}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div
                    className={`flex items-center justify-between gap-3 text-[11px] ${
                      isUser ? "text-white/75" : "text-fg-subtle"
                    }`}
                  >
                    <span className="font-mono">{msg.timestamp}</span>
                    {!isUser && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        className="font-semibold hover:text-fg cursor-pointer"
                      >
                        {copiedId === msg.id ? "Copied" : "Copy"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {isThinking && (
            <div className="flex items-center gap-3">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-panel-2">
                <InktusLogo size={18} />
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-2xl border border-line bg-panel-2/65 px-4 py-3 text-xs font-medium text-fg-muted">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-500" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-500 [animation-delay:120ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-500 [animation-delay:240ms]" />
                <span className="ml-1">Analyzing Ink markets…</span>
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Suggested Prompt Chips + Input Composer */}
        <div className="border-t border-[#261542] bg-[#0D061A]/50 p-3.5 sm:p-4 space-y-3">
          <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5">
            {SUGGESTED_PROMPTS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={isThinking}
                onClick={() => sendMessage(chip)}
                className="shrink-0 whitespace-nowrap rounded-full border border-[#2D194E] bg-[#150A27]/85 px-3 py-1.5 text-xs font-semibold text-[#9D8BB5] transition hover:border-[#8F3BFF]/60 hover:text-white hover:shadow-[0_0_12px_rgba(143,59,255,0.2)] disabled:opacity-50 cursor-pointer"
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
              placeholder="Ask Inktus Agent about Ink tokens, spot depth, perp funding, or trade ideas…"
              className="input min-h-[44px] max-h-32 resize-none py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={!input.trim() || isThinking}
              className="inline-flex h-[44px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-[#7B2CBF] to-[#5A189A] px-5 text-sm font-bold text-white shadow-[0_0_20px_rgba(123,44,191,0.4)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              Send
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
