"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { toast } from "sonner";
import {
  useAccount,
  useChainId,
  usePublicClient,
  useSendTransaction,
  useSwitchChain,
} from "wagmi";
import {
  encodeFunctionData,
  getAddress,
  isAddress,
  parseAbi,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { InktusLogo } from "@/components/InktusLogo";
import { McpConfigModal } from "@/components/McpConfigModal";
import { PairLogo } from "@/components/PairLogo";
import { SpotSourceBadge, SpotVenueBadge } from "@/components/SpotMarketExplorerModal";
import type { AgentCardType, AgentChatResponse } from "@/app/api/agent-chat/route";
import { explorerTx, inkMainnet } from "@/lib/chains";
import {
  SENTRY_TOKEN_ADDRESS,
  type DexTokenSourceTag,
  type DexTokenVenueTag,
} from "@/lib/dexTokens";
import { fetchExternalSwapQuote, LIFI_DIAMOND_INK } from "@/lib/externalSwap";
import { formatSmall, shortAddress } from "@/lib/format";
import { MCP_PRINCIPLE } from "@/lib/mcpCatalog";
import { fmtCompactUsd, fmtPrice } from "@/lib/showcaseMarkets";

const INK_MAINNET_ID = inkMainnet.id; // 57073

const ERC20_APPROVAL_ABI = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  toolName?: string;
  cardType?: AgentCardType;
  data?: Record<string, unknown>;
  isError?: boolean;
}

const QUICK_PROMPTS: readonly { label: string; prompt: string }[] = [
  { label: "Top Ink DEX tokens", prompt: "Show top graduated Ink DEX tokens" },
  { label: "ETH-USDC perp", prompt: "Check ETH-USDC perp market" },
  { label: "Prepare 0.1 ETH swap", prompt: "Prepare 0.1 ETH to USDC swap" },
  { label: "Check 0x... token", prompt: `Check ${SENTRY_TOKEN_ADDRESS}` },
  { label: "Long 0.1 ETH @ 2500", prompt: "Prepare 0.1 ETH-USDC long limit at 2500" },
] as const;

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function pricePrecision(p: number): number {
  if (p >= 10_000) return 1;
  if (p >= 100) return 2;
  if (p >= 1) return 4;
  if (p >= 0.01) return 5;
  return 6;
}

function formatCardPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price) || price <= 0) return "—";
  if (price < 0.001) return `$${formatSmall(price, 4)}`;
  return `$${fmtPrice(price, pricePrecision(price))}`;
}

function isSafeLogoSrc(src: string): boolean {
  return src.startsWith("/") || /^https:\/\//i.test(src);
}

/**
 * Renders the live remote/local token image (`<img src={logoUrl} />`) inside a circular badge
 * with a clean `onError` fallback to built-in SVG brand logos or crisp initials.
 */
