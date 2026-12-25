"use client";

import { useCallback, useEffect, useState } from "react";
import {
  MCP_ENDPOINT_URL,
  MCP_PRINCIPLE,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MCP_TOOLS,
} from "@/lib/mcpCatalog";

type ConfigTab = "cursor" | "claude" | "json";

const CLIENT_SNIPPETS: Record<
  ConfigTab,
  { label: string; fileHint: string; snippet: string }
> = {
  cursor: {
    label: "Cursor",
    fileHint: ".cursor/mcp.json",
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
  claude: {
    label: "Claude Desktop",
    fileHint: "claude_desktop_config.json",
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
  json: {
    label: "cURL",
    fileHint: "HTTP JSON-RPC 2.0",
    snippet: `curl -X POST ${MCP_ENDPOINT_URL} \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  },
};

interface McpConfigModalProps {
  open: boolean;
  onClose: () => void;
}

export function McpConfigModal({ open, onClose }: McpConfigModalProps) {
  const [tab, setTab] = useState<ConfigTab>("cursor");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const copyText = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      // clipboard unavailable
    }
  }, []);

  const pingEndpoint = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/mcp", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as {
        name?: string;
        version?: string;
        tools?: unknown[];
      };
      setStatusText(
        `${body.name ?? MCP_SERVER_NAME} v${body.version ?? MCP_SERVER_VERSION} · ${
          Array.isArray(body.tools) ? body.tools.length : MCP_TOOLS.length
        } tools online`,
      );
    } catch {
      setStatusText("Endpoint check failed");
    } finally {
      setChecking(false);
    }
  }, []);

  if (!open) return null;

  const active = CLIENT_SNIPPETS[tab];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="MCP Configuration"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0B0E]/70 p-3 sm:p-6 backdrop-blur-sm dark:bg-[#161619]/82"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-fg">
              MCP Configuration
            </h2>
            <span className="rounded-full border border-[#6D5CE7]/30 bg-[#6D5CE7]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#6D5CE7] dark:border-[#9B8CFF]/30 dark:bg-[#9B8CFF]/10 dark:text-[#9B8CFF]">
              {MCP_PRINCIPLE}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MCP configuration"
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel-2 text-fg-muted transition hover:text-fg cursor-pointer"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Endpoint URL */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="font-semibold uppercase tracking-wider text-fg-subtle">
                Endpoint · MCP {MCP_PROTOCOL_VERSION}
              </span>
              <button
                type="button"
                onClick={() => void pingEndpoint()}
                disabled={checking}
                className="font-semibold text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
              >
                {checking ? "Checking…" : "Ping"}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/80 p-2 pl-3">
              <code className="truncate font-mono text-xs sm:text-sm font-medium text-fg">
                {MCP_ENDPOINT_URL}
              </code>
              <button
                type="button"
                onClick={() => void copyText("url", MCP_ENDPOINT_URL)}
                className="inline-flex h-8 shrink-0 items-center rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition hover:border-slate-300 dark:hover:border-white/[0.2] cursor-pointer"
              >
                {copiedKey === "url" ? "Copied" : "Copy"}
              </button>
            </div>
            {statusText && (
              <div className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                {statusText}
              </div>
            )}
          </div>

          {/* Client Snippets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-line bg-panel-2 p-1">
                {(["cursor", "claude", "json"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTab(k)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                      tab === k
                        ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                        : "text-fg-muted hover:text-fg"
                    }`}
                  >
                    {CLIENT_SNIPPETS[k].label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void copyText(`snip-${tab}`, active.snippet)}
                className="inline-flex h-8 items-center rounded-lg border border-line bg-panel-2 px-3 text-xs font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
              >
                {copiedKey === `snip-${tab}` ? "Copied" : "Copy config"}
              </button>
            </div>

            <div className="overflow-hidden rounded-xl border border-line bg-panel-2/70">
              <div className="border-b border-line px-3 py-1.5 font-mono text-[11px] text-fg-subtle">
                {active.fileHint}
              </div>
              <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-fg">
                <code>{active.snippet}</code>
              </pre>
            </div>
          </div>

          {/* Compact Exposed Tools Overview */}
          <div className="space-y-2">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              Exposed Tools ({MCP_TOOLS.length})
            </div>
            <div className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line bg-panel-2/50">
              {MCP_TOOLS.map((tool) => (
                <div
                  key={tool.name}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <code className="font-mono font-semibold text-fg">{tool.name}</code>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      tool.category === "prepare"
                        ? "border-[#6D5CE7]/30 bg-[#6D5CE7]/8 text-[#6D5CE7] dark:border-[#9B8CFF]/30 dark:bg-[#9B8CFF]/10 dark:text-[#9B8CFF]"
                        : "border-line bg-panel text-fg-muted"
                    }`}
                  >
                    {tool.badge}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
