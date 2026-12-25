"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  MCP_ENDPOINT_URL,
  MCP_PRINCIPLE,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MCP_TOOLS,
} from "@/lib/mcpCatalog";

type ConfigTab = "claude" | "cursor" | "json";

interface HealthStatus {
  state: "idle" | "checking" | "ok" | "error";
  summary?: string;
}

const CLIENT_CONFIGS: Record<
  ConfigTab,
  {
    label: string;
    fileHint: string;
    note: string;
    snippet: string;
  }
> = {
  claude: {
    label: "Claude Desktop",
    fileHint: "claude_desktop_config.json",
    note: "Uses mcp-remote to connect Claude Desktop to the stateless HTTPS JSON-RPC endpoint.",
    snippet: JSON.stringify(
      {
        mcpServers: {
          inktus: {
            command: "npx",
            args: ["-y", "mcp-remote", MCP_ENDPOINT_URL],
          },
        },
      },
      null,
      2,
    ),
  },
  cursor: {
    label: "Cursor",
    fileHint: ".cursor/mcp.json",
    note: "Add to your project or global Cursor MCP config for direct remote HTTP connection.",
    snippet: JSON.stringify(
      {
        mcpServers: {
          inktus: {
            url: MCP_ENDPOINT_URL,
          },
        },
      },
      null,
      2,
    ),
  },
  json: {
    label: "JSON / cURL",
    fileHint: "Stateless HTTP JSON-RPC 2.0",
    note: "Call tools/list or tools/call directly from any custom agent runtime or terminal.",
    snippet: `curl -X POST ${MCP_ENDPOINT_URL} \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "list_ink_tokens",
      "arguments": { "sourceFilter": "all", "limit": 10 }
    }
  }'`,
  },
};

