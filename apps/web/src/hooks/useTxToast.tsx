"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { usePublicClient } from "wagmi";
import type { Hash, TransactionReceipt } from "viem";
import { explorerTx, type SupportedChainId } from "@/lib/chains";

function ExplorerLink({ chainId, hash }: { chainId: SupportedChainId; hash: Hash }) {
  return (
    <a
      href={explorerTx(chainId, hash)}
      target="_blank"
      rel="noopener noreferrer"
      className="underline text-ink-600 hover:text-ink-500 dark:text-ink-300 dark:hover:text-white"
    >
      View on explorer ↗
    </a>
  );
}

function errorMessage(err: unknown): string {
  const e = err as { shortMessage?: string; message?: string };
  const msg = e?.shortMessage || e?.message || "Transaction failed";
  if (/user rejected|denied/i.test(msg)) return "Transaction rejected in wallet";
  return msg.length > 160 ? msg.slice(0, 160) + "…" : msg;
}

/**
 * Wraps a write call with live toasts: pending (with explorer link) -> confirmed / failed.
 */
export function useTxToast(chainId: SupportedChainId) {
  const client = usePublicClient({ chainId });

  return useCallback(
    async (label: string, send: () => Promise<Hash>): Promise<TransactionReceipt | undefined> => {
      const id = toast.loading(`${label}: confirm in wallet…`);
      let hash: Hash;
      try {
        hash = await send();
      } catch (err) {
        toast.error(errorMessage(err), { id });
        return undefined;
      }
      toast.loading(`${label}: pending…`, { id, description: <ExplorerLink chainId={chainId} hash={hash} /> });
      try {
        const receipt = await client!.waitForTransactionReceipt({ hash, pollingInterval: 500 });
        if (receipt.status === "success") {
          toast.success(`${label}: confirmed`, { id, description: <ExplorerLink chainId={chainId} hash={hash} /> });
        } else {
          toast.error(`${label}: reverted`, { id, description: <ExplorerLink chainId={chainId} hash={hash} /> });
        }
        return receipt;
      } catch (err) {
        toast.error(errorMessage(err), { id, description: <ExplorerLink chainId={chainId} hash={hash} /> });
        return undefined;
      }
    },
    [client, chainId],
  );
}
