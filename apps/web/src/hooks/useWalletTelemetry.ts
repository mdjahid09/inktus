"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import type { WalletTelemetry } from "@/app/api/wallet/route";
import type { SupportedChainId } from "@/lib/chains";

/**
 * Streams real-time wallet counters, external ERC-20 holdings, and recent Ink transactions
 * via the server-side Blockscout v2 proxy (/api/wallet).
 */
export function useWalletTelemetry(address: Address | undefined, chainId: SupportedChainId) {
  return useQuery<WalletTelemetry>({
    queryKey: ["wallet-telemetry", chainId, address?.toLowerCase() ?? ""],
    enabled: !!address,
    staleTime: 3_000,
    refetchInterval: 4_000,
    retry: 1,
    queryFn: async () => {
      const res = await fetch(`/api/wallet?address=${address}&chainId=${chainId}`, {
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`Wallet telemetry error (${res.status})`);
      return (await res.json()) as WalletTelemetry;
    },
  });
}
