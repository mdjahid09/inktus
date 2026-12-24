import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";

export interface WalletTxItem {
  hash: string;
  method: string;
  from: string;
  to: string | null;
  valueWei: string;
  feeWei: string;
  timestamp: number; // unix seconds
  status: "ok" | "error" | "pending";
}

export interface WalletExternalToken {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  balanceRaw: string;
}

export interface WalletTelemetry {
  address: string;
  chainId: 763373 | 57073;
  updatedAt: number;
  coinBalanceWei: string | null;
  transactionsCount: number;
  tokenTransfersCount: number;
  gasUsageTotal: string;
  tokens: WalletExternalToken[];
  recentTxs: WalletTxItem[];
  partial: boolean;
}

const EXPLORER_API: Record<763373 | 57073, string> = {
  763373: "https://explorer-sepolia.inkonchain.com/api/v2",
  57073: "https://explorer.inkonchain.com/api/v2",
};

const CACHE_TTL_MS = 6_000;
const MAX_CACHE_ENTRIES = 250;
const cache = new Map<string, { data: WalletTelemetry; at: number }>();

function pruneCache() {
  if (cache.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of cache) {
    if (now - v.at >= CACHE_TTL_MS) cache.delete(k);
  }
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
    else break;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7_000),
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as T;
}

export async function GET(req: NextRequest) {
  const defaultChain = Number(process.env.NEXT_PUBLIC_DEFAULT_CHAIN_ID) === 763373 ? 763373 : 57073;
  const rawAddr = req.nextUrl.searchParams.get("address") ?? "";
  const rawChain = Number(req.nextUrl.searchParams.get("chainId") ?? String(defaultChain));
  const force = req.nextUrl.searchParams.get("refresh") === "1";

  if (!isAddress(rawAddr)) {
    return NextResponse.json({ error: "Invalid wallet address" }, { status: 400 });
  }
  const chainId: 763373 | 57073 = rawChain === 57073 ? 57073 : 763373;
  const address = getAddress(rawAddr);
  const key = `${chainId}:${address.toLowerCase()}`;

  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json(hit.data, { headers: { "Cache-Control": "no-store" } });
  }

  const base = EXPLORER_API[chainId];
  const [addrRes, cntRes, tokRes, txRes] = await Promise.allSettled([
    fetchJson<{ coin_balance?: string | null }>(`${base}/addresses/${address}`),
    fetchJson<{
      transactions_count?: string | number;
      token_transfers_count?: string | number;
      gas_usage_count?: string | number;
    }>(`${base}/addresses/${address}/counters`),
    fetchJson<
      Array<{
        value?: string;
        token?: { address_hash?: string; address?: string; name?: string; symbol?: string; decimals?: string | number };
      }>
    >(`${base}/addresses/${address}/token-balances`),
    fetchJson<{
      items?: Array<{
        hash?: string;
        method?: string | null;
        from?: { hash?: string };
        to?: { hash?: string } | null;
        value?: string;
        fee?: { value?: string };
        timestamp?: string;
        status?: string;
        tx_types?: string[];
      }>;
    }>(`${base}/addresses/${address}/transactions`),
  ]);

  let partial = false;
  const coinBalanceWei =
    addrRes.status === "fulfilled" && typeof addrRes.value?.coin_balance === "string"
      ? addrRes.value.coin_balance
      : (partial = true, null);

  let transactionsCount = 0;
  let tokenTransfersCount = 0;
  let gasUsageTotal = "0";
  if (cntRes.status === "fulfilled" && cntRes.value) {
    transactionsCount = Number(cntRes.value.transactions_count ?? 0) || 0;
    tokenTransfersCount = Number(cntRes.value.token_transfers_count ?? 0) || 0;
    gasUsageTotal = String(cntRes.value.gas_usage_count ?? "0");
  } else {
    partial = true;
  }

  const tokens: WalletExternalToken[] = [];
  if (tokRes.status === "fulfilled" && Array.isArray(tokRes.value)) {
    for (const item of tokRes.value) {
      const addr = item.token?.address_hash || item.token?.address;
      if (!addr || !item.value || item.value === "0") continue;
      tokens.push({
        address: addr,
        name: item.token?.name || "Token",
        symbol: item.token?.symbol || "ERC20",
        decimals: Number(item.token?.decimals ?? 18) || 18,
        balanceRaw: item.value,
      });
    }
  } else {
    partial = true;
  }

  const recentTxs: WalletTxItem[] = [];
  if (txRes.status === "fulfilled" && Array.isArray(txRes.value?.items)) {
    for (const tx of txRes.value.items.slice(0, 25)) {
      if (!tx.hash) continue;
      const tsMs = tx.timestamp ? Date.parse(tx.timestamp) : NaN;
      const fallbackLabel = tx.tx_types?.includes("contract_creation")
        ? "Deploy"
        : tx.tx_types?.includes("coin_transfer")
          ? "Transfer"
          : "Contract Call";
      recentTxs.push({
        hash: tx.hash,
        method: tx.method || fallbackLabel,
        from: tx.from?.hash || address,
        to: tx.to?.hash ?? null,
        valueWei: tx.value || "0",
        feeWei: tx.fee?.value || "0",
        timestamp: Number.isFinite(tsMs) ? Math.floor(tsMs / 1000) : Math.floor(Date.now() / 1000),
        status: tx.status === "ok" ? "ok" : tx.status === "error" ? "error" : "pending",
      });
    }
  } else {
    partial = true;
  }

  const payload: WalletTelemetry = {
    address,
    chainId,
    updatedAt: Date.now(),
    coinBalanceWei,
    transactionsCount,
    tokenTransfersCount,
    gasUsageTotal,
    tokens,
    recentTxs,
    partial,
  };

  pruneCache();
  cache.set(key, { data: payload, at: Date.now() });
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
