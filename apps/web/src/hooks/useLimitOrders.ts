"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAccount, useSignTypedData, useSwitchChain } from "wagmi";
import type { Address } from "viem";
import {
  CANCEL_LIMIT_ORDER_TYPES,
  getLimitExecutorAddress,
  getLimitOrderDomain,
  LIMIT_ORDER_CHAIN_ID,
  LIMIT_ORDER_TYPES,
  serializeLimitOrder,
  type LimitOrderMessage,
  type LimitOrderMetadata,
  type StoredLimitOrder,
} from "@/lib/limitOrders";

interface LimitOrdersListResponse {
  orders: StoredLimitOrder[];
  verifyingContract: Address;
}

export function limitOrdersQueryKey(maker?: Address) {
  return ["limit-orders", maker?.toLowerCase() ?? "disconnected"] as const;
}

/** Fetch open, filled, expired, and cancelled limit orders for the connected wallet. */
export function useMakerLimitOrders(maker?: Address) {
  return useQuery<StoredLimitOrder[]>({
    queryKey: limitOrdersQueryKey(maker),
    enabled: Boolean(maker),
    staleTime: 8_000,
    refetchInterval: 15_000,
    queryFn: async ({ signal }) => {
      if (!maker) return [];
      const res = await fetch(`/api/limit-orders?maker=${encodeURIComponent(maker)}`, {
        cache: "no-store",
        signal,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || "Failed to load limit orders.");
      }
      const data = (await res.json()) as LimitOrdersListResponse;
      return data.orders ?? [];
    },
  });
}

/** Sign an EIP-712 `LimitOrder` intent and submit it to `POST /api/limit-orders`. */
export function useCreateLimitOrder() {
  const queryClient = useQueryClient();
  const { chainId: walletChainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { signTypedDataAsync } = useSignTypedData();

  return useMutation({
    mutationFn: async (params: {
      order: LimitOrderMessage;
      meta: LimitOrderMetadata;
    }): Promise<StoredLimitOrder> => {
      if (walletChainId !== LIMIT_ORDER_CHAIN_ID) {
        await switchChainAsync({ chainId: LIMIT_ORDER_CHAIN_ID });
      }

      const verifyingContract = getLimitExecutorAddress();
      const domain = getLimitOrderDomain(verifyingContract);

      const signature = await signTypedDataAsync({
        domain,
        types: LIMIT_ORDER_TYPES,
        primaryType: "LimitOrder",
        message: params.order,
      });

      const res = await fetch("/api/limit-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order: serializeLimitOrder(params.order),
          signature,
          verifyingContract,
          meta: params.meta,
        }),
      });

      const body = (await res.json().catch(() => null)) as
        | { order?: StoredLimitOrder; error?: string }
        | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error || "Failed to store signed limit order.");
      }

      return body.order;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({
        queryKey: limitOrdersQueryKey(created.order.maker),
      });
      toast.success(
        `Limit order signed (${created.meta.tokenInSymbol} → ${created.meta.tokenOutSymbol})`,
      );
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Failed to sign limit order.";
      if (msg.toLowerCase().includes("user rejected") || msg.toLowerCase().includes("rejected")) {
        toast.info("Limit order signature cancelled.");
      } else {
        toast.error(msg);
      }
    },
  });
}

/** Signature-verified soft cancel via `POST /api/limit-orders/[id]/cancel`. */
export function useCancelLimitOrder() {
  const queryClient = useQueryClient();
  const { chainId: walletChainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { signTypedDataAsync } = useSignTypedData();

  return useMutation({
    mutationFn: async (order: StoredLimitOrder): Promise<StoredLimitOrder> => {
      if (walletChainId !== LIMIT_ORDER_CHAIN_ID) {
        await switchChainAsync({ chainId: LIMIT_ORDER_CHAIN_ID });
      }

      const signature = await signTypedDataAsync({
        domain: getLimitOrderDomain(order.verifyingContract),
        types: CANCEL_LIMIT_ORDER_TYPES,
        primaryType: "CancelLimitOrder",
        message: {
          orderId: order.id,
          maker: order.order.maker,
          nonce: BigInt(order.order.nonce),
        },
      });

      const res = await fetch(`/api/limit-orders/${encodeURIComponent(order.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maker: order.order.maker,
          signature,
        }),
      });

      const body = (await res.json().catch(() => null)) as
        | { order?: StoredLimitOrder; error?: string }
        | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error || "Failed to cancel limit order.");
      }

      return body.order;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({
        queryKey: limitOrdersQueryKey(updated.order.maker),
      });
      toast.success("Limit order cancelled.");
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Failed to cancel limit order.";
      if (msg.toLowerCase().includes("user rejected") || msg.toLowerCase().includes("rejected")) {
        toast.info("Cancel signature rejected.");
      } else {
        toast.error(msg);
      }
    },
  });
}
