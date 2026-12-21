import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  decodeEventLog,
  fallback,
  formatUnits,
  getAddress,
  http,
  toEventSelector,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { inkMainnet } from "@/lib/chains";
import { inkMainnetV4Deployment } from "@/contracts/v4/inkMainnetDeployment";
import { getV4Config } from "@/contracts/v4Config";
import { inktusFactoryAbi } from "@/contracts/v4/InktusFactoryAbi";
import { inktusTaxHookAbi } from "@/contracts/v4/InktusTaxHookAbi";
import { inktusTokenAbi } from "@/contracts/v4/InktusTokenAbi";
import { poolManagerAbi } from "@/contracts/v4/UniswapV4Abis";
import type {
  ProtocolPoolRecord,
  ProtocolQuoteSummary,
  ProtocolStatsResponse,
  ProtocolSwapRecord,
} from "@/lib/protocolStats";

export const dynamic = "force-dynamic";

const CHAIN_ID = 57073 as const;
const BLOCKSCOUT_V1_API = "https://explorer.inkonchain.com/api";
const DEPLOY_BLOCK = BigInt(inkMainnetV4Deployment.deployBlock);
const FACTORY_ADDR = inkMainnetV4Deployment.contracts.InktusFactory.address;
const TAX_HOOK_ADDR = inkMainnetV4Deployment.contracts.InktusTaxHook.address;
const SWAP_ROUTER_ADDR = inkMainnetV4Deployment.contracts.InktusSwapRouter.address;
const POOL_MANAGER_ADDR = inkMainnetV4Deployment.external.poolManager;

// Ink Mainnet RPCs:
// - Official primary (`rpc-gel`) enforces 1,000 blocks/request
// - Official secondary (`rpc-qnd`) supports 10,000 blocks/request
// - PublicNode & Pocket Network support 50,000 blocks/request for fast historical log catch-up
const RPC_PARALLEL = 4;
// Above 450,000 blocks (~5+ days on Ink 1s blocks), prefer Blockscout first and fall back to wide-range RPCs.
const BLOCKSCOUT_FIRST_SPAN = 450_000n;
const RECENT_RECOVERY_SPAN = 45_000n;
const RESPONSE_CACHE_TTL_MS = 15_000;
const PRICE_CACHE_TTL_MS = 60_000;

const SWAP_TOPIC0 = toEventSelector(
  "Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)",
);
const TAX_COLLECTED_TOPIC0 = toEventSelector(
  "TaxCollected(bytes32,address,uint256,uint256,uint256)",
);
const LP_FEES_COLLECTED_TOPIC0 = toEventSelector(
  "LpFeesCollected(bytes32,address,uint256,uint256)",
);

interface RpcEndpointConfig {
  label: string;
  url: string;
  maxLogChunk: bigint;
}

const CUSTOM_ENV_RPC =
  process.env.INK_MAINNET_RPC_URL?.trim() || process.env.NEXT_PUBLIC_INK_MAINNET_RPC_URL?.trim();

const INK_MAINNET_LOG_RPCS: RpcEndpointConfig[] = [
  ...(CUSTOM_ENV_RPC
    ? [{ label: "custom", url: CUSTOM_ENV_RPC, maxLogChunk: 9_500n }]
    : []),
  { label: "publicnode", url: "https://ink-rpc.publicnode.com", maxLogChunk: 45_000n },
  { label: "pocket", url: "https://ink.api.pocket.network", maxLogChunk: 45_000n },
  { label: "ink-qnd", url: inkMainnetV4Deployment.fallbackRpcUrl, maxLogChunk: 9_500n },
  { label: "ink-gel", url: inkMainnetV4Deployment.rpcUrl, maxLogChunk: 950n },
];

const publicClient = createPublicClient({
  chain: inkMainnet,
  transport: fallback(
    [
      ...(CUSTOM_ENV_RPC ? [http(CUSTOM_ENV_RPC, { timeout: 10_000, retryCount: 1 })] : []),
      http(inkMainnetV4Deployment.rpcUrl, { timeout: 10_000, retryCount: 1 }),
      http(inkMainnetV4Deployment.fallbackRpcUrl, { timeout: 10_000, retryCount: 1 }),
      http("https://ink-rpc.publicnode.com", { timeout: 10_000, retryCount: 1 }),
      http("https://ink.api.pocket.network", { timeout: 10_000, retryCount: 1 }),
    ],
    { rank: false },
  ),
});

const logRpcClients = INK_MAINNET_LOG_RPCS.map((cfg) => ({
  ...cfg,
  client: createPublicClient({
    chain: inkMainnet,
    transport: http(cfg.url, { timeout: 12_000, retryCount: 1 }),
  }),
}));

interface PoolMeta {
  token: Address;
  poolId: Hex;
  name: string;
  symbol: string;
  creator: Address;
  quoteCurrency: Address;
  quoteSymbol: string;
  quoteDecimals: number;
  tokenIsCurrency0: boolean;
  taxBps: number;
  lpFee: number;
  launchedAt: number;
}

interface RawSwapEvent {
  key: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  poolId: Hex;
  amount0: bigint;
  amount1: bigint;
  fee: number;
  timestamp: number;
}

interface RawTaxEvent {
  key: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  poolId: Hex;
  quoteCurrency: Address;
  totalTax: bigint;
  creatorShare: bigint;
  platformShare: bigint;
  timestamp: number;
}

interface RawLpFeeCollectedEvent {
  key: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  poolId: Hex;
  amount0: bigint;
  amount1: bigint;
  timestamp: number;
}

interface BlockscoutRawLog {
  address?: string;
  topics?: Array<string | null>;
  data?: string;
  blockNumber?: string;
  timeStamp?: string;
  logIndex?: string;
  transactionHash?: string;
}

interface IncrementalStore {
  indexedToBlock: bigint;
  swapsByKey: Map<string, RawSwapEvent>;
  taxByKey: Map<string, RawTaxEvent>;
  lpFeeByKey: Map<string, RawLpFeeCollectedEvent>;
  blockTimestamps: Map<string, number>;
  lastSource: "rpc" | "blockscout" | "hybrid";
  partial: boolean;
}

