"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  MCP_ENDPOINT_URL,
  MCP_PRINCIPLE,
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
} from "@/lib/mcpCatalog";

interface DocSectionItem {
  id: string;
  label: string;
}

const DOC_SECTIONS: readonly DocSectionItem[] = [
  { id: "overview", label: "Overview" },
  { id: "getting-started", label: "Getting Started" },
  { id: "swap", label: "Swap" },
  { id: "spot", label: "Spot" },
  { id: "perpetuals", label: "Perpetuals" },
  { id: "markets-xstocks", label: "Markets & xStocks" },
  { id: "ai-agent-security", label: "AI Agent & Security" },
  { id: "mcp-integration", label: "MCP Integration" },
  { id: "portfolio", label: "Portfolio" },
  { id: "support", label: "Support" },
] as const;

type McpConfigTab = "cursor" | "claude";

const MCP_CONFIG_SNIPPETS: Record<
  McpConfigTab,
  { label: string; fileHint: string; snippet: string }
> = {
  cursor: {
    label: "Cursor",
    fileHint: ".cursor/mcp.json",
    snippet: JSON.stringify(
      {
        mcpServers: {
          kortex: {
            url: MCP_ENDPOINT_URL,
          },
        },
      },
      null,
      2,
    ),
  },
  claude: {
    label: "Claude Desktop",
    fileHint: "claude_desktop_config.json",
    snippet: JSON.stringify(
      {
        mcpServers: {
          kortex: {
            command: "npx",
            args: ["-y", "mcp-remote", MCP_ENDPOINT_URL],
          },
        },
      },
      null,
      2,
    ),
  },
};

const MCP_TOOL_SUMMARIES: Record<(typeof MCP_TOOLS)[number]["name"], string> = {
  list_ink_tokens:
    "Returns core Ink Mainnet (57073) tokens and trending graduated Ink DEX pools with live price, 24h volume, liquidity, and sourceTag.",
  lookup_token:
    "Looks up any Ink Mainnet ERC-20 address for live DEX pool telemetry or on-chain ERC-20 metadata (hasDexPool: false if ungraduated).",
  get_perp_markets:
    "Returns live Hyperliquid L1 perpetual markets with mark price, 24h change, 8h funding rate, volume, open interest, and max leverage.",
  prepare_swap:
    "Fetches a live Ink Mainnet swap quote and returns an unsigned EVM tx payload (to, data, value, chainId: 57073) plus optional approval calldata.",
  prepare_perp_order:
    "Builds a tick/lot-formatted Hyperliquid L1 order action and structured unsigned EIP-712 typed-data preview.",
};

