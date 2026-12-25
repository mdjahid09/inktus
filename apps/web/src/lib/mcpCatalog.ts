export const MCP_SERVER_NAME = "inktus-mcp";
export const MCP_SERVER_VERSION = "1.0.0";
export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;
export const MCP_ENDPOINT_URL = "https://www.inktus.xyz/api/mcp";
export const MCP_PRINCIPLE = "Prepares, never signs.";

export interface McpJsonSchemaProperty {
  type: "string" | "number" | "integer" | "boolean";
  description: string;
  enum?: readonly string[];
  default?: string | number | boolean;
  minimum?: number;
  maximum?: number;
}

export interface McpToolDefinition {
  name:
    | "list_ink_tokens"
    | "lookup_token"
    | "get_perp_markets"
    | "prepare_swap"
    | "prepare_perp_order";
  category: "read" | "prepare";
  badge: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, McpJsonSchemaProperty>;
    required?: readonly string[];
    additionalProperties: false;
  };
  sampleParams: Record<string, unknown>;
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "list_ink_tokens",
    category: "read",
    badge: "Read-only",
      description:
      "Returns core Ink Mainnet (57073) tokens (ETH, USDC, USDT0, USDG, xStocks, kBTC, kHYPE) and trending graduated Ink DEX tokens (Sentry, Hookit, Krakt, Ink DEX) with live USD price, 24h volume, liquidity, and sourceTag.",
    inputSchema: {
      type: "object",
      properties: {
        sourceFilter: {
          type: "string",
          description:
            "Optional filter by token group or launchpad origin.",
          enum: ["all", "core", "dex", "Sentry", "Hookit", "Krakt", "Ink DEX"],
          default: "all",
        },
        search: {
          type: "string",
          description: "Optional case-insensitive filter by symbol, name, or contract address.",
        },
        limit: {
          type: "integer",
          description: "Maximum number of graduated Ink DEX tokens to return (1–50).",
          default: 25,
          minimum: 1,
          maximum: 50,
        },
      },
      additionalProperties: false,
    },
    sampleParams: {
      sourceFilter: "all",
      limit: 15,
    },
  },
  {
    name: "lookup_token",
    category: "read",
    badge: "Read-only",
    description:
      "Looks up any Ink Mainnet (57073) ERC-20 contract address. Returns live DEX pool price, 24h change, volume, liquidity, and sourceTag, or falls back to on-chain ERC-20 metadata with hasDexPool: false if ungraduated.",
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description: "Ink Mainnet (57073) ERC-20 contract address (0x...).",
        },
      },
      required: ["address"],
      additionalProperties: false,
    },
    sampleParams: {
      address: "0x2D270e6886d130D724215A266106e6832161EAEd",
    },
  },
  {
    name: "get_perp_markets",
    category: "read",
    badge: "Read-only",
    description:
      "Returns live Hyperliquid L1 perpetual markets supported on Inktus (ETH-USDC, BTC-USDC, SOL-USDC, HYPE-USDC, xStocks, etc.) with mark price, 24h change, 8h funding rate, 24h volume, open interest, and max leverage.",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description: "Optional market category filter.",
          enum: ["all", "Crypto", "xStocks"],
          default: "all",
        },
        symbol: {
          type: "string",
          description: "Optional symbol or pair filter (e.g. ETH, BTC-USDC, HYPE, NVDA).",
        },
      },
      additionalProperties: false,
    },
    sampleParams: {
      category: "Crypto",
    },
  },
  {
    name: "prepare_swap",
    category: "prepare",
    badge: "Unsigned Tx",
    description:
      "Fetches a live Ink Mainnet (57073) swap quote via verified LI.FI routing and returns an unsigned EVM transaction payload (to, data, value, chainId: 57073) plus optional unsigned ERC-20 approval calldata. Returns a clear notice if a token has no graduated DEX pool yet. Never signs.",
    inputSchema: {
      type: "object",
      properties: {
        tokenIn: {
          type: "string",
          description:
            "Input token symbol (e.g. ETH, USDC, wNVDAx) or Ink Mainnet 0x... address (0x0000...0000 for native ETH).",
        },
        tokenOut: {
          type: "string",
          description:
            "Output token symbol (e.g. USDC, ETH, kHYPE, wSPYx) or Ink Mainnet 0x... address.",
        },
        amountIn: {
          type: "string",
          description:
            "Human-readable decimal amount (e.g. '0.1' ETH or '100' USDC), or raw base-unit integer string when amountInIsRaw is true.",
        },
        amountInIsRaw: {
          type: "boolean",
          description: "Set true if amountIn is already denominated in smallest base units (wei).",
          default: false,
        },
        slippageBps: {
          type: "integer",
          description: "Maximum slippage in basis points (10–1500, default 100 = 1.00%).",
          default: 100,
          minimum: 10,
          maximum: 1500,
        },
        userAddress: {
          type: "string",
          description:
            "Optional user wallet address (0x...) for building executable calldata. Omit for preview mode.",
        },
      },
      required: ["tokenIn", "tokenOut", "amountIn"],
      additionalProperties: false,
    },
    sampleParams: {
      tokenIn: "ETH",
      tokenOut: "USDC",
      amountIn: "0.05",
      slippageBps: 100,
    },
  },
  {
    name: "prepare_perp_order",
    category: "prepare",
    badge: "Unsigned EIP-712",
    description:
      "Builds a tick/lot-formatted Hyperliquid L1 perpetual order action and returns its structured unsigned EIP-712 typed-data payload preview (Exchange domain, Agent connectionId hash, canonical action, and nonce). Never signs or requests private keys.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Perpetual market symbol or pair (e.g. ETH, ETH-USDC, BTC-USDC, HYPE, NVDA).",
        },
        side: {
          type: "string",
          description: "Order direction.",
          enum: ["long", "short", "buy", "sell"],
        },
        size: {
          type: "string",
          description: "Base asset order size (e.g. '0.1' for 0.1 ETH).",
        },
        orderType: {
          type: "string",
          description: "Execution type: market (FrontendMarket slippage-protected) or limit.",
          enum: ["market", "limit"],
        },
        price: {
          type: "string",
          description:
            "Limit price in USD (required for limit orders; optional for market orders, which default to live Hyperliquid mark price with slippage protection).",
        },
        reduceOnly: {
          type: "boolean",
          description: "Whether the order can only reduce an existing position.",
          default: false,
        },
        tif: {
          type: "string",
          description: "Time-in-force for limit orders (Gtc, Ioc, Alo).",
          enum: ["Gtc", "Ioc", "Alo"],
          default: "Gtc",
        },
      },
      required: ["symbol", "side", "size", "orderType"],
      additionalProperties: false,
    },
    sampleParams: {
      symbol: "ETH-USDC",
      side: "long",
      size: "0.1",
      orderType: "limit",
      price: "2500",
    },
  },
] as const;