const store: IncrementalStore = {
  indexedToBlock: 0n,
  swapsByKey: new Map(),
  taxByKey: new Map(),
  lpFeeByKey: new Map(),
  blockTimestamps: new Map(),
  lastSource: "rpc",
  partial: false,
};

let cachedResponse: { data: ProtocolStatsResponse; at: number } | null = null;
let cachedPrices: { data: Record<string, number | null>; at: number } | null = null;
let inFlightBuild: Promise<ProtocolStatsResponse> | null = null;

function parseHexNum(raw: string | undefined): number {
  if (!raw || raw === "0x") return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function parseHexBigInt(raw: string | undefined): bigint {
  if (!raw || raw === "0x") return 0n;
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

async function fetchRpcLogsChunked<T>(
  fetchRange: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
  fromBlock: bigint,
  toBlock: bigint,
  chunkSize: bigint,
): Promise<T[]> {
  if (toBlock < fromBlock) return [];

  const ranges: Array<[bigint, bigint]> = [];
  for (let start = fromBlock; start <= toBlock; start += chunkSize) {
    const end = start + chunkSize - 1n > toBlock ? toBlock : start + chunkSize - 1n;
    ranges.push([start, end]);
  }

  const fetchOne = async ([from, to]: [bigint, bigint]): Promise<T[]> => {
    try {
      return await fetchRange(from, to);
    } catch (err) {
      if (to - from < 50n) throw err;
      const mid = from + (to - from) / 2n;
      const [a, b] = await Promise.all([fetchOne([from, mid]), fetchOne([mid + 1n, to])]);
      return [...a, ...b];
    }
  };

  const results: T[][] = new Array(ranges.length);
  for (let i = 0; i < ranges.length; i += RPC_PARALLEL) {
    const batch = ranges.slice(i, i + RPC_PARALLEL);
    const out = await Promise.all(batch.map(fetchOne));
    out.forEach((r, idx) => {
      results[i + idx] = r;
    });
  }
  return results.flat();
}

async function resolveRpcBlockTimestamps(blocks: bigint[]): Promise<void> {
  const missing = [...new Set(blocks.map((b) => b.toString()))].filter(
    (b) => !store.blockTimestamps.has(b),
  );
  for (let i = 0; i < missing.length; i += 8) {
    const batch = missing.slice(i, i + 8);
    await Promise.all(
      batch.map(async (bn) => {
        try {
          const blk = await publicClient.getBlock({ blockNumber: BigInt(bn) });
          store.blockTimestamps.set(bn, Number(blk.timestamp));
        } catch {
          store.blockTimestamps.set(bn, Math.floor(Date.now() / 1000));
        }
      }),
    );
  }
}

async function fetchBlockscoutLogsPaginated(params: {
  address: Address;
  fromBlock: bigint;
  toBlock: bigint;
  topic0: Hex;
  topic1?: Hex;
}): Promise<BlockscoutRawLog[]> {
  const collected: BlockscoutRawLog[] = [];
  let cursor = params.fromBlock;

  // Guard pagination loop (up to 15 pages = 15,000 logs per contract/pool)
  for (let page = 0; page < 15 && cursor <= params.toBlock; page++) {
    const qs = new URLSearchParams({
      module: "logs",
      action: "getLogs",
      fromBlock: cursor.toString(),
      toBlock: params.toBlock.toString(),
      address: params.address,
      topic0: params.topic0,
    });
    if (params.topic1) {
      qs.set("topic0_1_opr", "and");
      qs.set("topic1", params.topic1);
    }

    const res = await fetch(`${BLOCKSCOUT_V1_API}?${qs.toString()}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error(`Blockscout HTTP ${res.status}`);

    const json = (await res.json()) as {
      status?: string;
      message?: string;
      result?: BlockscoutRawLog[] | string;
    };

    if (!Array.isArray(json.result)) {
      if (json.status === "0" && /no logs/i.test(json.message ?? "")) break;
      throw new Error(json.message || "Blockscout logs error");
    }

    collected.push(...json.result);
    if (json.result.length < 1_000) break;

    const lastBn = parseHexBigInt(json.result[json.result.length - 1]?.blockNumber);
    if (lastBn <= cursor) break;
    cursor = lastBn + 1n;
  }

  return collected;
}

function cleanTopics(raw: Array<string | null> | undefined): [Hex, ...Hex[]] | null {
  if (!Array.isArray(raw)) return null;
  const filtered = raw.filter((t): t is Hex => typeof t === "string" && t.startsWith("0x"));
  if (filtered.length === 0) return null;
  return filtered as [Hex, ...Hex[]];
}

function ingestBlockscoutTaxLogs(rawLogs: BlockscoutRawLog[]): bigint {
  let maxBlock = 0n;
  for (const log of rawLogs) {
    const topics = cleanTopics(log.topics);
    if (!topics || !log.data || !log.transactionHash) continue;
    try {
      const decoded = decodeEventLog({
        abi: inktusTaxHookAbi,
        eventName: "TaxCollected",
        topics,
        data: log.data as Hex,
      });
      const bn = parseHexBigInt(log.blockNumber);
      const li = parseHexNum(log.logIndex);
      const ts = parseHexNum(log.timeStamp);
      const txHash = log.transactionHash as Hash;
      const key = `${txHash.toLowerCase()}:${li}`;
      if (bn > maxBlock) maxBlock = bn;
      if (ts > 0) store.blockTimestamps.set(bn.toString(), ts);
      store.taxByKey.set(key, {
        key,
        txHash,
        blockNumber: bn,
        logIndex: li,
        poolId: decoded.args.poolId,
        quoteCurrency: getAddress(decoded.args.quoteCurrency),
        totalTax: decoded.args.totalTax,
        creatorShare: decoded.args.creatorShare,
        platformShare: decoded.args.platformShare,
        timestamp: ts,
      });
    } catch {
      // skip non-matching log
    }
  }
  return maxBlock;
}

function ingestBlockscoutLpFeeLogs(rawLogs: BlockscoutRawLog[]): bigint {
  let maxBlock = 0n;
  for (const log of rawLogs) {
    const topics = cleanTopics(log.topics);
    if (!topics || !log.data || !log.transactionHash) continue;
    try {
      const decoded = decodeEventLog({
        abi: inktusFactoryAbi,
        eventName: "LpFeesCollected",
        topics,
        data: log.data as Hex,
      });
      const bn = parseHexBigInt(log.blockNumber);
      const li = parseHexNum(log.logIndex);
      const ts = parseHexNum(log.timeStamp);
      const txHash = log.transactionHash as Hash;
      const key = `${txHash.toLowerCase()}:${li}`;
      if (bn > maxBlock) maxBlock = bn;
      if (ts > 0) store.blockTimestamps.set(bn.toString(), ts);
      store.lpFeeByKey.set(key, {
        key,
        txHash,
        blockNumber: bn,
        logIndex: li,
        poolId: decoded.args.poolId,
        amount0: decoded.args.amount0,
        amount1: decoded.args.amount1,
        timestamp: ts,
      });
    } catch {
      // skip
    }
  }
  return maxBlock;
}

function ingestBlockscoutSwapLogs(rawLogs: BlockscoutRawLog[]): bigint {
  let maxBlock = 0n;
  for (const log of rawLogs) {
    const topics = cleanTopics(log.topics);
    if (!topics || !log.data || !log.transactionHash) continue;
    try {
      const decoded = decodeEventLog({
        abi: poolManagerAbi,
        eventName: "Swap",
        topics,
        data: log.data as Hex,
      });
      const bn = parseHexBigInt(log.blockNumber);
      const li = parseHexNum(log.logIndex);
      const ts = parseHexNum(log.timeStamp);
      const txHash = log.transactionHash as Hash;
      const key = `${txHash.toLowerCase()}:${li}`;
      if (bn > maxBlock) maxBlock = bn;
      if (ts > 0) store.blockTimestamps.set(bn.toString(), ts);
      store.swapsByKey.set(key, {
        key,
        txHash,
        blockNumber: bn,
        logIndex: li,
        poolId: decoded.args.id,
        amount0: decoded.args.amount0,
        amount1: decoded.args.amount1,
        fee: Number(decoded.args.fee ?? 0),
        timestamp: ts,
      });
    } catch {
      // skip
    }
  }
  return maxBlock;
}

async function syncRangeViaSingleRpc(
  rpc: (typeof logRpcClients)[number],
  fromBlock: bigint,
  toBlock: bigint,
  poolIds: Hex[],
): Promise<void> {
  if (toBlock < fromBlock) return;

  const fetchSwaps = async () => {
    const all = [];
    for (let i = 0; i < poolIds.length; i += 40) {
      const batch = poolIds.slice(i, i + 40);
      const logs = await fetchRpcLogsChunked(
        (from, to) =>
          rpc.client.getContractEvents({
            address: POOL_MANAGER_ADDR,
            abi: poolManagerAbi,
            eventName: "Swap",
            args: { id: batch.length === 1 ? batch[0] : batch },
            fromBlock: from,
            toBlock: to,
          }),
        fromBlock,
        toBlock,
        rpc.maxLogChunk,
      );
      all.push(...logs);
    }
    return all;
  };

  const [swapLogs, taxLogs, lpLogs] = await Promise.all([
    poolIds.length > 0 ? fetchSwaps() : Promise.resolve([]),
    fetchRpcLogsChunked(
      (from, to) =>
        rpc.client.getContractEvents({
          address: TAX_HOOK_ADDR,
          abi: inktusTaxHookAbi,
          eventName: "TaxCollected",
          fromBlock: from,
          toBlock: to,
        }),
      fromBlock,
      toBlock,
      rpc.maxLogChunk,
    ),
    fetchRpcLogsChunked(
      (from, to) =>
        rpc.client.getContractEvents({
          address: FACTORY_ADDR,
          abi: inktusFactoryAbi,
          eventName: "LpFeesCollected",
          fromBlock: from,
          toBlock: to,
        }),
      fromBlock,
      toBlock,
      rpc.maxLogChunk,
    ),
  ]);

  const blocksNeeded: bigint[] = [
    ...swapLogs.map((l) => l.blockNumber),
    ...taxLogs.map((l) => l.blockNumber),
    ...lpLogs.map((l) => l.blockNumber),
  ];
  await resolveRpcBlockTimestamps(blocksNeeded);

  for (const l of taxLogs) {
    const key = `${l.transactionHash.toLowerCase()}:${l.logIndex}`;
    store.taxByKey.set(key, {
      key,
      txHash: l.transactionHash,
      blockNumber: l.blockNumber,
      logIndex: l.logIndex,
      poolId: l.args.poolId!,
      quoteCurrency: getAddress(l.args.quoteCurrency!),
      totalTax: l.args.totalTax ?? 0n,
      creatorShare: l.args.creatorShare ?? 0n,
      platformShare: l.args.platformShare ?? 0n,
      timestamp: store.blockTimestamps.get(l.blockNumber.toString()) ?? Math.floor(Date.now() / 1000),
    });
  }

  for (const l of lpLogs) {
    const key = `${l.transactionHash.toLowerCase()}:${l.logIndex}`;
    store.lpFeeByKey.set(key, {
      key,
      txHash: l.transactionHash,
      blockNumber: l.blockNumber,
      logIndex: l.logIndex,
      poolId: l.args.poolId!,
      amount0: l.args.amount0 ?? 0n,
      amount1: l.args.amount1 ?? 0n,
      timestamp: store.blockTimestamps.get(l.blockNumber.toString()) ?? Math.floor(Date.now() / 1000),
    });
  }

  for (const l of swapLogs) {
    const key = `${l.transactionHash.toLowerCase()}:${l.logIndex}`;
    store.swapsByKey.set(key, {
      key,
      txHash: l.transactionHash,
      blockNumber: l.blockNumber,
      logIndex: l.logIndex,
      poolId: l.args.id!,
      amount0: l.args.amount0 ?? 0n,
      amount1: l.args.amount1 ?? 0n,
      fee: Number(l.args.fee ?? 0),
      timestamp: store.blockTimestamps.get(l.blockNumber.toString()) ?? Math.floor(Date.now() / 1000),
    });
  }
}

/**
 * Syncs `[fromBlock, toBlock]` across our Ink Mainnet RPC pool in order of suitability:
 * - For narrow incremental ranges (`<= 9,500` blocks): prefers official Ink RPCs (`ink-qnd` / `ink-gel`) first, then public fallbacks.
 * - For wider historical scans: prefers wide-span fallback RPCs (`publicnode`, `pocket`, `ink-qnd`) to avoid 1,000-block fan-out limits.
 */
async function syncRangeViaRpcFallbackPool(
  fromBlock: bigint,
  toBlock: bigint,
  poolIds: Hex[],
): Promise<void> {
  if (toBlock < fromBlock) return;
  const span = toBlock - fromBlock + 1n;

  // Avoid running 1,000-block RPC over huge historical spans (>15k blocks) where wide-range RPCs excel
  const candidates =
    span <= 9_500n
      ? [
          ...logRpcClients.filter((r) => r.label === "custom" || r.label === "ink-qnd"),
          ...logRpcClients.filter((r) => r.label === "publicnode" || r.label === "pocket"),
          ...logRpcClients.filter((r) => r.label === "ink-gel"),
        ]
      : logRpcClients.filter((r) => r.maxLogChunk >= 9_500n || span <= 15_000n);

  let lastErr: unknown = new Error("No suitable Ink Mainnet RPC available");
  for (const rpc of candidates) {
    try {
      await syncRangeViaSingleRpc(rpc, fromBlock, toBlock, poolIds);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function syncRangeViaBlockscout(
  fromBlock: bigint,
  toBlock: bigint,
  poolIds: Hex[],
): Promise<bigint> {
  const [taxRaw, lpRaw] = await Promise.all([
    fetchBlockscoutLogsPaginated({
      address: TAX_HOOK_ADDR,
      fromBlock,
      toBlock,
      topic0: TAX_COLLECTED_TOPIC0,
    }),
    fetchBlockscoutLogsPaginated({
      address: FACTORY_ADDR,
      fromBlock,
      toBlock,
      topic0: LP_FEES_COLLECTED_TOPIC0,
    }),
  ]);

  let maxSeen = ingestBlockscoutTaxLogs(taxRaw);
  const lpMax = ingestBlockscoutLpFeeLogs(lpRaw);
  if (lpMax > maxSeen) maxSeen = lpMax;

  // Query PoolManager.Swap per poolId in gentle batches of 2 to avoid Blockscout burst rate limits
  for (let i = 0; i < poolIds.length; i += 2) {
    const batch = poolIds.slice(i, i + 2);
    const batchResults = await Promise.all(
      batch.map((pid) =>
        fetchBlockscoutLogsPaginated({
          address: POOL_MANAGER_ADDR,
          fromBlock,
          toBlock,
          topic0: SWAP_TOPIC0,
          topic1: pid,
        }),
      ),
    );
    for (const logs of batchResults) {
      const m = ingestBlockscoutSwapLogs(logs);
      if (m > maxSeen) maxSeen = m;
    }
  }

  return maxSeen;
}

async function fetchLiveQuotePricesUsd(): Promise<Record<string, number | null>> {
  if (cachedPrices && Date.now() - cachedPrices.at < PRICE_CACHE_TTL_MS) {
    return cachedPrices.data;
  }

  const quoteTokens = inkMainnetV4Deployment.quoteTokens;
  const prices: Record<string, number | null> = {};
  for (const addr of Object.values(quoteTokens)) {
    prices[addr.toLowerCase()] = null;
  }

  // Primary: DefiLlama coins API (single call covers ETH + all 3 stables + all 7 Ink wrapped xStocks)
  const llamaKeys = [
    "coingecko:ethereum",
    ...Object.values(quoteTokens)
      .filter((a) => a.toLowerCase() !== zeroAddress)
      .map((a) => `ink:${a}`),
  ];

  try {
    const res = await fetch(`https://coins.llama.fi/prices/current/${llamaKeys.join(",")}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(7_000),
    });
    if (res.ok) {
      const json = (await res.json()) as { coins?: Record<string, { price?: number }> };
      const coins = json.coins ?? {};
      const ethPrice = coins["coingecko:ethereum"]?.price;
      if (typeof ethPrice === "number" && Number.isFinite(ethPrice) && ethPrice > 0) {
        prices[zeroAddress] = ethPrice;
      }
      for (const addr of Object.values(quoteTokens)) {
        const lower = addr.toLowerCase();
        if (lower === zeroAddress) continue;
        const p = coins[`ink:${addr}`]?.price ?? coins[`ink:${lower}`]?.price;
        if (typeof p === "number" && Number.isFinite(p) && p > 0) {
          prices[lower] = p;
        }
      }
    }
  } catch {
    // fallback below
  }

  // Fallback for ETH via Coinbase spot price
  if (prices[zeroAddress] === null) {
    try {
      const res = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot", {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: { amount?: string } };
        const p = Number(json.data?.amount);
        if (Number.isFinite(p) && p > 0) prices[zeroAddress] = p;
      }
    } catch {
      // leave null
    }
  }

  // Secondary fallback via LI.FI Ink tokens endpoint if any asset is still missing
  const missingAny = Object.values(prices).some((v) => v === null);
  if (missingAny) {
    try {
      const res = await fetch(`https://li.quest/v1/tokens?chains=${CHAIN_ID}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(6_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          tokens?: Record<string, Array<{ address?: string; priceUSD?: string }>>;
        };
        for (const t of json.tokens?.[String(CHAIN_ID)] ?? []) {
          const lower = t.address?.toLowerCase();
          if (!lower || !(lower in prices) || prices[lower] !== null) continue;
          const p = Number(t.priceUSD);
          if (Number.isFinite(p) && p > 0) prices[lower] = p;
        }
      }
    } catch {
      // leave unpriced assets as null -> displayed as "N/A"
    }
  }

  cachedPrices = { data: prices, at: Date.now() };
  return prices;
}

async function fetchAuthoritativePools(): Promise<{
  pools: PoolMeta[];
  protocolBaseFeeBps: number;
  defaultLpFee: number;
}> {
  const v4 = getV4Config(CHAIN_ID)!;
  const quoteByAddr = new Map(v4.quoteCurrencies.map((q) => [q.address.toLowerCase(), q]));

  const [lenRes, baseFeeRes, lpFeeRes] = await Promise.all([
    publicClient.readContract({
      address: FACTORY_ADDR,
      abi: inktusFactoryAbi,
      functionName: "allTokensLength",
    }),
    publicClient
      .readContract({
        address: TAX_HOOK_ADDR,
        abi: inktusTaxHookAbi,
        functionName: "protocolBaseFeeBps",
      })
      .catch(() => inkMainnetV4Deployment.defaults.protocolBaseFeeBps),
    publicClient
      .readContract({
        address: FACTORY_ADDR,
        abi: inktusFactoryAbi,
        functionName: "defaultLpFee",
      })
      .catch(() => inkMainnetV4Deployment.defaults.defaultLpFee),
  ]);

  const count = Number(lenRes);
  if (count === 0) {
    return {
      pools: [],
      protocolBaseFeeBps: Number(baseFeeRes),
      defaultLpFee: Number(lpFeeRes),
    };
  }

  const tokenAddrRes = await publicClient.multicall({
    allowFailure: true,
    contracts: Array.from({ length: count }, (_, i) => ({
      address: FACTORY_ADDR,
      abi: inktusFactoryAbi,
      functionName: "allTokens" as const,
      args: [BigInt(i)] as const,
    })),
  });

  const tokenAddrs = tokenAddrRes
    .filter((r): r is { status: "success"; result: Address } => r.status === "success")
    .map((r) => getAddress(r.result));

  if (tokenAddrs.length === 0) {
    return {
      pools: [],
      protocolBaseFeeBps: Number(baseFeeRes),
      defaultLpFee: Number(lpFeeRes),
    };
  }

  const [poolIdRes, poolInfoRes, metaRes] = await Promise.all([
    publicClient.multicall({
      allowFailure: true,
      contracts: tokenAddrs.map((token) => ({
        address: FACTORY_ADDR,
        abi: inktusFactoryAbi,
        functionName: "tokenToPoolId" as const,
        args: [token] as const,
      })),
    }),
    publicClient.multicall({
      allowFailure: true,
      contracts: tokenAddrs.map((token) => ({
        address: FACTORY_ADDR,
        abi: inktusFactoryAbi,
        functionName: "getPoolByToken" as const,
        args: [token] as const,
      })),
    }),
    publicClient.multicall({
      allowFailure: true,
      contracts: tokenAddrs.flatMap((token) => [
        { address: token, abi: inktusTokenAbi, functionName: "name" as const },
        { address: token, abi: inktusTokenAbi, functionName: "symbol" as const },
      ]),
    }),
  ]);

  const poolIds: Hex[] = tokenAddrs.map((_, i) =>
    poolIdRes[i]?.status === "success" ? (poolIdRes[i].result as Hex) : ("0x" as Hex),
  );

  const hookCfgRes = await publicClient.multicall({
    allowFailure: true,
    contracts: poolIds.map((pid) => ({
      address: TAX_HOOK_ADDR,
      abi: inktusTaxHookAbi,
      functionName: "getPoolConfig" as const,
      args: [pid] as const,
    })),
  });

  const pools: PoolMeta[] = [];
  for (let i = 0; i < tokenAddrs.length; i++) {
    const pInfo = poolInfoRes[i];
    const hCfg = hookCfgRes[i];
    const pid = poolIds[i];
    if (pInfo?.status !== "success" || !pid || pid === "0x") continue;

    const launched = pInfo.result;
    const token = tokenAddrs[i];
    const c0 = getAddress(launched.poolKey.currency0);
    const c1 = getAddress(launched.poolKey.currency1);
    const tokenIsCurrency0 = c0.toLowerCase() === token.toLowerCase();
    const quoteCurrency = tokenIsCurrency0 ? c1 : c0;
    const qInfo = quoteByAddr.get(quoteCurrency.toLowerCase());

    const nameRes = metaRes[i * 2];
    const symRes = metaRes[i * 2 + 1];
    const taxBps = hCfg?.status === "success" ? Number(hCfg.result.taxBps ?? 0) : 0;

    pools.push({
      token,
      poolId: pid,
      name: nameRes?.status === "success" ? String(nameRes.result) : "Unknown",
      symbol: symRes?.status === "success" ? String(symRes.result) : "TKN",
      creator: getAddress(launched.creator),
      quoteCurrency,
      quoteSymbol: qInfo?.symbol ?? "QUOTE",
      quoteDecimals: qInfo?.decimals ?? 18,
      tokenIsCurrency0,
      taxBps,
      lpFee: Number(launched.poolKey.fee ?? 0),
      launchedAt: Number(launched.launchedAt ?? 0),
    });
  }

  return {
    pools,
    protocolBaseFeeBps: Number(baseFeeRes),
    defaultLpFee: Number(lpFeeRes),
  };
}

function toHuman(amount: bigint, decimals: number): number {
  const n = Number(formatUnits(amount, decimals));
  return Number.isFinite(n) ? n : 0;
}

async function computeProtocolStats(): Promise<ProtocolStatsResponse> {
  const v4 = getV4Config(CHAIN_ID)!;

  const [latestBlock, poolState, pricesUsd] = await Promise.all([
    publicClient.getBlockNumber(),
    fetchAuthoritativePools(),
    fetchLiveQuotePricesUsd(),
  ]);

  const { pools, protocolBaseFeeBps, defaultLpFee } = poolState;
  const poolIds = pools.map((p) => p.poolId);

  const scanFrom =
    store.indexedToBlock > 0n && !store.partial ? store.indexedToBlock + 1n : DEPLOY_BLOCK;

  if (scanFrom <= latestBlock) {
    const span = latestBlock - scanFrom + 1n;
    store.partial = false;

    if (span <= BLOCKSCOUT_FIRST_SPAN) {
      // Primary path: resilient Ink Mainnet RPC fallback pool (wide-range PublicNode/Pocket + official Ink RPCs)
      try {
        await syncRangeViaRpcFallbackPool(scanFrom, latestBlock, poolIds);
        store.indexedToBlock = latestBlock;
        store.lastSource = store.lastSource === "blockscout" ? "hybrid" : "rpc";
      } catch {
        // Fallback path: Ink Blockscout logs API
        try {
          await syncRangeViaBlockscout(scanFrom, latestBlock, poolIds);
          store.indexedToBlock = latestBlock;
          store.lastSource = "blockscout";
        } catch {
          // Last resort: scan recent window via RPC fallback pool and mark partial
          try {
            const recentFrom =
              latestBlock > RECENT_RECOVERY_SPAN ? latestBlock - RECENT_RECOVERY_SPAN + 1n : scanFrom;
            await syncRangeViaRpcFallbackPool(recentFrom, latestBlock, poolIds);
            store.indexedToBlock = latestBlock;
            store.lastSource = "rpc";
            store.partial = recentFrom > scanFrom;
          } catch {
            store.partial = true;
          }
        }
      }
    } else {
      // Multi-day historical cold start: Blockscout backfill + RPC head top-off, with wide-range RPC fallback if Blockscout hiccups
      try {
        const bsMaxBlock = await syncRangeViaBlockscout(scanFrom, latestBlock, poolIds);
        const topOffFrom =
          bsMaxBlock > scanFrom ? bsMaxBlock + 1n : latestBlock > 500n ? latestBlock - 500n : scanFrom;
        if (topOffFrom <= latestBlock && latestBlock - topOffFrom <= RECENT_RECOVERY_SPAN) {
          try {
            await syncRangeViaRpcFallbackPool(topOffFrom, latestBlock, poolIds);
            store.lastSource = "hybrid";
          } catch {
            store.lastSource = "blockscout";
          }
        } else {
          store.lastSource = "blockscout";
        }
        store.indexedToBlock = latestBlock;
      } catch {
        // Fallback: try full sync via wide-range RPC pool before resorting to partial window
        try {
          await syncRangeViaRpcFallbackPool(scanFrom, latestBlock, poolIds);
          store.indexedToBlock = latestBlock;
          store.lastSource = "rpc";
        } catch {
          try {
            const recentFrom =
              latestBlock > RECENT_RECOVERY_SPAN ? latestBlock - RECENT_RECOVERY_SPAN + 1n : scanFrom;
            await syncRangeViaRpcFallbackPool(recentFrom, latestBlock, poolIds);
            store.indexedToBlock = latestBlock;
            store.lastSource = "rpc";
            store.partial = recentFrom > scanFrom;
          } catch {
            store.partial = true;
          }
        }
      }
    }
  }

  // Pair Swap events with TaxCollected events cleanly in chronological order
  const poolById = new Map<string, PoolMeta>();
  for (const p of pools) poolById.set(p.poolId.toLowerCase(), p);

  const sortedTax = [...store.taxByKey.values()].sort((a, b) =>
    a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber),
  );
  const taxQueues = new Map<string, RawTaxEvent[]>();
  for (const t of sortedTax) {
    const qKey = `${t.txHash.toLowerCase()}:${t.poolId.toLowerCase()}`;
    const arr = taxQueues.get(qKey) ?? [];
    arr.push(t);
    taxQueues.set(qKey, arr);
  }

  const sortedSwaps = [...store.swapsByKey.values()].sort((a, b) =>
    a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber),
  );

  // Track explicitly collected LP fees per pool (when LP fee tier > 0 and collectLpFees was called)
  const collectedLpByPool = new Map<string, bigint>();
  for (const lp of store.lpFeeByKey.values()) {
    const pool = poolById.get(lp.poolId.toLowerCase());
    if (!pool) continue;
    const qAmt = pool.tokenIsCurrency0 ? lp.amount1 : lp.amount0;
    const pid = lp.poolId.toLowerCase();
    collectedLpByPool.set(pid, (collectedLpByPool.get(pid) ?? 0n) + qAmt);
  }

  const swapRecords: ProtocolSwapRecord[] = [];
  for (const sw of sortedSwaps) {
    const pool = poolById.get(sw.poolId.toLowerCase());
    if (!pool) continue;

    const quoteDelta = pool.tokenIsCurrency0 ? sw.amount1 : sw.amount0;
    const isBuy = quoteDelta < 0n;
    const rawQuote = quoteDelta < 0n ? -quoteDelta : quoteDelta;

    const qKey = `${sw.txHash.toLowerCase()}:${sw.poolId.toLowerCase()}`;
    const queue = taxQueues.get(qKey);
    const matchedTax = queue && queue.length > 0 ? queue.shift() : undefined;

    const totalTaxRaw = matchedTax?.totalTax ?? 0n;
    const platformRaw = matchedTax?.platformShare ?? 0n;
    const creatorRaw = matchedTax?.creatorShare ?? 0n;

    // Gross quote volume: on Buy, beforeSwap took tax prior to pool swap; on Sell, pool output rawQuote before afterSwap tax.
    const grossQuoteRaw = isBuy ? rawQuote + totalTaxRaw : rawQuote;
    const lpFeeRaw = sw.fee > 0 ? (rawQuote * BigInt(sw.fee)) / 1_000_000n : 0n;

    const volQuote = toHuman(grossQuoteRaw, pool.quoteDecimals);
    const lpFeeQuote = toHuman(lpFeeRaw, pool.quoteDecimals);
    const hookFeeQuote = toHuman(totalTaxRaw, pool.quoteDecimals);
    const platformQuote = toHuman(platformRaw, pool.quoteDecimals);
    const creatorQuote = toHuman(creatorRaw, pool.quoteDecimals);

    const price = pricesUsd[pool.quoteCurrency.toLowerCase()] ?? null;

    swapRecords.push({
      id: sw.key,
      txHash: sw.txHash,
      block: Number(sw.blockNumber),
      ts: sw.timestamp,
      poolId: pool.poolId,
      token: pool.token,
      quoteCurrency: pool.quoteCurrency,
      quoteSymbol: pool.quoteSymbol,
      isBuy,
      volumeQuote: volQuote,
      volumeUsd: price !== null ? volQuote * price : null,
      lpFeeQuote,
      lpFeeUsd: price !== null ? lpFeeQuote * price : null,
      hookFeeQuote,
      platformQuote,
      platformUsd: price !== null ? platformQuote * price : null,
      creatorQuote,
      creatorUsd: price !== null ? creatorQuote * price : null,
    });
  }

  // Aggregate per-pool and per-quote stats
  const poolAgg = new Map<string, ProtocolPoolRecord>();
  for (const p of pools) {
    const price = pricesUsd[p.quoteCurrency.toLowerCase()] ?? null;
    poolAgg.set(p.poolId.toLowerCase(), {
      token: p.token,
      poolId: p.poolId,
      name: p.name,
      symbol: p.symbol,
      creator: p.creator,
      quoteCurrency: p.quoteCurrency,
      quoteSymbol: p.quoteSymbol,
      quoteDecimals: p.quoteDecimals,
      taxBps: p.taxBps,
      lpFee: p.lpFee,
      launchedAt: p.launchedAt,
      swapCount: 0,
      buyCount: 0,
      sellCount: 0,
      volumeQuote: 0,
      volumeUsd: price !== null ? 0 : null,
      lpFeesQuote: 0,
      lpFeesUsd: price !== null ? 0 : null,
      platformQuote: 0,
      platformUsd: price !== null ? 0 : null,
      creatorQuote: 0,
      creatorUsd: price !== null ? 0 : null,
    });
  }

  const quoteAgg = new Map<string, ProtocolQuoteSummary>();
  for (const q of v4.quoteCurrencies) {
    const lower = q.address.toLowerCase();
    const price = pricesUsd[lower] ?? null;
    quoteAgg.set(lower, {
      address: q.address,
      symbol: q.symbol,
      name: q.name,
      decimals: q.decimals,
      isNative: q.isNative,
      logo: q.logo,
      logoPadded: q.logoPadded,
      priceUsd: price,
      poolCount: 0,
      tradedPoolCount: 0,
      swapCount: 0,
      buyCount: 0,
      sellCount: 0,
      volumeQuote: 0,
      volumeUsd: price !== null ? 0 : null,
      lpFeesQuote: 0,
      lpFeesUsd: price !== null ? 0 : null,
      platformQuote: 0,
      platformUsd: price !== null ? 0 : null,
      creatorQuote: 0,
      creatorUsd: price !== null ? 0 : null,
    });
  }

  for (const p of pools) {
    const qa = quoteAgg.get(p.quoteCurrency.toLowerCase());
    if (qa) qa.poolCount += 1;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const cutoff24h = nowSec - 86_400;

  let allVolUsd = 0;
  let allBuyVolUsd = 0;
  let allSellVolUsd = 0;
  let allLpFeesUsd = 0;
  let allHookFeesUsd = 0;
  let allPlatformUsd = 0;
  let allCreatorUsd = 0;
  let allBuys = 0;
  let allSells = 0;
  let anyUnpricedSwap = false;

  let h24Swaps = 0;
  let h24Buys = 0;
  let h24Sells = 0;
  let h24VolUsd = 0;
  let h24LpUsd = 0;
  let h24HookUsd = 0;
  let h24PlatformUsd = 0;
  let h24CreatorUsd = 0;
  let any24hUnpriced = false;
  const h24ActivePools = new Set<string>();

  for (const s of swapRecords) {
    const pa = poolAgg.get(s.poolId.toLowerCase());
    const qa = quoteAgg.get(s.quoteCurrency.toLowerCase());

    if (pa) {
      pa.swapCount += 1;
      if (s.isBuy) pa.buyCount += 1;
      else pa.sellCount += 1;
      pa.volumeQuote += s.volumeQuote;
      pa.lpFeesQuote += s.lpFeeQuote;
      pa.platformQuote += s.platformQuote;
      pa.creatorQuote += s.creatorQuote;
      if (s.volumeUsd !== null && pa.volumeUsd !== null) pa.volumeUsd += s.volumeUsd;
      if (s.lpFeeUsd !== null && pa.lpFeesUsd !== null) pa.lpFeesUsd += s.lpFeeUsd;
      if (s.platformUsd !== null && pa.platformUsd !== null) pa.platformUsd += s.platformUsd;
      if (s.creatorUsd !== null && pa.creatorUsd !== null) pa.creatorUsd += s.creatorUsd;
    }

    if (qa) {
      qa.swapCount += 1;
      if (s.isBuy) qa.buyCount += 1;
      else qa.sellCount += 1;
      qa.volumeQuote += s.volumeQuote;
      qa.lpFeesQuote += s.lpFeeQuote;
      qa.platformQuote += s.platformQuote;
      qa.creatorQuote += s.creatorQuote;
      if (s.volumeUsd !== null && qa.volumeUsd !== null) qa.volumeUsd += s.volumeUsd;
      if (s.lpFeeUsd !== null && qa.lpFeesUsd !== null) qa.lpFeesUsd += s.lpFeeUsd;
      if (s.platformUsd !== null && qa.platformUsd !== null) qa.platformUsd += s.platformUsd;
      if (s.creatorUsd !== null && qa.creatorUsd !== null) qa.creatorUsd += s.creatorUsd;
    }

    if (s.isBuy) allBuys += 1;
    else allSells += 1;

    if (s.volumeUsd !== null) {
      allVolUsd += s.volumeUsd;
      if (s.isBuy) allBuyVolUsd += s.volumeUsd;
      else allSellVolUsd += s.volumeUsd;
      allLpFeesUsd += s.lpFeeUsd ?? 0;
      allPlatformUsd += s.platformUsd ?? 0;
      allCreatorUsd += s.creatorUsd ?? 0;
      allHookFeesUsd += (s.platformUsd ?? 0) + (s.creatorUsd ?? 0);
    } else {
      anyUnpricedSwap = true;
    }

    if (s.ts >= cutoff24h) {
      h24Swaps += 1;
      if (s.isBuy) h24Buys += 1;
      else h24Sells += 1;
      h24ActivePools.add(s.poolId.toLowerCase());
      if (s.volumeUsd !== null) {
        h24VolUsd += s.volumeUsd;
        h24LpUsd += s.lpFeeUsd ?? 0;
        h24PlatformUsd += s.platformUsd ?? 0;
        h24CreatorUsd += s.creatorUsd ?? 0;
        h24HookUsd += (s.platformUsd ?? 0) + (s.creatorUsd ?? 0);
      } else {
        any24hUnpriced = true;
      }
    }
  }

  // Reconcile explicitly claimed LP fees (if any exceed per-swap estimates) & count traded pools per quote
  for (const p of pools) {
    const pid = p.poolId.toLowerCase();
    const pa = poolAgg.get(pid);
    const collectedRaw = collectedLpByPool.get(pid) ?? 0n;
    if (pa && collectedRaw > 0n) {
      const collectedQuote = toHuman(collectedRaw, p.quoteDecimals);
      if (collectedQuote > pa.lpFeesQuote) {
        const diff = collectedQuote - pa.lpFeesQuote;
        pa.lpFeesQuote = collectedQuote;
        const price = pricesUsd[p.quoteCurrency.toLowerCase()] ?? null;
        if (price !== null) {
          const diffUsd = diff * price;
          if (pa.lpFeesUsd !== null) pa.lpFeesUsd += diffUsd;
          const qa = quoteAgg.get(p.quoteCurrency.toLowerCase());
          if (qa) {
            qa.lpFeesQuote += diff;
            if (qa.lpFeesUsd !== null) qa.lpFeesUsd += diffUsd;
          }
          allLpFeesUsd += diffUsd;
        }
      }
    }
  }

  const poolList = [...poolAgg.values()].sort(
    (a, b) => (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0) || b.swapCount - a.swapCount,
  );
  for (const p of poolList) {
    if (p.swapCount > 0) {
      const qa = quoteAgg.get(p.quoteCurrency.toLowerCase());
      if (qa) qa.tradedPoolCount += 1;
    }
  }

  const uniqueCreators = new Set(pools.map((p) => p.creator.toLowerCase())).size;
  const tradedPools = poolList.filter((p) => p.swapCount > 0).length;

  const hasValidAllUsd = !anyUnpricedSwap || allVolUsd > 0;
  const hasValid24hUsd = !any24hUnpriced || h24VolUsd > 0;

  return {
    meta: {
      chainId: CHAIN_ID,
      networkName: "Ink Mainnet",
      latestBlock: Number(latestBlock),
      deployBlock: Number(DEPLOY_BLOCK),
      updatedAt: Date.now(),
      dataSource: store.lastSource,
      partial: store.partial,
      protocolBaseFeeBps,
      defaultLpFee,
      factory: FACTORY_ADDR,
      taxHook: TAX_HOOK_ADDR,
      swapRouter: SWAP_ROUTER_ADDR,
    },
    pricesUsd,
    allTime: {
      tokensLaunched: pools.length,
      uniqueCreators,
      totalSwaps: swapRecords.length,
      tradedPools,
      buyCount: allBuys,
      sellCount: allSells,
      buyVolumeUsd: hasValidAllUsd ? allBuyVolUsd : null,
      sellVolumeUsd: hasValidAllUsd ? allSellVolUsd : null,
      volumeUsd: hasValidAllUsd ? allVolUsd : null,
      lpFeesUsd: hasValidAllUsd ? allLpFeesUsd : null,
      hookFeesUsd: hasValidAllUsd ? allHookFeesUsd : null,
      platformEarningsUsd: hasValidAllUsd ? allPlatformUsd : null,
      creatorEarningsUsd: hasValidAllUsd ? allCreatorUsd : null,
    },
    last24h: {
      swaps: h24Swaps,
      buyCount: h24Buys,
      sellCount: h24Sells,
      volumeUsd: hasValid24hUsd ? h24VolUsd : null,
      lpFeesUsd: hasValid24hUsd ? h24LpUsd : null,
      hookFeesUsd: hasValid24hUsd ? h24HookUsd : null,
      platformEarningsUsd: hasValid24hUsd ? h24PlatformUsd : null,
      creatorEarningsUsd: hasValid24hUsd ? h24CreatorUsd : null,
      activePools: h24ActivePools.size,
    },
    quotes: [...quoteAgg.values()],
    pools: poolList,
    swaps: swapRecords,
  };
}

export async function GET(req: NextRequest) {
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";

  if (!forceRefresh && cachedResponse && Date.now() - cachedResponse.at < RESPONSE_CACHE_TTL_MS) {
    return NextResponse.json(cachedResponse.data, {
      headers: {
        "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60",
      },
    });
  }

  try {
    if (!inFlightBuild) {
      inFlightBuild = computeProtocolStats().finally(() => {
        inFlightBuild = null;
      });
    }
    const data = await inFlightBuild;
    cachedResponse = { data, at: Date.now() };

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": forceRefresh
          ? "no-store"
          : "public, s-maxage=15, stale-while-revalidate=60",
      },
    });
  } catch (err) {
    // Serve stale snapshot if available so the dashboard never crashes on transient RPC hiccups
    if (cachedResponse) {
      return NextResponse.json(
        {
          ...cachedResponse.data,
          meta: { ...cachedResponse.data.meta, partial: true },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const msg = err instanceof Error ? err.message : "Failed to load protocol stats";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