export default function DocsPage() {
  const [activeId, setActiveId] = useState<string>(DOC_SECTIONS[0].id);
  const [mcpTab, setMcpTab] = useState<McpConfigTab>("cursor");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // clipboard unavailable
    }
  }, []);

  useEffect(() => {
    const elements = DOC_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null,
    );
    if (elements.length === 0) return;

    const visibleRatios = new Map<string, number>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visibleRatios.set(entry.target.id, entry.intersectionRatio);
          } else {
            visibleRatios.delete(entry.target.id);
          }
        }

        if (visibleRatios.size > 0) {
          for (const section of DOC_SECTIONS) {
            if (visibleRatios.has(section.id)) {
              setActiveId(section.id);
              break;
            }
          }
        }
      },
      {
        rootMargin: "-16% 0px -62% 0px",
        threshold: [0, 0.25, 0.5, 1],
      },
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scrollToSection = (id: string) => {
    setActiveId(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      window.history.replaceState(null, "", `#${id}`);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 py-4 sm:py-8">
      {/* Page Header */}
      <header className="space-y-2.5 border-b border-line pb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-fg">
          Docs
        </h1>
        <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-fg-muted">
          How to use Kortex — swaps, spot execution, perpetuals, and self-custody on Ink L2.
        </p>

        {/* Mobile horizontal quick-jump strip */}
        <nav
          aria-label="On this page"
          className="no-scrollbar -mx-4 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-4 pt-3 lg:hidden"
        >
          {DOC_SECTIONS.map((s) => {
            const active = activeId === s.id;
            return (
              <a
                key={s.id}
                href={`#${s.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection(s.id);
                }}
                className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-[#6A14D1]/40 bg-[#6A14D1]/10 font-semibold text-[#6A14D1] dark:border-[#8B2CF5]/40 dark:bg-[#8B2CF5]/12 dark:text-[#8B2CF5]"
                    : "border-line bg-panel text-fg-muted hover:text-fg"
                }`}
              >
                {s.label}
              </a>
            );
          })}
        </nav>
      </header>

      {/* Main 2-column layout: Sticky Sidebar + Section Cards */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10">
        {/* Left Sticky Sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-3">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              On This Page
            </div>
            <nav aria-label="On this page" className="border-l border-line">
              <ul className="space-y-0.5">
                {DOC_SECTIONS.map((s) => {
                  const active = activeId === s.id;
                  return (
                    <li key={s.id}>
                      <a
                        href={`#${s.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          scrollToSection(s.id);
                        }}
                        className={`-ml-px block border-l-2 py-1.5 pl-3.5 text-sm transition-colors ${
                          active
                            ? "border-[#6A14D1] font-semibold text-fg dark:border-[#8B2CF5]"
                            : "border-transparent text-fg-muted hover:border-line hover:text-fg"
                        }`}
                      >
                        {s.label}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>
        </aside>

        {/* Right Column: Bordered Section Cards */}
        <div className="space-y-6">
          {/* 1. Overview */}
          <DocCard id="overview" eyebrow="01" title="Overview">
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              <strong className="font-semibold text-fg">Kortex</strong> is a non-custodial trading
              terminal built for <strong className="font-semibold text-fg">Ink L2</strong>. It
              unifies four core workspaces—<CodeTag>/swap</CodeTag>, <CodeTag>/spot</CodeTag>,{" "}
              <CodeTag>/perp</CodeTag>, and <CodeTag>/agent</CodeTag>—so you can swap on-chain
              tokens, execute spot market orders across Ink Mainnet liquidity, trade Hyperliquid L1
              perpetuals, and prepare structured trade setups without giving up custody of your
              keys.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-fg-subtle">
              Note: The legacy token launchpad workflow has been retired from the Kortex interface.
              Existing deployed pools remain tradable through the on-chain Swap router.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <QuickRouteCard
                href="/perp"
                title="Perpetuals (/perp)"
                desc="Live Hyperliquid L1 book, candles, leverage, and EIP-712 execution."
              />
              <QuickRouteCard
                href="/spot"
                title="Spot (/spot)"
                desc="Ink Mainnet Market Buy/Sell routed through Uniswap v4 and LI.FI."
              />
              <QuickRouteCard
                href="/swap"
                title="Swap (/swap)"
                desc="Direct quote, xStock, and Uniswap v4 pool swaps with slippage controls."
              />
              <QuickRouteCard
                href="/agent"
                title="AI Agent (/agent)"
                desc="Read-only market telemetry and structured trade prep—never signs."
              />
            </div>
          </DocCard>

          {/* 2. Getting Started */}
          <DocCard id="getting-started" eyebrow="02" title="Getting Started">
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              Kortex works directly from your browser wallet with no account registration, KYC, or
              custodial deposits managed by Kortex.
            </p>

            <ol className="mt-4 space-y-3 text-sm leading-relaxed text-fg-muted">
              <li className="flex gap-3 rounded-xl border border-line bg-panel-2/60 p-3.5">
                <span className="font-mono text-xs font-bold text-[#6A14D1] dark:text-[#8B2CF5]">
                  01
                </span>
                <div>
                  <div className="font-semibold text-fg">Connect your wallet</div>
                  <p className="mt-0.5 text-xs sm:text-sm text-fg-muted">
                    Click <strong className="text-fg">Connect wallet</strong> in the top header.
                    Kortex uses RainbowKit and wagmi with a single-popup connection flow—no extra
                    sign-in message is requested on connect.
                  </p>
                </div>
              </li>
              <li className="flex gap-3 rounded-xl border border-line bg-panel-2/60 p-3.5">
                <span className="font-mono text-xs font-bold text-[#6A14D1] dark:text-[#8B2CF5]">
                  02
                </span>
                <div>
                  <div className="font-semibold text-fg">Switch to Ink Mainnet (Chain ID 57073)</div>
                  <p className="mt-0.5 text-xs sm:text-sm text-fg-muted">
                    On-chain swaps, Spot market orders, and Portfolio fee claims settle on{" "}
                    <strong className="text-fg">Ink Mainnet (57073)</strong>. If your wallet is on
                    another network, use the inline switch prompt to change networks cleanly.
                  </p>
                </div>
              </li>
              <li className="flex gap-3 rounded-xl border border-line bg-panel-2/60 p-3.5">
                <span className="font-mono text-xs font-bold text-[#6A14D1] dark:text-[#8B2CF5]">
                  03
                </span>
                <div>
                  <div className="font-semibold text-fg">Keep a small ETH balance for gas</div>
                  <p className="mt-0.5 text-xs sm:text-sm text-fg-muted">
                    Maintain a small native <CodeTag>ETH</CodeTag> balance on Ink Mainnet to pay L2
                    gas for ERC-20 approvals and swaps. When using the <CodeTag>100%</CodeTag> /{" "}
                    <CodeTag>MAX</CodeTag> shortcut on native ETH, Kortex automatically reserves a
                    small gas buffer.
                  </p>
                </div>
              </li>
            </ol>
          </DocCard>

          {/* 3. Swap (/swap) */}
          <DocCard id="swap" eyebrow="03" title="Swap (/swap)" actionHref="/swap" actionLabel="Open Swap →">
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              The <CodeTag>/swap</CodeTag> interface routes real on-chain transactions on Ink
              Mainnet (<CodeTag>57073</CodeTag>) across two verified execution layers:
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-panel-2/60 p-4">
                <div className="font-mono text-xs font-semibold text-fg">
                  Kortex Swap Router (Uniswap v4)
                </div>
                <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-fg-muted">
                  Routes direct 1-hop and 2-hop swaps on Kortex Uniswap v4 pools with live on-chain{" "}
                  <CodeTag>V4Quoter</CodeTag> price quotes and slippage protection.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-panel-2/60 p-4">
                <div className="font-mono text-xs font-semibold text-fg">
                  LI.FI Aggregator (LiFiDiamond)
                </div>
                <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-fg-muted">
                  Routes Ink Mainnet quote and xStock pairs (<CodeTag>ETH</CodeTag>,{" "}
                  <CodeTag>USDC</CodeTag>, <CodeTag>USDT0</CodeTag>, <CodeTag>USDG</CodeTag>, and
                  wrapped xStocks) through <CodeTag>/api/swap-quote</CodeTag> with strict{" "}
                  <CodeTag>LiFiDiamond</CodeTag> router and approval verification.
                </p>
              </div>
            </div>

            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                <strong className="text-fg">ERC-20 Approvals:</strong> Selling an ERC-20 token or
                spending non-native quote assets prompts an exact-amount <CodeTag>approve</CodeTag>{" "}
                transaction before executing the swap.
              </li>
              <li>
                <strong className="text-fg">Slippage Controls:</strong> Choose preset slippage
                tolerances (<CodeTag>0.5%</CodeTag>, <CodeTag>1%</CodeTag>, <CodeTag>3%</CodeTag>)
                or enter a custom value before signing.
              </li>
            </ul>
          </DocCard>

          {/* 4. Spot (/spot) */}
          <DocCard id="spot" eyebrow="04" title="Spot (/spot)" actionHref="/spot" actionLabel="Open Spot →">
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              <CodeTag>/spot</CodeTag> provides a full-screen trading terminal for Ink Mainnet spot
              pairs and active Ink DEX pools, with live Market execution wired directly into the
              Kortex on-chain swap stack.
            </p>

            <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-fg-muted">
              <li>
                <strong className="text-fg">Live Wallet Balances:</strong> Reads your connected
                wallet&apos;s real Ink Mainnet (<CodeTag>57073</CodeTag>) native ETH and ERC-20
                balances plus on-chain token decimals via wagmi.
              </li>
              <li>
                <strong className="text-fg">Market Buy &amp; Market Sell:</strong> Executes real
                on-chain swaps via the <CodeTag>Kortex v4 Router</CodeTag> or verified{" "}
                <CodeTag>LiFiDiamond</CodeTag> routes with ERC-20 <CodeTag>approve</CodeTag>,
                slippage presets, and Ink Explorer confirmation toasts.
              </li>
              <li>
                <strong className="text-fg">Limit Orders (Coming Soon):</strong> On-chain limit
                orders and open-order settlement are currently marked{" "}
                <CodeTag>Coming Soon</CodeTag> until a dedicated limit-order / CLOB settlement layer
                is integrated.
              </li>
            </ul>
          </DocCard>

          {/* 5. Perpetuals (/perp) */}
          <DocCard
            id="perpetuals"
            eyebrow="05"
            title="Perpetuals (/perp)"
            actionHref="/perp"
            actionLabel="Open Perps →"
          >
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              <CodeTag>/perp</CodeTag> connects directly to{" "}
              <strong className="text-fg">Hyperliquid L1</strong> via{" "}
              <CodeTag>@nktkas/hyperliquid</CodeTag> for live market data and non-custodial
              perpetual execution—no separate smart contract deployment is required.
            </p>

            <div className="mt-4 space-y-3 text-sm text-fg-muted">
              <div className="rounded-xl border border-line bg-panel-2/60 p-4">
                <div className="font-semibold text-fg">Live Market Data &amp; Account State</div>
                <p className="mt-1 text-xs sm:text-sm leading-relaxed text-fg-muted">
                  Streams real-time L2 orderbook depth, recent trades, and OHLCV candlesticks over
                  Hyperliquid WebSockets (with REST fallback) across <CodeTag>*-USDC</CodeTag>{" "}
                  perpetual labels including <CodeTag>ETH-USDC</CodeTag>,{" "}
                  <CodeTag>BTC-USDC</CodeTag>, <CodeTag>HYPE-USDC</CodeTag>, and{" "}
                  <CodeTag>SOL-USDC</CodeTag>. Connected wallets automatically load live margin,
                  open positions, open orders, and fill history.
                </p>
              </div>

              <div className="rounded-xl border border-line bg-panel-2/60 p-4">
                <div className="font-semibold text-fg">EIP-712 Session Signing &amp; Orders</div>
                <p className="mt-1 text-xs sm:text-sm leading-relaxed text-fg-muted">
                  On first trade or leverage update, your wallet signs a single EIP-712{" "}
                  <CodeTag>approveAgent</CodeTag> message on your active chain to authorize a
                  tab-scoped, trade-only session signer (which cannot withdraw or transfer funds).
                  Supports Market (<CodeTag>FrontendMarket</CodeTag>) and Limit (
                  <CodeTag>Gtc</CodeTag>) Long/Short orders, Cross/Isolated leverage updates,
                  grouped TP/SL trigger orders (<CodeTag>normalTpsl</CodeTag>), order cancellation,
                  and reduce-only position closes.
                </p>
              </div>

              <p className="text-xs sm:text-sm text-fg-subtle">
                <strong className="text-fg-muted">Optional Builder Fee:</strong> An optional
                Hyperliquid builder fee address can be configured via{" "}
                <CodeTag>NEXT_PUBLIC_HL_BUILDER_ADDRESS</CodeTag>. When unset, builder fees are
                disabled by default and omitted from order payloads.
              </p>
            </div>
          </DocCard>

          {/* 6. Markets & xStocks */}
          <DocCard id="markets-xstocks" eyebrow="06" title="Markets & xStocks">
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              Kortex pairs major crypto liquidity with 24/7 tokenized equity exposure (xStocks) in
              one unified market scanner and terminal:
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-panel-2/60 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                  Crypto &amp; Ink DEX Pools
                </div>
                <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-fg-muted">
                  Major crypto perpetuals and spot pairs (<CodeTag>ETH</CodeTag>,{" "}
                  <CodeTag>BTC</CodeTag>/<CodeTag>kBTC</CodeTag>, <CodeTag>SOL</CodeTag>,{" "}
                  <CodeTag>HYPE</CodeTag>/<CodeTag>kHYPE</CodeTag>, <CodeTag>ZEC</CodeTag>,{" "}
                  <CodeTag>SUI</CodeTag>, <CodeTag>BNB</CodeTag>, <CodeTag>AVAX</CodeTag>,{" "}
                  <CodeTag>DOGE</CodeTag>, <CodeTag>ARB</CodeTag>, <CodeTag>OP</CodeTag>) alongside
                  active Ink Mainnet DEX pools indexed via <CodeTag>/api/dex-tokens</CodeTag>{" "}
                  (GeckoTerminal with DexScreener fallback).
                </p>
              </div>
              <div className="rounded-xl border border-line bg-panel-2/60 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                  Tokenized xStocks
                </div>
                <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-fg-muted">
                  Synthetic equity perpetuals (<CodeTag>SPY-USDC</CodeTag>,{" "}
                  <CodeTag>NVDA-USDC</CodeTag>, <CodeTag>TSLA-USDC</CodeTag>) and wrapped on-chain
                  xStock spot pairs (<CodeTag>wSPYx</CodeTag>, <CodeTag>wNVDAx</CodeTag>,{" "}
                  <CodeTag>wTSLAx</CodeTag>, <CodeTag>wAAPLx</CodeTag>, <CodeTag>wPLTRx</CodeTag>,{" "}
                  <CodeTag>wSPCXx</CodeTag>) hydrated from <CodeTag>/api/prices</CodeTag>{" "}
                  (Hyperliquid Info API, HIP-3 equities, and Pyth Hermes).
                </p>
              </div>
            </div>
          </DocCard>

          {/* 7. AI Agent & Security */}
          <DocCard
            id="ai-agent-security"
            eyebrow="07"
            title="AI Agent & Security"
            actionHref="/agent"
            actionLabel="Open Agent →"
          >
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#6A14D1]/30 bg-[#6A14D1]/8 px-3 py-1 font-mono text-[11px] font-semibold text-[#6A14D1] dark:border-[#8B2CF5]/30 dark:bg-[#8B2CF5]/10 dark:text-[#8B2CF5]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#6A14D1] dark:bg-[#8B2CF5]" />
              {MCP_PRINCIPLE}
            </div>

            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              <strong className="font-semibold text-fg">
                Your agent prepares. You sign to execute.
              </strong>{" "}
              <CodeTag>/agent</CodeTag> tracks live Ink Mainnet liquidity and Hyperliquid L1 perp
              markets, drafts your swap or order ticket, and waits for your wallet signature.
              Nothing moves on-chain until you approve.
            </p>

            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                <strong className="text-fg">Strict Non-Custodial Boundary:</strong> Kortex never
                accesses private keys, never stores seed phrases, and never performs server-side
                transaction signing.
              </li>
              <li>
                <strong className="text-fg">Verified On-Chain Targets:</strong> External aggregator
                quotes validate router and spender targets against the official Ink Mainnet{" "}
                <CodeTag>LiFiDiamond</CodeTag> contract before prompting your wallet.
              </li>
              <li>
                <strong className="text-fg">Developer MCP Endpoint:</strong> External AI clients
                and automated research workflows can connect directly to the stateless{" "}
                <a
                  href="#mcp-integration"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection("mcp-integration");
                  }}
                  className="font-medium text-fg underline underline-offset-2 hover:text-[#6A14D1] dark:hover:text-[#8B2CF5]"
                >
                  MCP Integration
                </a>{" "}
                server documented below.
              </li>
            </ul>
          </DocCard>

          {/* 8. MCP Integration (Developers) */}
          <DocCard id="mcp-integration" eyebrow="08" title="MCP Integration">
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              For developers and AI client integrations, Kortex exposes a public, stateless HTTP
              JSON-RPC 2.0 Model Context Protocol (MCP <CodeTag>{MCP_PROTOCOL_VERSION}</CodeTag>)
              endpoint. Every tool follows the same non-custodial boundary:{" "}
              <strong className="font-semibold text-fg">{MCP_PRINCIPLE}</strong>
            </p>

            {/* Public Endpoint Box */}
            <div className="mt-4 space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                Public Endpoint (GET metadata · POST JSON-RPC 2.0)
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/70 p-2 pl-3.5">
                <code className="truncate font-mono text-xs sm:text-sm font-medium text-fg">
                  {MCP_ENDPOINT_URL}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText("mcp-url", MCP_ENDPOINT_URL)}
                  className="inline-flex h-8 shrink-0 items-center rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2] cursor-pointer"
                >
                  {copiedKey === "mcp-url" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            {/* Minimal Client JSON Config (Cursor / Claude Desktop) */}
            <div className="mt-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-line bg-panel-2 p-1">
                  {(["cursor", "claude"] as const).map((tabKey) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setMcpTab(tabKey)}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                        mcpTab === tabKey
                          ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                          : "text-fg-muted hover:text-fg"
                      }`}
                    >
                      {MCP_CONFIG_SNIPPETS[tabKey].label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(`mcp-cfg-${mcpTab}`, MCP_CONFIG_SNIPPETS[mcpTab].snippet)
                  }
                  className="inline-flex h-8 items-center rounded-lg border border-line bg-panel-2 px-3 text-xs font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                >
                  {copiedKey === `mcp-cfg-${mcpTab}` ? "Copied" : "Copy config"}
                </button>
              </div>

              <div className="overflow-hidden rounded-xl border border-line bg-panel-2/60">
                <div className="border-b border-line px-3.5 py-1.5 font-mono text-[11px] text-fg-subtle">
                  {MCP_CONFIG_SNIPPETS[mcpTab].fileHint}
                </div>
                <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-fg">
                  <code>{MCP_CONFIG_SNIPPETS[mcpTab].snippet}</code>
                </pre>
              </div>
            </div>

            {/* 5 Read-Only / Unsigned Tools */}
            <div className="mt-5 space-y-2">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                Available Tools ({MCP_TOOLS.length})
              </div>
              <div className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line bg-panel-2/50">
                {MCP_TOOLS.map((tool) => (
                  <div key={tool.name} className="space-y-1 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="font-mono text-xs sm:text-[13px] font-semibold text-fg">
                        {tool.name}
                      </code>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          tool.category === "prepare"
                            ? "border-[#6A14D1]/30 bg-[#6A14D1]/8 text-[#6A14D1] dark:border-[#8B2CF5]/30 dark:bg-[#8B2CF5]/10 dark:text-[#8B2CF5]"
                            : "border-line bg-panel text-fg-muted"
                        }`}
                      >
                        {tool.badge}
                      </span>
                    </div>
                    <p className="text-xs sm:text-[13px] leading-relaxed text-fg-muted">
                      {MCP_TOOL_SUMMARIES[tool.name]}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </DocCard>

          {/* 9. Portfolio */}
          <DocCard
            id="portfolio"
            eyebrow="09"
            title="Portfolio"
            actionHref="/portfolio"
            actionLabel="Open Portfolio →"
          >
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              <CodeTag>/portfolio</CodeTag> is strictly wallet-scoped to your connected address on
              Ink Mainnet (<CodeTag>57073</CodeTag>):
            </p>

            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                <strong className="text-fg">Live Balances &amp; Holdings:</strong> Tracks native{" "}
                <CodeTag>ETH</CodeTag>, quote balances, Uniswap v4 token holdings, and Ink Mainnet
                ERC-20 balances.
              </li>
              <li>
                <strong className="text-fg">Claimable Hook Fees:</strong> Displays any accrued{" "}
                <CodeTag>Kortex Tax Hook</CodeTag> fees attributable to your wallet with one-click
                on-chain claiming.
              </li>
              <li>
                <strong className="text-fg">Private Activity View:</strong> When no wallet is
                connected, the Activity tab shows a clean Connect Wallet prompt rather than a global
                feed. Once connected, it displays only your connected wallet&apos;s own on-chain
                activity and transactions.
              </li>
            </ul>
          </DocCard>

          {/* 10. Support (X DM ONLY) */}
          <DocCard id="support" eyebrow="10" title="Support">
            <p className="text-sm sm:text-[15px] leading-relaxed text-fg-muted">
              Have a question about swaps, perpetuals, wallet setup, or reporting an issue? Reach the
              Kortex team directly via X direct messages.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-panel-2/60 p-4">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-panel text-fg">
                  <XIcon />
                </div>
                <div>
                  <div className="text-sm font-bold text-fg">Direct Message on X</div>
                  <div className="font-mono text-xs text-fg-subtle">@kortexink</div>
                </div>
              </div>

              <a
                href="https://x.com/kortexink"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-slate-900 px-5 text-xs sm:text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-[#F4F6FA] dark:text-[#06060A] dark:hover:bg-white"
              >
                <span>Message @kortexink on X</span>
                <span aria-hidden="true">↗</span>
              </a>
            </div>
          </DocCard>
        </div>
      </div>
    </div>
  );
}

