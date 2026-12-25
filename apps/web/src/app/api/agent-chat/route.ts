import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress, zeroAddress } from "viem";
import { POST as mcpPostHandler } from "@/app/api/mcp/route";
import { PERP_MARKETS } from "@/lib/showcaseMarkets";

export const dynamic = "force-dynamic";

const MAX_MESSAGE_LEN = 600;

const KNOWN_SWAP_SYMBOLS = [
  "ETH",
  "WETH",
  "USDC",
  "USDT0",
  "USDG",
  "KBTC",
  "KHYPE",
  "WSPYX",
  "WNVDAX",
  "WTSLAX",
  "WAAPLX",
  "WSPCXX",
  "WPLTRX",
  "WNFLXX",
] as const;

const SYMBOL_CANONICAL: Record<string, string> = {
  eth: "ETH",
  weth: "WETH",
  usdc: "USDC",
  usdt: "USDT0",
  usdt0: "USDT0",
  usdg: "USDG",
  kbtc: "kBTC",
  btc: "kBTC",
  khype: "kHYPE",
  hype: "kHYPE",
  wspyx: "wSPYx",
  spy: "wSPYx",
  wnvdax: "wNVDAx",
  nvda: "wNVDAx",
  wtslax: "wTSLAx",
  tsla: "wTSLAx",
  waaplx: "wAAPLx",
  aapl: "wAAPLx",
  wspcxx: "wSPCXx",
  spcx: "wSPCXx",
  wpltrx: "wPLTRx",
  pltr: "wPLTRx",
  wnflxx: "wNFLXx",
  nflx: "wNFLXx",
};

const PERP_SYMBOL_SET = new Set(PERP_MARKETS.map((m) => m.priceKey.toUpperCase()));

export type AgentCardType =
  | "ink_tokens"
  | "token_lookup"
  | "perp_markets"
  | "swap_preview"
  | "perp_order_preview"
  | "ungraduated"
  | "help";

export interface AgentChatResponse {
  reply: string;
  toolName?: string;
  cardType?: AgentCardType;
  data?: Record<string, unknown>;
  isError?: boolean;
}