export default function AgentPage() {
  const [activeTab, setActiveTab] = useState<ConfigTab>("cursor");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthStatus>({ state: "idle" });

  const copyText = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }, []);

  const checkHealth = useCallback(async () => {
    setHealth({ state: "checking" });
    try {
      const res = await fetch("/api/mcp", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        name?: string;
        version?: string;
        status?: string;
        tools?: unknown[];
      };
      const toolCount = Array.isArray(data.tools) ? data.tools.length : MCP_TOOLS.length;
      setHealth({
        state: "ok",
        summary: `${data.name ?? MCP_SERVER_NAME} v${data.version ?? MCP_SERVER_VERSION} · ${toolCount} tools · ${data.status ?? "ok"}`,
      });
    } catch {
      setHealth({
        state: "error",
        summary: "Health check failed. Retry shortly.",
      });
    }
  }, []);

  const currentConfig = CLIENT_CONFIGS[activeTab];

  return (
    <div className="mx-auto max-w-4xl space-y-8 py-4 sm:py-8">
      {/* Hero Section */}
      <section className="rounded-2xl border border-line bg-panel p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6D5CE7]/30 bg-[#6D5CE7]/8 px-3 py-1 text-xs font-semibold text-[#6D5CE7] dark:border-[#9B8CFF]/30 dark:bg-[#9B8CFF]/10 dark:text-[#9B8CFF]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#6D5CE7] dark:bg-[#9B8CFF]" />
            {MCP_PRINCIPLE}
          </span>
          <span className="rounded-full border border-line bg-panel-2 px-2.5 py-1 font-mono text-[11px] font-medium text-fg-muted">
            MCP {MCP_PROTOCOL_VERSION} · Ink Mainnet (57073)
          </span>
        </div>

        <h1 className="mt-4 font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-fg">
          Inktus Agent <span className="text-[#6D5CE7] dark:text-[#9B8CFF]">(MCP)</span>
        </h1>

        <p className="mt-3 max-w-2xl text-sm sm:text-[15px] leading-relaxed text-fg-muted">
          Connect Claude Desktop, Cursor, or custom AI agents to live Ink Mainnet DEX discovery,
          Hyperliquid L1 perpetual markets, and unsigned transaction preparation. Inktus MCP never
          requests, stores, or signs with your private keys.
        </p>

        {/* Live Endpoint URL Box */}
        <div className="mt-6 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              Live Endpoint (Stateless HTTP JSON-RPC 2.0)
            </span>
            <button
              type="button"
              onClick={() => void checkHealth()}
              disabled={health.state === "checking"}
              className="font-mono text-[11px] font-semibold text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
            >
              {health.state === "checking" ? "Checking…" : "Check status"}
            </button>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel-2/80 p-2.5 sm:flex-row sm:items-center sm:justify-between sm:pl-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="shrink-0 rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[11px] font-semibold text-fg-muted">
                POST / GET
              </span>
              <code className="truncate font-mono text-xs sm:text-sm font-medium text-fg">
                {MCP_ENDPOINT_URL}
              </code>
            </div>
            <button
              type="button"
              onClick={() => void copyText("endpoint", MCP_ENDPOINT_URL)}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition hover:border-slate-300 hover:bg-surface dark:hover:border-white/[0.2] cursor-pointer"
            >
              {copiedKey === "endpoint" ? (
                <>
                  <CheckIcon />
                  Copied
                </>
              ) : (
                <>
                  <CopyIcon />
                  Copy URL
                </>
              )}
            </button>
          </div>

          {health.state !== "idle" && health.summary && (
            <div
              className={`flex items-center gap-2 px-1 font-mono text-xs ${
                health.state === "ok"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : health.state === "error"
                    ? "text-down"
                    : "text-fg-subtle"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health.state === "ok"
                    ? "bg-emerald-500"
                    : health.state === "error"
                      ? "bg-rose-500"
                      : "bg-fg-subtle"
                }`}
              />
              <span>{health.summary}</span>
            </div>
          )}
        </div>
      </section>

      {/* Client Configuration Snippets */}
      <section className="rounded-2xl border border-line bg-panel p-6 sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-fg">
              Connect an MCP Client
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-fg-muted">
              Copy a configuration snippet below—no API key or wallet secret required.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="MCP client configurations"
            className="inline-flex self-start rounded-xl border border-line bg-panel-2 p-1"
          >
            {(["cursor", "claude", "json"] as const).map((tab) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {CLIENT_CONFIGS[tab].label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-xl border border-line bg-panel-2/70">
          <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2">
            <span className="font-mono text-[11px] font-medium text-fg-subtle">
              {currentConfig.fileHint}
            </span>
            <button
              type="button"
              onClick={() => void copyText(`config-${activeTab}`, currentConfig.snippet)}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
            >
              {copiedKey === `config-${activeTab}` ? (
                <>
                  <CheckIcon />
                  Copied
                </>
              ) : (
                <>
                  <CopyIcon />
                  Copy
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-fg">
            <code>{currentConfig.snippet}</code>
          </pre>
        </div>

        <p className="mt-3 text-xs text-fg-subtle">{currentConfig.note}</p>
      </section>

      {/* Available Tools (5 Tools) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-fg">
              Available Tools ({MCP_TOOLS.length})
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-fg-muted">
              Read-only market discovery and unsigned payload builders exposed via{" "}
              <code className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-fg">
                tools/list
              </code>{" "}
              and{" "}
              <code className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-fg">
                tools/call
              </code>
              .
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {MCP_TOOLS.map((tool) => {
            const requiredSet = new Set(tool.inputSchema.required ?? []);
            const propNames = Object.keys(tool.inputSchema.properties);
            const sampleJson = JSON.stringify(tool.sampleParams, null, 2);
            const copyId = `tool-${tool.name}`;

            return (
              <article
                key={tool.name}
                className="rounded-2xl border border-line bg-panel p-5 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="font-mono text-sm sm:text-[15px] font-bold text-fg">
                        {tool.name}
                      </code>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          tool.category === "prepare"
                            ? "border-[#6D5CE7]/30 bg-[#6D5CE7]/8 text-[#6D5CE7] dark:border-[#9B8CFF]/30 dark:bg-[#9B8CFF]/10 dark:text-[#9B8CFF]"
                            : "border-line bg-panel-2 text-fg-muted"
                        }`}
                      >
                        {tool.badge}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm leading-relaxed text-fg-muted">
                      {tool.description}
                    </p>
                  </div>
                </div>

                {/* Compact Parameter Chips + Sample Parameters */}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-line/70 pt-3.5 md:grid-cols-[1fr_minmax(0,280px)] md:items-start">
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                      Parameters
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {propNames.map((prop) => {
                        const schema = tool.inputSchema.properties[prop];
                        const isReq = requiredSet.has(prop);
                        return (
                          <span
                            key={prop}
                            title={schema.description}
                            className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel-2/80 px-2 py-1 font-mono text-[11px] text-fg-muted"
                          >
                            <span className="font-semibold text-fg">{prop}</span>
                            <span className="text-fg-subtle">{schema.type}</span>
                            {isReq && (
                              <span className="text-[10px] font-bold text-[#6D5CE7] dark:text-[#9B8CFF]">
                                *
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-line bg-panel-2/70">
                    <div className="flex items-center justify-between border-b border-line px-2.5 py-1.5">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                        Sample Params
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyText(copyId, sampleJson)}
                        className="font-mono text-[10px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                      >
                        {copiedKey === copyId ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="overflow-x-auto px-3 py-2 font-mono text-[11px] leading-relaxed text-fg">
                      <code>{sampleJson}</code>
                    </pre>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Non-Custodial Security Boundary */}
      <section className="rounded-2xl border border-line bg-panel p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-fg">
              Zero Private Keys
            </div>
            <p className="text-xs leading-relaxed text-fg-muted">
              Private keys, seed phrases, and signatures are never requested and are rejected if
              included in any tool call.
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-fg">
              Verified Settlement Only
            </div>
            <p className="text-xs leading-relaxed text-fg-muted">
              Ink Mainnet swap calldata is verified against official{" "}
              <code className="font-mono text-[11px] text-fg">LiFiDiamond</code>; ungraduated tokens
              return a clear notice.
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-fg">
              Sign Locally
            </div>
            <p className="text-xs leading-relaxed text-fg-muted">
              Every swap transaction and Hyperliquid EIP-712 order payload is returned unsigned for
              review and signing in your wallet.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-xs">
          <span className="text-fg-subtle">
            Prefer trading directly in the browser?
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/perp"
              className="rounded-full border border-line bg-panel-2 px-3 py-1.5 font-semibold text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2]"
            >
              Perp
            </Link>
            <Link
              href="/spot"
              className="rounded-full border border-line bg-panel-2 px-3 py-1.5 font-semibold text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2]"
            >
              Spot
            </Link>
            <Link
              href="/swap"
              className="rounded-full border border-line bg-panel-2 px-3 py-1.5 font-semibold text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2]"
            >
              Swap
            </Link>
            <Link
              href="/docs"
              className="rounded-full border border-line bg-panel-2 px-3 py-1.5 font-semibold text-fg-muted transition hover:text-fg"
            >
              Docs
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

function CopyIcon() {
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
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