function DocCard({
  id,
  eyebrow,
  title,
  actionHref,
  actionLabel,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  actionHref?: string;
  actionLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-24 rounded-2xl border border-line bg-panel p-6 sm:p-7"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-xs font-semibold text-fg-subtle">{eyebrow}</span>
          <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-fg">
            {title}
          </h2>
        </div>
        {actionHref && actionLabel && (
          <Link
            href={actionHref}
            className="rounded-full border border-line bg-panel-2 px-3 py-1 text-xs font-semibold text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.18] dark:hover:text-white"
          >
            {actionLabel}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function QuickRouteCard({
  href,
  title,
  desc,
}: {
  href: string;
  title: string;
  desc: string;
}) {
  return (
    <Link
      href={href}
      className="group rounded-xl border border-line bg-panel-2/60 p-3.5 transition-colors hover:border-slate-300 hover:bg-panel-2 dark:hover:border-white/[0.16]"
    >
      <div className="flex items-center justify-between gap-2 text-sm font-semibold text-fg">
        <span>{title}</span>
        <span
          aria-hidden="true"
          className="text-xs text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-fg"
        >
          →
        </span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-fg-muted">{desc}</p>
    </Link>
  );
}

function CodeTag({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[12px] font-medium text-fg">
      {children}
    </code>
  );
}

function XIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}