function AgentTokenAvatar({
  logoUrl,
  symbol,
  padded,
  size = 28,
}: {
  logoUrl?: string | null;
  symbol: string;
  padded?: boolean;
  size?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const cleanUrl = (logoUrl ?? "").trim();
  if (cleanUrl && isSafeLogoSrc(cleanUrl) && !imgFailed) {
    return (
      <span
        style={{ width: size, height: size }}
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-panel ${
          padded ? "p-1" : ""
        }`}
      >
        <img
          src={cleanUrl}
          alt={symbol}
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={padded ? "h-full w-full object-contain" : "h-full w-full object-cover"}
        />
      </span>
    );
  }

  return <PairLogo symbol={symbol} size={size} />;
}

export default function AgentPage() {
  const { address } = useAccount();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [mcpModalOpen, setMcpModalOpen] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  // Auto-resize composer textarea cleanly (1–4 rows)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || sending) return;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed,
        timestamp: nowTimeLabel(),
      };

      setMessages((prev) => [...prev, userMsg]);
      setInput("");
      setSending(true);

      try {
        const res = await fetch("/api/agent-chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: trimmed,
            ...(address ? { userAddress: address } : {}),
          }),
        });

        const payload = (await res.json().catch(() => null)) as AgentChatResponse | null;
        if (!res.ok || !payload) {
          throw new Error("Request failed");
        }

        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: payload.reply,
          timestamp: nowTimeLabel(),
          toolName: payload.toolName,
          cardType: payload.cardType,
          data: payload.data,
          isError: payload.isError,
        };
        setMessages((prev) => [...prev, assistantMsg]);
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "assistant",
            content: "Unable to complete that request right now. Please try again in a moment.",
            timestamp: nowTimeLabel(),
            isError: true,
          },
        ]);
      } finally {
        setSending(false);
        window.setTimeout(() => textareaRef.current?.focus(), 20);
      }
    },
    [address, sending],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3.5 py-2 sm:py-4">
      {/* Compact Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-fg">
            Inktus Agent
          </h1>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6D5CE7]/30 bg-[#6D5CE7]/8 px-2.5 py-1 text-[11px] font-semibold text-[#6D5CE7] dark:border-[#9B8CFF]/30 dark:bg-[#9B8CFF]/10 dark:text-[#9B8CFF]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#6D5CE7] dark:bg-[#9B8CFF]" />
            {MCP_PRINCIPLE}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex h-8 items-center rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
            >
              New chat
            </button>
          )}
          <button
            type="button"
            onClick={() => setMcpModalOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:hover:border-white/[0.2] cursor-pointer"
          >
            <McpIcon />
            <span>MCP Config</span>
          </button>
        </div>
      </header>

      {/* Main Focused Chat Workspace */}
      <section className="flex h-[calc(100vh-178px)] min-h-[540px] max-h-[820px] flex-col overflow-hidden rounded-2xl border border-line bg-panel">
        {/* Scrollable Message Thread */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center text-center">
              <div className="mb-4 grid h-11 w-11 place-items-center rounded-2xl border border-line bg-panel-2">
                <InktusLogo size={24} />
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-fg">
                Query Ink markets or prepare an unsigned trade
              </h2>
              <p className="mt-1.5 max-w-md text-xs sm:text-sm leading-relaxed text-fg-muted">
                Read live Ink Mainnet DEX liquidity, inspect any contract address, check
                Hyperliquid L1 perps, or build unsigned swap and order payloads.
              </p>

              {/* Minimal Quick-Prompt Chips */}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                {QUICK_PROMPTS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => void sendMessage(chip.prompt)}
                    className="rounded-full border border-line bg-panel-2/75 px-3.5 py-1.5 text-xs font-medium text-fg-muted transition hover:border-slate-300 hover:bg-panel-2 hover:text-fg dark:hover:border-white/[0.2] cursor-pointer"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}
                >
                  {msg.role === "user" ? (
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#0F172A] px-4 py-2.5 text-sm leading-relaxed text-white dark:bg-white/[0.11] dark:text-fg">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full max-w-2xl space-y-2.5">
                      <div className="flex items-center gap-2 text-[11px] text-fg-subtle">
                        <span className="font-semibold text-fg">Inktus Agent</span>
                        {msg.toolName && (
                          <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                            {msg.toolName}
                          </span>
                        )}
                        <span className="font-mono">{msg.timestamp}</span>
                      </div>

                      <p
                        className={`text-sm leading-relaxed ${
                          msg.isError ? "text-amber-700 dark:text-amber-300" : "text-fg-muted"
                        }`}
                      >
                        {msg.content}
                      </p>

                      {msg.cardType === "ink_tokens" && msg.data && (
                        <InkTokensCard data={msg.data} />
                      )}
                      {msg.cardType === "token_lookup" && msg.data && (
                        <TokenLookupCard data={msg.data} />
                      )}
                      {msg.cardType === "perp_markets" && msg.data && (
                        <PerpMarketsCard data={msg.data} />
                      )}
                      {msg.cardType === "swap_preview" && msg.data && (
                        <SwapPreviewCard data={msg.data} />
                      )}
                      {msg.cardType === "perp_order_preview" && msg.data && (
                        <PerpOrderPreviewCard data={msg.data} />
                      )}
                      {msg.cardType === "ungraduated" && msg.data && (
                        <UngraduatedNoticeCard data={msg.data} />
                      )}
                      {msg.cardType === "help" && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {QUICK_PROMPTS.map((chip) => (
                            <button
                              key={chip.label}
                              type="button"
                              onClick={() => void sendMessage(chip.prompt)}
                              className="rounded-full border border-line bg-panel-2 px-3 py-1 text-xs font-medium text-fg-muted transition hover:text-fg cursor-pointer"
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-fg-subtle">
                  <span className="inline-flex gap-1">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-fg-subtle" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-fg-subtle [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-fg-subtle [animation-delay:300ms]" />
                  </span>
                  <span className="font-mono">Querying Ink &amp; Hyperliquid…</span>
                </div>
              )}

              <div ref={threadEndRef} />
            </div>
          )}
        </div>

        {/* Bottom Composer Bar */}
        <div className="border-t border-line bg-panel-2/45 px-3.5 py-3 sm:px-5">
          <div className="mx-auto max-w-3xl space-y-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="flex items-end gap-2 rounded-xl border border-line bg-panel px-3 py-2 focus-within:border-slate-400 dark:focus-within:border-white/[0.22]"
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about Ink DEX tokens, ETH-USDC perp, prepare a swap, or paste 0x..."
                className="max-h-[120px] flex-1 resize-none bg-transparent py-1 text-sm text-fg placeholder:text-fg-subtle focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] px-3 text-xs font-semibold text-white transition hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-[#161619] dark:hover:bg-white/90 cursor-pointer"
              >
                Send
              </button>
            </form>

            {/* Concise Status Line */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-fg-subtle">
              <div className="inline-flex items-center gap-2 font-mono">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                  Ink Mainnet · 57073
                </span>
                <span className="opacity-40">·</span>
                <span>Hyperliquid L1</span>
              </div>
              <span className="hidden sm:inline">
                Enter to send · Shift+Enter for newline
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Secondary MCP Configuration Modal */}
      <McpConfigModal open={mcpModalOpen} onClose={() => setMcpModalOpen(false)} />
    </div>
  );
}

/* ============================================================================
 * Structured Assistant Result Cards
 * ========================================================================== */

function InkTokensCard({ data }: { data: Record<string, unknown> }) {
  const dexTokens = Array.isArray(data.graduatedDexTokens)
    ? (data.graduatedDexTokens as Array<Record<string, unknown>>)
    : [];
  const coreTokens = Array.isArray(data.coreTokens)
    ? (data.coreTokens as Array<Record<string, unknown>>)
    : [];

  const rows = dexTokens.length > 0 ? dexTokens.slice(0, 8) : coreTokens.slice(0, 8);
  const showingDex = dexTokens.length > 0;

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-panel-2/60 px-4 py-3 text-xs text-fg-muted">
        No matching graduated Ink Mainnet pools found right now.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel-2/50">
      <div className="divide-y divide-line/60">
        {rows.map((row, idx) => {
          const symbol = asString(row.symbol);
          const address = asString(row.address);
          const pair = asString(row.pair) || symbol;
          const logoUrl = asString(row.logoUrl) || null;
          const logoPadded = Boolean(row.logoPadded);
          const priceUsd = asNumber(row.priceUsd);
          const change24h = asNumber(row.change24h);
          const liq = asNumber(row.liquidityUsd);
          const mcap = asNumber(row.marketCapUsd) ?? asNumber(row.fdvUsd);
          const sourceTag = asString(row.sourceTag) as DexTokenSourceTag | "";
          const venueTag = asString(row.venueTag) as DexTokenVenueTag | "";
          const isValidBadge =
            sourceTag === "Sentry" ||
            sourceTag === "Hookit" ||
            sourceTag === "Krakt" ||
            sourceTag === "Ink DEX";
          const validVenue: DexTokenVenueTag | undefined =
            venueTag === "Uniswap" || venueTag === "InkyPump" ? venueTag : undefined;

          const discoverHref =
            address && isAddress(address)
              ? `/spot?token=${encodeURIComponent(address)}`
              : `/spot?token=${encodeURIComponent(symbol)}`;

          return (
            <div
              key={`${address}-${idx}`}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <AgentTokenAvatar
                  logoUrl={logoUrl}
                  symbol={symbol}
                  padded={logoPadded}
                  size={26}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-bold text-fg">{pair}</span>
                    {isValidBadge && <SpotSourceBadge tag={sourceTag} />}
                    {validVenue && <SpotVenueBadge venue={validVenue} />}
                  </div>
                  <div className="truncate text-[11px] text-fg-subtle">
                    {showingDex
                      ? `${mcap ? `MC ${fmtCompactUsd(mcap)}` : asString(row.dexName) || "Ink DEX"}${
                          liq ? ` · Liq ${fmtCompactUsd(liq)}` : ""
                        }`
                      : asString(row.name)}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                <div className="text-right font-mono tabular-nums">
                  <div className="font-semibold text-fg">{formatCardPrice(priceUsd)}</div>
                  {change24h !== null && (
                    <div className={change24h >= 0 ? "text-[11px] text-up" : "text-[11px] text-down"}>
                      {change24h >= 0 ? "+" : ""}
                      {change24h.toFixed(2)}%
                    </div>
                  )}
                </div>
                <Link
                  href={discoverHref}
                  className="rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2]"
                >
                  Trade
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TokenLookupCard({ data }: { data: Record<string, unknown> }) {
  const symbol = asString(data.symbol) || "TOKEN";
  const name = asString(data.name) || symbol;
  const address = asString(data.address);
  const logoUrl = asString(data.logoUrl) || null;
  const logoPadded = Boolean(data.logoPadded);
  const hasDexPool = Boolean(data.hasDexPool);
  const priceUsd = asNumber(data.priceUsd);
  const change24h = asNumber(data.change24h);
  const marketCapUsd = asNumber(data.marketCapUsd) ?? asNumber(data.fdvUsd);
  const liquidityUsd = asNumber(data.liquidityUsd);
  const volume24hUsd = asNumber(data.volume24hUsd);
  const explorerUrl = asString(data.explorerUrl);
  const sourceTag = asString(data.sourceTag) as DexTokenSourceTag | "";
  const venueTag = asString(data.venueTag) as DexTokenVenueTag | "";
  const isValidBadge =
    sourceTag === "Sentry" ||
    sourceTag === "Hookit" ||
    sourceTag === "Krakt" ||
    sourceTag === "Ink DEX";
  const validVenue: DexTokenVenueTag | undefined =
    venueTag === "Uniswap" || venueTag === "InkyPump" ? venueTag : undefined;

  const discoverHref = address
    ? `/spot?token=${encodeURIComponent(address)}`
    : `/spot?token=${encodeURIComponent(symbol)}`;
  const swapHref = address
    ? `/swap?outputCurrency=${encodeURIComponent(address)}`
    : "/swap";

  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel-2/55 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <AgentTokenAvatar
            logoUrl={logoUrl}
            symbol={symbol}
            padded={logoPadded}
            size={34}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-bold text-fg">{symbol}</span>
              {isValidBadge && <SpotSourceBadge tag={sourceTag} />}
              {validVenue && <SpotVenueBadge venue={validVenue} />}
              {hasDexPool ? (
                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Graduated
                </span>
              ) : (
                <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  Ungraduated
                </span>
              )}
            </div>
            <div className="truncate text-[11px] text-fg-subtle">
              {name} · <span className="font-mono">{shortAddress(address, 6)}</span>
            </div>
          </div>
        </div>

        {priceUsd !== null && (
          <div className="text-right font-mono tabular-nums">
            <div className="text-sm font-bold text-fg">{formatCardPrice(priceUsd)}</div>
            {change24h !== null && (
              <div className={change24h >= 0 ? "text-up" : "text-down"}>
                {change24h >= 0 ? "+" : ""}
                {change24h.toFixed(2)}%
              </div>
            )}
          </div>
        )}
      </div>

      {hasDexPool ? (
        <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-line/70 bg-panel p-3 font-mono tabular-nums sm:grid-cols-4">
          <div>
            <div className="text-[10px] text-fg-subtle">MCAP</div>
            <div className="font-semibold text-fg">
              {marketCapUsd !== null ? fmtCompactUsd(marketCapUsd) : "—"}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-fg-subtle">LIQUIDITY</div>
            <div className="font-semibold text-fg">{fmtCompactUsd(liquidityUsd)}</div>
          </div>
          <div>
            <div className="text-[10px] text-fg-subtle">24H VOL</div>
            <div className="font-semibold text-fg">{fmtCompactUsd(volume24hUsd)}</div>
          </div>
          <div>
            <div className="text-[10px] text-fg-subtle">VENUE</div>
            <div className="truncate font-semibold text-fg">
              {asString(data.dexName) || "Ink DEX"}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 font-medium text-amber-800 dark:text-amber-200">
          No DEX pool yet (bonding curve / ungraduated)
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        {explorerUrl ? (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-[11px] text-fg-muted transition hover:text-fg"
          >
            Explorer ↗
          </a>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={discoverHref}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 font-semibold text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2]"
          >
            Open in Discover
          </Link>
          {hasDexPool && (
            <Link
              href={swapHref}
              className="rounded-lg bg-[#0F172A] px-3 py-1.5 font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90"
            >
              Swap Token →
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function PerpMarketsCard({ data }: { data: Record<string, unknown> }) {
  const markets = Array.isArray(data.markets)
    ? (data.markets as Array<Record<string, unknown>>)
    : [];

  if (markets.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-panel-2/60 px-4 py-3 text-xs text-fg-muted">
        No matching perpetual markets found.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel-2/50">
      <div className="divide-y divide-line/60">
        {markets.slice(0, 8).map((m) => {
          const id = asString(m.id);
          const pair = asString(m.pair);
          const symbol = asString(m.symbol);
          const markPrice = asNumber(m.markPrice);
          const change = asNumber(m.change24hPct);
          const funding = asNumber(m.fundingRate8hPct);
          const maxLev = asNumber(m.maxLeverage);

          return (
            <div
              key={id || pair}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <PairLogo symbol={symbol} size={24} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-fg">{pair}</span>
                    {maxLev && (
                      <span className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                        {maxLev}x
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-fg-subtle">
                    8h funding:{" "}
                    {funding !== null ? `${funding >= 0 ? "+" : ""}${funding.toFixed(4)}%` : "—"}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                <div className="text-right font-mono tabular-nums">
                  <div className="font-semibold text-fg">{formatCardPrice(markPrice)}</div>
                  {change !== null && (
                    <div className={change >= 0 ? "text-[11px] text-up" : "text-[11px] text-down"}>
                      {change >= 0 ? "+" : ""}
                      {change.toFixed(2)}%
                    </div>
                  )}
                </div>
                <Link
                  href={`/perp?market=${encodeURIComponent(pair)}`}
                  className="rounded-lg bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90"
                >
                  Trade
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SwapPreviewCard({ data }: { data: Record<string, unknown> }) {
  const [showRaw, setShowRaw] = useState(false);
  const [copied, setCopied] = useState(false);
  const [txStage, setTxStage] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<Hash | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  const { address, isConnected } = useAccount();
  const activeChainId = useChainId();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync, isPending: isSwitching } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();
  const inkClient = usePublicClient({ chainId: INK_MAINNET_ID });

  const quote = (data.quote ?? {}) as Record<string, unknown>;
  const tokenIn = (quote.tokenIn ?? {}) as Record<string, unknown>;
  const tokenOut = (quote.tokenOut ?? {}) as Record<string, unknown>;
  const unsignedTx = (data.unsignedTransaction ?? {}) as Record<string, unknown>;
  const approval = (data.approval ?? {}) as Record<string, unknown>;
  const preparedFor = asString(data.preparedFor);

  const tokenInAddr = asString(tokenIn.address);
  const tokenOutAddr = asString(tokenOut.address);
  const tokenInSym = asString(tokenIn.symbol);
  const tokenOutSym = asString(tokenOut.symbol);
  const amountInRawStr = asString(quote.amountInRaw);
  const slippageBps = asNumber(quote.slippageBps) ?? 100;
  const isPreview = Boolean(quote.isPreview);

  const wrongChain = isConnected && activeChainId !== INK_MAINNET_ID;

  const swapFallbackHref =
    isAddress(tokenInAddr) && isAddress(tokenOutAddr)
      ? `/swap?from=${encodeURIComponent(tokenInAddr)}&to=${encodeURIComponent(tokenOutAddr)}`
      : "/swap";

  const copyPayload = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(unsignedTx, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleReviewInWallet = async () => {
    setTxError(null);

    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }

    if (activeChainId !== INK_MAINNET_ID) {
      try {
        setTxStage("Switching to Ink Mainnet…");
        await switchChainAsync({ chainId: INK_MAINNET_ID });
      } catch {
        setTxError("Please switch your wallet to Ink Mainnet (57073) to review this transaction.");
      } finally {
        setTxStage(null);
      }
      return;
    }

    if (!isAddress(tokenInAddr) || !isAddress(tokenOutAddr) || !amountInRawStr) {
      setTxError("Missing token or amount metadata in swap payload.");
      return;
    }

    let amountInBig: bigint;
    try {
      amountInBig = BigInt(amountInRawStr);
      if (amountInBig <= 0n) throw new Error("non-positive");
    } catch {
      setTxError("Invalid swap input amount.");
      return;
    }

    const fromTokenChecksum = getAddress(tokenInAddr);
    const toTokenChecksum = getAddress(tokenOutAddr);
    const isNativeIn = fromTokenChecksum.toLowerCase() === zeroAddress;

    try {
      // 1. Check ERC-20 allowance and request approval first if paying with a non-native token
      if (!isNativeIn) {
        let currentAllowance = 0n;
        if (inkClient) {
          try {
            currentAllowance = await inkClient.readContract({
              address: fromTokenChecksum,
              abi: ERC20_APPROVAL_ABI,
              functionName: "allowance",
              args: [address, LIFI_DIAMOND_INK],
            });
          } catch {
            currentAllowance = 0n;
          }
        }

        if (currentAllowance < amountInBig) {
          setTxStage(`Approve ${tokenInSym} in wallet…`);
          const approveData = encodeFunctionData({
            abi: ERC20_APPROVAL_ABI,
            functionName: "approve",
            args: [LIFI_DIAMOND_INK, amountInBig],
          });
          const approveHash = await sendTransactionAsync({
            to: fromTokenChecksum,
            data: approveData,
            value: 0n,
            chainId: INK_MAINNET_ID,
          });
          toast.info(`Approval submitted for ${tokenInSym}…`);
          if (inkClient) {
            setTxStage(`Confirming ${tokenInSym} approval…`);
            await inkClient.waitForTransactionReceipt({ hash: approveHash });
          }
        }
      }

      // 2. Ensure calldata is bound to the user's connected wallet address (never send preview/dEaD calldata)
      let targetTo = asString(unsignedTx.to);
      let targetData = asString(unsignedTx.data);
      let targetValueStr = asString(unsignedTx.value) || "0";

      const needsRecipientRefresh =
        isPreview ||
        !preparedFor ||
        preparedFor.toLowerCase() !== address.toLowerCase() ||
        !targetTo ||
        !targetData;

      if (needsRecipientRefresh) {
        setTxStage("Building fresh calldata…");
        const fresh = await fetchExternalSwapQuote({
          chainId: INK_MAINNET_ID,
          fromToken: fromTokenChecksum,
          toToken: toTokenChecksum,
          fromAmount: amountInBig,
          slippageBps,
          fromAddress: address,
          fresh: true,
          scope: "dex",
        });
        targetTo = fresh.tx.to;
        targetData = fresh.tx.data;
        targetValueStr = fresh.tx.value || "0";
      }

      // Defense-in-depth router & value verification before prompting user's wallet
      let txValue: bigint;
      try {
        txValue = BigInt(targetValueStr);
      } catch {
        throw new Error("Invalid transaction ETH value.");
      }

      const expectedValue = isNativeIn ? amountInBig : 0n;
      if (
        !isAddress(targetTo) ||
        targetTo.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase() ||
        !targetData.startsWith("0x") ||
        targetData.length <= 10 ||
        txValue !== expectedValue
      ) {
        throw new Error("Router verification failed. Transaction cancelled for safety.");
      }

      setTxStage("Confirm in wallet…");
      const hash = await sendTransactionAsync({
        to: LIFI_DIAMOND_INK,
        data: targetData as Hex,
        value: txValue,
        chainId: INK_MAINNET_ID,
      });

      setTxHash(hash);
      toast.success(`Swap submitted (${tokenInSym} → ${tokenOutSym})`);
    } catch (err) {
      const e = err as { shortMessage?: string; message?: string };
      const raw = e?.shortMessage || e?.message || "Transaction cancelled or failed.";
      const clean = /user rejected|user denied|rejected the request/i.test(raw)
        ? "Transaction rejected in wallet."
        : raw.slice(0, 160);
      setTxError(clean);
    } finally {
      setTxStage(null);
    }
  };

  const busy = txStage !== null || isSwitching;
  const walletCtaLabel = txStage
    ? txStage
    : !isConnected
      ? "Review in Wallet"
      : wrongChain
        ? "Switch to Ink (57073)"
        : "Review in Wallet";

  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel-2/55 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-fg">
          Unsigned Swap Preview
        </span>
        <span className="rounded-full border border-[#6D5CE7]/30 bg-[#6D5CE7]/8 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#6D5CE7] dark:border-[#9B8CFF]/30 dark:bg-[#9B8CFF]/10 dark:text-[#9B8CFF]">
          Chain 57073 · Unsigned
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-line/70 bg-panel p-3 font-mono tabular-nums">
        <div className="flex items-start gap-2.5">
          <AgentTokenAvatar
            logoUrl={asString(tokenIn.logoUrl) || null}
            symbol={tokenInSym}
            padded={Boolean(tokenIn.logoPadded)}
            size={26}
          />
          <div className="min-w-0">
            <div className="text-[10px] text-fg-subtle">PAY</div>
            <div className="mt-0.5 truncate text-sm font-bold text-fg">
              {asString(quote.amountInFormatted)} {tokenInSym}
            </div>
            {asString(quote.fromAmountUSD) && (
              <div className="text-[11px] text-fg-subtle">
                ≈ ${Number(quote.fromAmountUSD).toFixed(2)}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-start justify-end gap-2.5 text-right">
          <div className="min-w-0">
            <div className="text-[10px] text-fg-subtle">EST. RECEIVE</div>
            <div className="mt-0.5 truncate text-sm font-bold text-fg">
              {Number(asString(quote.amountOutFormatted) || "0").toLocaleString("en-US", {
                maximumFractionDigits: 6,
              })}{" "}
              {tokenOutSym}
            </div>
            {asString(quote.toAmountUSD) && (
              <div className="text-[11px] text-fg-subtle">
                ≈ ${Number(quote.toAmountUSD).toFixed(2)}
              </div>
            )}
          </div>
          <AgentTokenAvatar
            logoUrl={asString(tokenOut.logoUrl) || null}
            symbol={tokenOutSym}
            padded={Boolean(tokenOut.logoPadded)}
            size={26}
          />
        </div>
      </div>

      <div className="space-y-1 text-[11px] text-fg-muted">
        <div className="flex justify-between gap-2">
          <span>Route</span>
          <span className="font-mono text-fg">LI.FI · {asString(quote.routeTool) || "Auto"}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Router target</span>
          <span className="font-mono text-fg">{shortAddress(asString(unsignedTx.to), 6)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>ERC-20 approval</span>
          <span className="font-mono text-fg">
            {approval.required ? `Checked before swap (${tokenInSym})` : "Not required"}
          </span>
        </div>
      </div>

      {txHash && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <span>Transaction sent from wallet</span>
          <a
            href={explorerTx(INK_MAINNET_ID, txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono font-semibold underline"
          >
            {shortAddress(txHash, 5)} ↗
          </a>
        </div>
      )}

      {txError && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-200">
          {txError}
        </div>
      )}

      {showRaw && (
        <pre className="max-h-40 overflow-auto rounded-lg border border-line bg-panel p-2.5 font-mono text-[10.5px] leading-relaxed text-fg">
          <code>{JSON.stringify(unsignedTx, null, 2)}</code>
        </pre>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="font-mono text-[11px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
          >
            {showRaw ? "Hide tx" : "Inspect unsigned tx"}
          </button>
          <button
            type="button"
            onClick={() => void copyPayload()}
            className="font-mono text-[11px] font-semibold text-fg-subtle transition hover:text-fg cursor-pointer"
          >
            {copied ? "Copied" : "Copy JSON"}
          </button>
          <Link
            href={swapFallbackHref}
            className="font-mono text-[11px] text-fg-subtle transition hover:text-fg"
          >
            Open /swap
          </Link>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleReviewInWallet()}
          className={`inline-flex items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer ${
            wrongChain
              ? "bg-amber-500 text-[#161619] hover:bg-amber-400"
              : "bg-[#0F172A] text-white hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90"
          }`}
        >
          {walletCtaLabel}
        </button>
      </div>
    </div>
  );
}

function PerpOrderPreviewCard({ data }: { data: Record<string, unknown> }) {
  const [showRaw, setShowRaw] = useState(false);
  const [copied, setCopied] = useState(false);

  const summary = (data.orderSummary ?? {}) as Record<string, unknown>;
  const typedData = (data.eip712TypedData ?? {}) as Record<string, unknown>;
  const messageObj = (typedData.message ?? {}) as Record<string, unknown>;
  const side = asString(summary.side).toUpperCase();
  const isLong = side === "LONG";
  const pair = asString(summary.pair) || "ETH-USDC";
  const notional = asNumber(summary.estimatedNotionalUsd);

  const copyPayload = async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          { action: data.action, nonce: data.nonce, eip712TypedData: typedData },
          null,
          2,
        ),
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel-2/55 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
              isLong ? "bg-emerald-500/15 text-up" : "bg-rose-500/15 text-down"
            }`}
          >
            {side}
          </span>
          <span className="font-bold text-fg">{pair}</span>
          <span className="font-mono text-[11px] uppercase text-fg-subtle">
            {asString(summary.orderType)}
          </span>
        </div>
        <span className="rounded-full border border-[#6D5CE7]/30 bg-[#6D5CE7]/8 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#6D5CE7] dark:border-[#9B8CFF]/30 dark:bg-[#9B8CFF]/10 dark:text-[#9B8CFF]">
          EIP-712 · Unsigned
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-lg border border-line/70 bg-panel p-2.5 font-mono tabular-nums">
        <div>
          <div className="text-[10px] text-fg-subtle">SIZE</div>
          <div className="font-semibold text-fg">{asString(summary.size)}</div>
        </div>
        <div>
          <div className="text-[10px] text-fg-subtle">PRICE</div>
          <div className="font-semibold text-fg">${asString(summary.price)}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] text-fg-subtle">EST. NOTIONAL</div>
          <div className="font-semibold text-fg">
            {notional !== null
              ? `$${notional.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
              : "—"}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-fg-subtle">
        <span>connectionId</span>
        <span className="truncate text-fg">{shortAddress(asString(messageObj.connectionId), 8)}</span>
      </div>

      {showRaw && (
        <pre className="max-h-44 overflow-auto rounded-lg border border-line bg-panel p-2.5 font-mono text-[10.5px] leading-relaxed text-fg">
          <code>
            {JSON.stringify(
              { action: data.action, nonce: data.nonce, eip712TypedData: typedData },
              null,
              2,
            )}
          </code>
        </pre>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="font-mono text-[11px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
          >
            {showRaw ? "Hide EIP-712" : "Inspect EIP-712"}
          </button>
          <button
            type="button"
            onClick={() => void copyPayload()}
            className="font-mono text-[11px] font-semibold text-fg-subtle transition hover:text-fg cursor-pointer"
          >
            {copied ? "Copied" : "Copy JSON"}
          </button>
        </div>

        <Link
          href={`/perp?market=${encodeURIComponent(pair)}`}
          className="inline-flex items-center rounded-lg bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90"
        >
          Open in Perp Terminal →
        </Link>
      </div>
    </div>
  );
}

function UngraduatedNoticeCard({ data }: { data: Record<string, unknown> }) {
  const token = (data.token ?? {}) as Record<string, unknown>;
  const symbol = asString(token.symbol) || "Token";
  const address = asString(token.address);

  return (
    <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
      <div className="font-semibold">
        {asString(data.notice) || "No DEX pool yet (bonding curve / ungraduated)"}
      </div>
      <p className="mt-1 opacity-90">
        <span className="font-mono font-semibold">{symbol}</span>
        {address ? ` (${shortAddress(address, 5)})` : ""} exists on Ink Mainnet (57073) without
        active graduated DEX liquidity.
      </p>
    </div>
  );
}

function McpIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 22v-5" />
      <path d="M9 8V2" />
      <path d="M15 8V2" />
      <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
    </svg>
  );
}