interface McpRpcCallResult {
  result?: {
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: {
    code: number;
    message: string;
  };
}

/** Invokes our stateless `/api/mcp` JSON-RPC 2.0 `tools/call` handler directly in-process. */
async function callMcpTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ ok: true; data: Record<string, unknown>; isError: boolean } | { ok: false; error: string }> {
  try {
    const req = new NextRequest("https://www.inktus.xyz/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const res = await mcpPostHandler(req);
    const body = (await res.json()) as McpRpcCallResult;

    if (body.error) {
      return { ok: false, error: body.error.message || "Invalid tool request." };
    }
    if (!body.result?.structuredContent) {
      return { ok: false, error: "Empty response from Inktus MCP." };
    }
    return {
      ok: true,
      data: body.result.structuredContent,
      isError: Boolean(body.result.isError),
    };
  } catch {
    return { ok: false, error: "Unable to reach Inktus MCP tools right now." };
  }
}

function looksLikeSecretOrKey(text: string): boolean {
  const lower = text.toLowerCase();
  if (/\b(private[\s_-]?key|seed[\s_-]?phrase|mnemonic|recovery[\s_-]?phrase|secret[\s_-]?key)\b/.test(lower)) {
    return true;
  }
  // 64-hex string accompanied by sign/wallet/key language
  if (/0x[a-fA-F0-9]{64}\b/.test(text) && /\b(key|sign|wallet|priv|secret|import)\b/.test(lower)) {
    return true;
  }
  return false;
}

function extractEvmAddresses(text: string): string[] {
  const matches = text.match(/\b0x[a-fA-F0-9]{40}\b/g) ?? [];
  const valid: string[] = [];
  for (const m of matches) {
    if (isAddress(m)) {
      const checksum = getAddress(m);
      if (!valid.includes(checksum)) valid.push(checksum);
    }
  }
  return valid;
}

function extractPerpSymbol(text: string): string | null {
  const pairMatch = text.match(/\b([A-Za-z]{2,8})-(?:USDC|PERP)\b/i);
  if (pairMatch) {
    const sym = pairMatch[1].toUpperCase();
    if (PERP_SYMBOL_SET.has(sym)) return sym;
  }
  const tokens = text.toUpperCase().match(/\b[A-Z]{2,8}\b/g) ?? [];
  for (const t of tokens) {
    if (PERP_SYMBOL_SET.has(t)) return t;
  }
  return null;
}

function parseSlippageBps(text: string): number | undefined {
  const bpsMatch = text.match(/(\d{2,4})\s*bps\b/i);
  if (bpsMatch) {
    const v = Number(bpsMatch[1]);
    if (v >= 10 && v <= 1500) return v;
  }
  const pctMatch = text.match(/(\d+(?:\.\d+)?)\s*%\s*slippage|slippage\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*%/i);
  const rawPct = pctMatch?.[1] ?? pctMatch?.[2];
  if (rawPct) {
    const bps = Math.round(Number(rawPct) * 100);
    if (bps >= 10 && bps <= 1500) return bps;
  }
  return undefined;
}

interface ParsedSwapIntent {
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  slippageBps?: number;
}

function tryParseSwapIntent(text: string): ParsedSwapIntent | null {
  const lower = text.toLowerCase();
  const hasSwapVerb = /\b(swap|quote|convert|exchange|bridge)\b/.test(lower);
  const hasPerpWord = /\b(perp|perpetual|long|short|leverage|funding|limit\s+order)\b/.test(lower);
  if (!hasSwapVerb || hasPerpWord) return null;

  const addresses = extractEvmAddresses(text);
  const slippageBps = parseSlippageBps(text);

  // Match pattern: "<amount> <tokenIn> (to|for|into|->) <tokenOut>"
  const pairRegex =
    /(\d+(?:\.\d+)?)\s+\$?(0x[a-fA-F0-9]{40}|[A-Za-z][A-Za-z0-9]{1,9})\s*(?:->|→|\bto\b|\bfor\b|\binto\b)\s*\$?(0x[a-fA-F0-9]{40}|[A-Za-z][A-Za-z0-9]{1,9})/i;
  const m1 = text.match(pairRegex);
  if (m1) {
    const amountIn = m1[1];
    const tIn = isAddress(m1[2]) ? getAddress(m1[2]) : SYMBOL_CANONICAL[m1[2].toLowerCase()];
    const tOut = isAddress(m1[3]) ? getAddress(m1[3]) : SYMBOL_CANONICAL[m1[3].toLowerCase()];
    if (tIn && tOut && tIn.toLowerCase() !== tOut.toLowerCase()) {
      return { tokenIn: tIn, tokenOut: tOut, amountIn, slippageBps };
    }
  }

  // Match pattern: "swap <amount> <tokenIn>" (default counter-asset: USDC, or ETH if input is USDC/stable)
  const singleRegex = /(\d+(?:\.\d+)?)\s+\$?(0x[a-fA-F0-9]{40}|[A-Za-z][A-Za-z0-9]{1,9})/i;
  const m2 = text.match(singleRegex);
  if (m2) {
    const amountIn = m2[1];
    const rawIn = m2[2];
    const tIn = isAddress(rawIn) ? getAddress(rawIn) : SYMBOL_CANONICAL[rawIn.toLowerCase()];
    if (tIn) {
      // Check if another known token or address was mentioned elsewhere in the prompt
      let tOut: string | undefined;
      for (const addr of addresses) {
        if (addr.toLowerCase() !== tIn.toLowerCase()) {
          tOut = addr;
          break;
        }
      }
      if (!tOut) {
        const words = text.match(/\$?[A-Za-z][A-Za-z0-9]{1,9}/g) ?? [];
        for (const w of words) {
          const clean = w.replace(/^\$/, "").toLowerCase();
          const mapped = SYMBOL_CANONICAL[clean];
          if (mapped && mapped.toLowerCase() !== tIn.toLowerCase()) {
            tOut = mapped;
            break;
          }
        }
      }
      if (!tOut) {
        tOut = tIn === "USDC" || tIn === "USDT0" || tIn === "USDG" ? "ETH" : "USDC";
      }
      return { tokenIn: tIn, tokenOut: tOut, amountIn, slippageBps };
    }
  }

  // Fallback if user wrote "swap ETH to USDC" without amount -> default 0.1 ETH / 100 USDC
  const symbolsFound: string[] = [];
  for (const w of text.match(/\$?[A-Za-z][A-Za-z0-9]{1,9}/g) ?? []) {
    const clean = w.replace(/^\$/, "").toLowerCase();
    const mapped = SYMBOL_CANONICAL[clean];
    if (mapped && !symbolsFound.includes(mapped)) symbolsFound.push(mapped);
  }
  for (const addr of addresses) {
    if (!symbolsFound.includes(addr)) symbolsFound.push(addr);
  }
  if (symbolsFound.length >= 2) {
    const tIn = symbolsFound[0];
    const tOut = symbolsFound[1];
    const defaultAmt = tIn === "USDC" || tIn === "USDT0" || tIn === "USDG" ? "100" : "0.1";
    return { tokenIn: tIn, tokenOut: tOut, amountIn: defaultAmt, slippageBps };
  }

  return null;
}

interface ParsedPerpOrderIntent {
  symbol: string;
  side: "long" | "short";
  size: string;
  orderType: "market" | "limit";
  price?: string;
  reduceOnly?: boolean;
}

function tryParsePerpOrderIntent(text: string): ParsedPerpOrderIntent | null {
  const lower = text.toLowerCase();
  const hasSide = /\b(long|short)\b/.test(lower);
  const hasOrderCue =
    hasSide ||
    (/\b(perp|perpetual|order)\b/.test(lower) && /\b(buy|sell|limit|market)\b/.test(lower));
  if (!hasOrderCue) return null;

  const symbol = extractPerpSymbol(text);
  if (!symbol) return null;

  const side: "long" | "short" = /\b(short|sell)\b/.test(lower) ? "short" : "long";

  // Extract price if specified via "@ 2500", "at $2500", "limit 2500", "price 2500"
  const priceMatch = text.match(/(?:@|\bat\b|\blimit\b|\bprice\b)\s*\$?\s*(\d+(?:\.\d+)?)/i);
  const price = priceMatch?.[1];
  const orderType: "market" | "limit" = price || /\blimit\b/.test(lower) ? "limit" : "market";

  // Extract size: look for "<num> <SYMBOL>" or "<side> <num>"
  let size: string | undefined;
  const sizeBeforeSym = text.match(
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s+\\$?${symbol}(?:-(?:USDC|PERP))?\\b`, "i"),
  );
  if (sizeBeforeSym) {
    size = sizeBeforeSym[1];
  } else {
    const sizeAfterSide = text.match(/\b(?:long|short|buy|sell|size)\s+(\d+(?:\.\d+)?)\b/i);
    if (sizeAfterSide) size = sizeAfterSide[1];
  }

  if (!size) return null;

  const reduceOnly = /\breduce[\s-]?only\b/.test(lower);
  return {
    symbol: `${symbol}-USDC`,
    side,
    size,
    orderType,
    ...(price ? { price } : {}),
    ...(reduceOnly ? { reduceOnly } : {}),
  };
}

export async function POST(req: NextRequest) {
  let body: { message?: unknown; userAddress?: unknown };
  try {
    body = (await req.json()) as { message?: unknown; userAddress?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  if (!rawMessage) {
    return NextResponse.json({ error: "Message is required." }, { status: 400 });
  }
  const message = rawMessage.slice(0, MAX_MESSAGE_LEN);

  // Security guard: immediately reject private keys / seed phrases without logging or dispatching
  if (looksLikeSecretOrKey(message)) {
    const resp: AgentChatResponse = {
      reply:
        "Never share private keys, seed phrases, or signatures here. Inktus Agent is strictly non-custodial (\"Prepares, never signs\")—it only reads public market data and prepares unsigned payloads for your wallet.",
      isError: true,
    };
    return NextResponse.json(resp, { headers: { "Cache-Control": "no-store" } });
  }

  const rawUserAddr = typeof body.userAddress === "string" ? body.userAddress.trim() : "";
  const userAddress =
    isAddress(rawUserAddr) && rawUserAddr.toLowerCase() !== zeroAddress
      ? getAddress(rawUserAddr)
      : undefined;

  const lower = message.toLowerCase();

  // 1. Swap preparation intent (`prepare_swap`)
  const swapIntent = tryParseSwapIntent(message);
  if (swapIntent) {
    const toolRes = await callMcpTool("prepare_swap", {
      tokenIn: swapIntent.tokenIn,
      tokenOut: swapIntent.tokenOut,
      amountIn: swapIntent.amountIn,
      ...(swapIntent.slippageBps ? { slippageBps: swapIntent.slippageBps } : {}),
      ...(userAddress ? { userAddress } : {}),
    });

    if (!toolRes.ok) {
      return NextResponse.json<AgentChatResponse>(
        { reply: toolRes.error, toolName: "prepare_swap", isError: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (toolRes.data.code === "NO_DEX_POOL") {
      return NextResponse.json<AgentChatResponse>(
        {
          reply:
            "This token exists on Ink Mainnet (57073), but it has no graduated DEX pool yet so a swap cannot be routed.",
          toolName: "prepare_swap",
          cardType: "ungraduated",
          data: toolRes.data,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (toolRes.isError) {
      const errText =
        typeof toolRes.data.error === "string"
          ? toolRes.data.error
          : "Unable to prepare a swap route for this pair right now.";
      return NextResponse.json<AgentChatResponse>(
        { reply: errText, toolName: "prepare_swap", data: toolRes.data, isError: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json<AgentChatResponse>(
      {
        reply: `Prepared an unsigned Ink Mainnet swap payload for ${swapIntent.amountIn} ${swapIntent.tokenIn} → ${swapIntent.tokenOut}. Review the route and sign locally in your wallet.`,
        toolName: "prepare_swap",
        cardType: "swap_preview",
        data: toolRes.data,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // 2. Perp order preparation intent (`prepare_perp_order`)
  const perpOrderIntent = tryParsePerpOrderIntent(message);
  if (perpOrderIntent) {
    const toolRes = await callMcpTool("prepare_perp_order", {
      symbol: perpOrderIntent.symbol,
      side: perpOrderIntent.side,
      size: perpOrderIntent.size,
      orderType: perpOrderIntent.orderType,
      ...(perpOrderIntent.price ? { price: perpOrderIntent.price } : {}),
      ...(perpOrderIntent.reduceOnly ? { reduceOnly: true } : {}),
    });

    if (!toolRes.ok || toolRes.isError) {
      const errText = !toolRes.ok
        ? toolRes.error
        : typeof toolRes.data.error === "string"
          ? toolRes.data.error
          : "Unable to prepare that perpetual order.";
      return NextResponse.json<AgentChatResponse>(
        { reply: errText, toolName: "prepare_perp_order", isError: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json<AgentChatResponse>(
      {
        reply: `Prepared an unsigned Hyperliquid L1 EIP-712 order payload for ${perpOrderIntent.side.toUpperCase()} ${perpOrderIntent.size} ${perpOrderIntent.symbol} (${perpOrderIntent.orderType}). Nothing has been signed or broadcast.`,
        toolName: "prepare_perp_order",
        cardType: "perp_order_preview",
        data: toolRes.data,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // 3. Contract address lookup intent (`lookup_token`)
  const addresses = extractEvmAddresses(message);
  if (addresses.length > 0) {
    const targetAddr = addresses[0];
    const toolRes = await callMcpTool("lookup_token", { address: targetAddr });

    if (!toolRes.ok || toolRes.isError) {
      const errText = !toolRes.ok
        ? toolRes.error
        : typeof toolRes.data.error === "string"
          ? toolRes.data.error
          : "No ERC-20 token contract found at this address on Ink Mainnet (57073).";
      return NextResponse.json<AgentChatResponse>(
        { reply: errText, toolName: "lookup_token", isError: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const sym = typeof toolRes.data.symbol === "string" ? toolRes.data.symbol : "Token";
    const hasPool = Boolean(toolRes.data.hasDexPool);
    return NextResponse.json<AgentChatResponse>(
      {
        reply: hasPool
          ? `Found graduated Ink Mainnet liquidity for ${sym}.`
          : `Found ${sym} on Ink Mainnet (57073), but it does not have a graduated DEX liquidity pool yet.`,
        toolName: "lookup_token",
        cardType: "token_lookup",
        data: toolRes.data,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // 4. Perpetuals market snapshot (`get_perp_markets`)
  const perpSym = extractPerpSymbol(message);
  const asksPerps =
    /\b(perp|perps|perpetual|perpetuals|funding|open\s*interest|leverage|hyperliquid)\b/.test(lower) ||
    Boolean(message.match(/\b[A-Za-z]{2,8}-(?:USDC|PERP)\b/i));

  if (asksPerps) {
    const category = /\b(xstock|xstocks|stock|stocks|equity|equities|index|indices)\b/.test(lower)
      ? "xStocks"
      : /\bcrypto\b/.test(lower)
        ? "Crypto"
        : "all";
    const args: Record<string, unknown> = { category };
    if (perpSym) args.symbol = perpSym;

    const toolRes = await callMcpTool("get_perp_markets", args);
    if (!toolRes.ok || toolRes.isError) {
      return NextResponse.json<AgentChatResponse>(
        {
          reply: !toolRes.ok ? toolRes.error : "Unable to fetch live Hyperliquid L1 perpetual markets.",
          toolName: "get_perp_markets",
          isError: true,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json<AgentChatResponse>(
      {
        reply: perpSym
          ? `Live Hyperliquid L1 perpetual data for ${perpSym}-USDC:`
          : "Live Hyperliquid L1 perpetual markets on Inktus:",
        toolName: "get_perp_markets",
        cardType: "perp_markets",
        data: toolRes.data,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // 5. Ink DEX / Core token discovery (`list_ink_tokens`)
  const asksTokens =
    /\b(token|tokens|dex|pool|pools|ink|trending|top|graduated|sentry|hookit|krakt|xstock|xstocks|spot|market|markets|list|scan)\b/.test(
      lower,
    ) || KNOWN_SWAP_SYMBOLS.some((s) => new RegExp(`\\b${s}\\b`, "i").test(message));

  if (asksTokens) {
    let sourceFilter: string = "all";
    if (/\bsentry\b/.test(lower)) sourceFilter = "Sentry";
    else if (/\bhookit\b/.test(lower)) sourceFilter = "Hookit";
    else if (/\bkrakt\b/.test(lower)) sourceFilter = "Krakt";
    else if (/\b(core|xstock|xstocks|stable|stables)\b/.test(lower)) sourceFilter = "core";
    else if (/\b(dex|pool|pools|graduated|trending)\b/.test(lower)) sourceFilter = "dex";

    const toolRes = await callMcpTool("list_ink_tokens", {
      sourceFilter,
      limit: 12,
    });

    if (!toolRes.ok || toolRes.isError) {
      return NextResponse.json<AgentChatResponse>(
        {
          reply: !toolRes.ok ? toolRes.error : "Unable to load Ink Mainnet token discovery right now.",
          toolName: "list_ink_tokens",
          isError: true,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const label =
      sourceFilter === "Sentry" || sourceFilter === "Hookit" || sourceFilter === "Krakt"
        ? `Graduated ${sourceFilter} tokens on Ink Mainnet (57073):`
        : sourceFilter === "core"
          ? "Core Ink Mainnet & xStock tokens:"
          : "Live graduated Ink Mainnet (57073) DEX pools:";

    return NextResponse.json<AgentChatResponse>(
      {
        reply: label,
        toolName: "list_ink_tokens",
        cardType: "ink_tokens",
        data: toolRes.data,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // 6. Concise guidance fallback
  return NextResponse.json<AgentChatResponse>(
    {
      reply:
        "I can scan Ink Mainnet DEX tokens, inspect any 0x contract address, check live Hyperliquid L1 perp markets, or prepare unsigned swap and perp order payloads.",
      cardType: "help",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
