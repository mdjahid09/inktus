import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress, isHex, verifyTypedData, zeroAddress, type Address, type Hex } from "viem";
import {
  getLimitExecutorAddress,
  getLimitOrderDomain,
  LIMIT_ORDER_TYPES,
  MAX_LIMIT_FEE_BPS,
  serializeLimitOrder,
  type LimitOrderMessage,
  type LimitOrderMetadata,
  type SerializedLimitOrder,
  type SerializedV4PoolKey,
  type StoredLimitOrder,
} from "@/lib/limitOrders";
import { getLimitOrderStore } from "@/lib/limitOrderStore";

export const dynamic = "force-dynamic";

interface CreateLimitOrderBody {
  order?: Partial<SerializedLimitOrder>;
  signature?: string;
  verifyingContract?: string;
  meta?: Partial<LimitOrderMetadata>;
}

function parsePositiveBigInt(raw: unknown): bigint | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  try {
    const val = BigInt(raw);
    return val > 0n ? val : null;
  } catch {
    return null;
  }
}

function parseNonNegativeBigInt(raw: unknown): bigint | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  try {
    const val = BigInt(raw);
    return val >= 0n ? val : null;
  } catch {
    return null;
  }
}

function sanitizeLabel(raw: unknown, fallback: string, maxLen = 32): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.trim().slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizePoolKey(raw: unknown): SerializedV4PoolKey | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const pk = raw as Partial<SerializedV4PoolKey>;
  if (
    !pk.currency0 ||
    !pk.currency1 ||
    !pk.hooks ||
    !isAddress(pk.currency0) ||
    !isAddress(pk.currency1) ||
    !isAddress(pk.hooks)
  ) {
    return undefined;
  }
  const fee = Number(pk.fee);
  const tickSpacing = Number(pk.tickSpacing);
  if (!Number.isInteger(fee) || fee < 0 || !Number.isInteger(tickSpacing) || tickSpacing <= 0) {
    return undefined;
  }
  return {
    currency0: getAddress(pk.currency0),
    currency1: getAddress(pk.currency1),
    fee,
    tickSpacing,
    hooks: getAddress(pk.hooks),
  };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const rawMaker = (sp.get("maker") ?? "").trim();
  const scope = (sp.get("scope") ?? "").trim().toLowerCase();
  const statusFilter = (sp.get("status") ?? "").trim().toUpperCase();
  const store = getLimitOrderStore();

  if (scope === "open") {
    const keeperSecret = process.env.LIMIT_KEEPER_API_SECRET?.trim();
    if (keeperSecret) {
      const auth = req.headers.get("authorization") ?? "";
      if (auth !== `Bearer ${keeperSecret}`) {
        return NextResponse.json({ error: "Unauthorized keeper request." }, { status: 401 });
      }
    }
    const orders = store.listOpen();
    return NextResponse.json(
      { orders, verifyingContract: getLimitExecutorAddress() },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!rawMaker || !isAddress(rawMaker)) {
    return NextResponse.json(
      { error: "Provide a valid `maker` address (0x...) query parameter." },
      { status: 400 },
    );
  }

  const maker = getAddress(rawMaker);
  let orders = store.listByMaker(maker);
  if (statusFilter && ["OPEN", "FILLED", "EXPIRED", "CANCELLED"].includes(statusFilter)) {
    orders = orders.filter((o) => o.status === statusFilter);
  }

  return NextResponse.json(
    { orders, verifyingContract: getLimitExecutorAddress() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  let body: CreateLimitOrderBody;
  try {
    body = (await req.json()) as CreateLimitOrderBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const rawOrder = body.order;
  const rawSignature = body.signature?.trim() ?? "";

  if (!rawOrder || !isHex(rawSignature) || rawSignature.length < 130) {
    return NextResponse.json({ error: "Missing limit order payload or EIP-712 signature." }, { status: 400 });
  }

  if (
    !rawOrder.maker ||
    !rawOrder.tokenIn ||
    !rawOrder.tokenOut ||
    !isAddress(rawOrder.maker) ||
    !isAddress(rawOrder.tokenIn) ||
    !isAddress(rawOrder.tokenOut)
  ) {
    return NextResponse.json({ error: "Invalid maker, tokenIn, or tokenOut address." }, { status: 400 });
  }

  const maker = getAddress(rawOrder.maker);
  const tokenIn = getAddress(rawOrder.tokenIn);
  const tokenOut = getAddress(rawOrder.tokenOut);

  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
    return NextResponse.json({ error: "tokenIn and tokenOut must differ." }, { status: 400 });
  }
  if (tokenIn.toLowerCase() === zeroAddress) {
    return NextResponse.json(
      { error: "Limit orders require an ERC-20 tokenIn (use WETH instead of native ETH)." },
      { status: 400 },
    );
  }

  const amountIn = parsePositiveBigInt(rawOrder.amountIn);
  const minAmountOut = parsePositiveBigInt(rawOrder.minAmountOut);
  const nonce = parseNonNegativeBigInt(rawOrder.nonce);
  const expiry = parsePositiveBigInt(rawOrder.expiry);
  const feeBps = Number(rawOrder.feeBps);

  if (!amountIn) {
    return NextResponse.json({ error: "amountIn must be greater than 0." }, { status: 400 });
  }
  if (!minAmountOut) {
    return NextResponse.json({ error: "minAmountOut must be greater than 0." }, { status: 400 });
  }
  if (nonce === null) {
    return NextResponse.json({ error: "Invalid order nonce." }, { status: 400 });
  }
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  if (!expiry || expiry <= nowSec) {
    return NextResponse.json({ error: "Order expiry must be in the future." }, { status: 400 });
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > MAX_LIMIT_FEE_BPS) {
    return NextResponse.json({ error: "feeBps out of allowed range." }, { status: 400 });
  }

  const expectedExecutor = getLimitExecutorAddress();
  const verifyingContract: Address =
    body.verifyingContract && isAddress(body.verifyingContract)
      ? getAddress(body.verifyingContract)
      : expectedExecutor;

  if (verifyingContract.toLowerCase() !== expectedExecutor.toLowerCase()) {
    return NextResponse.json(
      { error: "verifyingContract does not match configured Ink limit executor." },
      { status: 400 },
    );
  }

  const message: LimitOrderMessage = {
    maker,
    tokenIn,
    tokenOut,
    amountIn,
    minAmountOut,
    nonce,
    expiry,
    feeBps,
  };

  let sigValid = false;
  try {
    sigValid = await verifyTypedData({
      address: maker,
      domain: getLimitOrderDomain(verifyingContract),
      types: LIMIT_ORDER_TYPES,
      primaryType: "LimitOrder",
      message,
      signature: rawSignature as Hex,
    });
  } catch {
    sigValid = false;
  }

  if (!sigValid) {
    return NextResponse.json(
      { error: "Invalid EIP-712 signature for this maker and limit order." },
      { status: 401 },
    );
  }

  const store = getLimitOrderStore();
  if (store.findByMakerAndNonce(maker, nonce.toString())) {
    return NextResponse.json(
      { error: "Duplicate order nonce for this maker." },
      { status: 409 },
    );
  }

  const rawMeta = body.meta ?? {};
  const tokenInDecimals = Number.isInteger(rawMeta.tokenInDecimals)
    ? Math.min(36, Math.max(0, Number(rawMeta.tokenInDecimals)))
    : 18;
  const tokenOutDecimals = Number.isInteger(rawMeta.tokenOutDecimals)
    ? Math.min(36, Math.max(0, Number(rawMeta.tokenOutDecimals)))
    : 18;
  const priceDirection = rawMeta.priceDirection === "inPerOut" ? "inPerOut" : "outPerIn";

  const nowIso = new Date().toISOString();
  const stored: StoredLimitOrder = {
    id: `lo_${crypto.randomBytes(8).toString("hex")}`,
    order: serializeLimitOrder(message),
    signature: rawSignature as Hex,
    verifyingContract,
    status: "OPEN",
    createdAt: nowIso,
    updatedAt: nowIso,
    meta: {
      tokenInSymbol: sanitizeLabel(rawMeta.tokenInSymbol, "TOKEN_IN", 24),
      tokenOutSymbol: sanitizeLabel(rawMeta.tokenOutSymbol, "TOKEN_OUT", 24),
      tokenInDecimals,
      tokenOutDecimals,
      targetPrice: sanitizeLabel(rawMeta.targetPrice, "0", 40),
      priceDirection,
      side: rawMeta.side === "buy" || rawMeta.side === "sell" ? rawMeta.side : undefined,
      pairLabel: rawMeta.pairLabel ? sanitizeLabel(rawMeta.pairLabel, "", 48) : undefined,
      poolKey: sanitizePoolKey(rawMeta.poolKey),
    },
  };

  store.create(stored);

  return NextResponse.json(
    { order: stored },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
