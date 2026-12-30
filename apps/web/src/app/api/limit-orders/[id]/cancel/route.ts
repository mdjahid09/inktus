import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress, isHex, verifyTypedData, type Hex } from "viem";
import { CANCEL_LIMIT_ORDER_TYPES, getLimitOrderDomain } from "@/lib/limitOrders";
import { getLimitOrderStore } from "@/lib/limitOrderStore";

export const dynamic = "force-dynamic";

interface CancelLimitOrderBody {
  maker?: string;
  signature?: string;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const orderId = (id ?? "").trim();
  if (!orderId) {
    return NextResponse.json({ error: "Missing limit order ID." }, { status: 400 });
  }

  let body: CancelLimitOrderBody;
  try {
    body = (await req.json()) as CancelLimitOrderBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const rawMaker = body.maker?.trim() ?? "";
  const rawSignature = body.signature?.trim() ?? "";
  if (!isAddress(rawMaker) || !isHex(rawSignature) || rawSignature.length < 130) {
    return NextResponse.json(
      { error: "Valid maker address and EIP-712 cancel signature are required." },
      { status: 400 },
    );
  }

  const store = getLimitOrderStore();
  const existing = store.getById(orderId);
  if (!existing) {
    return NextResponse.json({ error: "Limit order not found." }, { status: 404 });
  }

  const maker = getAddress(rawMaker);
  if (maker.toLowerCase() !== existing.order.maker.toLowerCase()) {
    return NextResponse.json(
      { error: "Only the order maker can cancel this limit order." },
      { status: 403 },
    );
  }

  if (existing.status !== "OPEN") {
    return NextResponse.json(
      { error: `Order is already ${existing.status.toLowerCase()}.`, order: existing },
      { status: 409 },
    );
  }

  let sigValid = false;
  try {
    sigValid = await verifyTypedData({
      address: maker,
      domain: getLimitOrderDomain(existing.verifyingContract),
      types: CANCEL_LIMIT_ORDER_TYPES,
      primaryType: "CancelLimitOrder",
      message: {
        orderId,
        maker,
        nonce: BigInt(existing.order.nonce),
      },
      signature: rawSignature as Hex,
    });
  } catch {
    sigValid = false;
  }

  if (!sigValid) {
    return NextResponse.json(
      { error: "Invalid EIP-712 cancellation signature." },
      { status: 401 },
    );
  }

  const updated = store.markCancelled(orderId);
  return NextResponse.json(
    { order: updated },
    { headers: { "Cache-Control": "no-store" } },
  );
}
