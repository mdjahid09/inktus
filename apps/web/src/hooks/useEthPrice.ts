"use client";

import { useQuery } from "@tanstack/react-query";
import { BRAND } from "@/config/brand";

/** Fetch live ETH/USD spot price (Coinbase primary, DefiLlama fallback); returns null if unreachable. */
export function useLiveEthPrice(): number | null {
  const { data } = useQuery<number | null>({
    queryKey: ["eth-usd-price-live"],
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 0,
    queryFn: async () => {
      try {
        const res = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot", {
          signal: AbortSignal.timeout(5_000),
        });
        if (res.ok) {
          const json = (await res.json()) as { data?: { amount?: string } };
          const parsed = Number(json.data?.amount);
          if (Number.isFinite(parsed) && parsed > 0) return parsed;
        }
      } catch {
        // try secondary live price source
      }
      try {
        const res = await fetch("https://coins.llama.fi/prices/current/coingecko:ethereum", {
          signal: AbortSignal.timeout(5_000),
        });
        if (res.ok) {
          const json = (await res.json()) as { coins?: { "coingecko:ethereum"?: { price?: number } } };
          const parsed = Number(json.coins?.["coingecko:ethereum"]?.price);
          if (Number.isFinite(parsed) && parsed > 0) return parsed;
        }
      } catch {
        // offline
      }
      return null;
    },
  });
  return data ?? null;
}

/** Lightweight ETH/USD reference price with instant fallback so portfolio USD values never stall. */
export function useEthPrice() {
  const live = useLiveEthPrice();
  return live ?? BRAND.fallbackEthUsd;
}
