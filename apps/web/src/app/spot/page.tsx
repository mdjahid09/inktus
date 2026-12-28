"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { toast } from "sonner";
import {
  useAccount,
  useBalance,
  useReadContract,
  useReadContracts,
  useSendTransaction,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import {
  formatUnits,
  getAddress,
  isAddress,
  parseAbi,
  parseEther,
  parseUnits,
  zeroAddress,
  type Address,
  type Hash,
} from "viem";
import { ChainIcon } from "@/components/ChainIcon";
import { OpenLimitOrdersStrip } from "@/components/OpenLimitOrdersStrip";
import { PairLogo } from "@/components/PairLogo";
import { useLiveMarkets } from "@/components/LiveMarketProvider";
import { InkDexChart } from "@/components/InkDexChart";
import { InkDiscoverView, VerifiedCheckBadge } from "@/components/InkDiscoverView";
import {
  SpotMarketExplorerModal,
  SpotSourceBadge,
  SpotVenueBadge,
} from "@/components/SpotMarketExplorerModal";
import type { DexChartTimeframe, DexPoolTelemetryResponse } from "@/app/api/dex-pool/route";
import { inktusSwapRouterAbi } from "@/contracts/v4/InktusSwapRouterAbi";
import { inkMainnetV4Deployment } from "@/contracts/v4/inkMainnetDeployment";
import { getV4Config } from "@/contracts/v4Config";
import { useActiveChain } from "@/hooks/useActiveChain";
import { useDebounce } from "@/hooks/useDebounce";
import { useDexTokens } from "@/hooks/useDexTokens";
import { useCreateLimitOrder } from "@/hooks/useLimitOrders";
import { useTokens } from "@/hooks/useTokens";
import { useTxToast } from "@/hooks/useTxToast";
import { useV4Quote } from "@/hooks/useV4Quote";
import { explorerTx, inkMainnet, type WagmiChainId } from "@/lib/chains";
import {
  dexPairToSpotMarket,
  lookupInkTokenByAddress,
  lookupToSpotMarket,
  type ExtendedSpotMarket,
  type TokenLookupResult,
} from "@/lib/dexTokens";
import {
  buildUniswapSwapUrl,
  CROSS_CHAIN_OPTIONS,
  ExternalSwapFetchError,
  fetchExternalSwapQuote,
  formatBridgeEta,
  formatUsdString,
  getCrossChainOption,
  LIFI_DIAMOND_INK,
  type CrossChainId,
  type ExternalSwapQuote,
} from "@/lib/externalSwap";
import {
  applyRelativePricePct,
  computeImpliedPrice,
  computeMinAmountOutFromTargetPrice,
  DEFAULT_LIMIT_FEE_BPS,
  evaluateLimitPairTrust,
  formatEditablePrice,
  generateLimitOrderNonce,
  getLimitExecutorAddress,
  INK_WETH_ADDRESS,
  isLimitExecutorConfigured,
  LIMIT_ORDER_CHAIN_ID,
  LIMIT_ORDER_EXPIRY_PRESETS,
  LIMIT_ORDER_RELATIVE_PRESETS,
  MIN_RECOMMENDED_LIMIT_ORDER_USD,
  type LimitExpiryPresetId,
} from "@/lib/limitOrders";
import { formatSmall, shortAddress } from "@/lib/format";
import { isOfficialToken } from "@/lib/officialTokens";
import { fmtCompactUsd, fmtPrice } from "@/lib/showcaseMarkets";
import { isStableQuoteSymbol } from "@/lib/v4";

const SPOT_CHAIN_ID = inkMainnet.id; // Ink Mainnet (57073)
const SLIPPAGE_PRESETS = [50, 100, 300] as const; // bps: 0.5%, 1%, 3%
const BPS = 10_000n;
const ETH_GAS_BUFFER = parseEther("0.0002");

const USDC_INK = inkMainnetV4Deployment.quoteTokens.USDC;
const USDT0_INK = inkMainnetV4Deployment.quoteTokens.USDT0;
const USDG_INK = inkMainnetV4Deployment.quoteTokens.USDG;
const WETH_INK = inkMainnetV4Deployment.external.weth9;

const EMPTY_CORE_ADDR_MAP: Record<string, Address> = {};

const KNOWN_DECIMALS_BY_ADDRESS: Record<string, number> = {
  [zeroAddress]: 18,
  [WETH_INK.toLowerCase()]: 18,
  [USDC_INK.toLowerCase()]: 6,
  [USDT0_INK.toLowerCase()]: 6,
  [USDG_INK.toLowerCase()]: 6,
};

const CORE_TRACKED_ERC20S: Address[] = [
  USDC_INK,
  USDT0_INK,
  USDG_INK,
  WETH_INK,
];

const PLACEHOLDER_INK_MARKET: ExtendedSpotMarket = {
  id: "ink-loading",
  pair: "WETH / USDC",
  base: "WETH",
  quote: "USDC",
  priceKey: "ETH",
  name: "Ink Mainnet",
  category: "Crypto",
  logo: "/pairs/eth.png",
  logoPadded: true,
  price: null,
  change24h: null,
  high24h: null,
  low24h: null,
  volume24hUsd: null,
  tickSize: 0.1,
  priceDecimals: 2,
  sizeDecimals: 4,
  seed: 101,
  isExternalDex: true,
  hasDexPool: true,
};

const erc20Abi = parseAbi([
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

interface SpotTokenDescriptor {
  address: Address;
  symbol: string;
  decimals: number;
  decimalsReady: boolean;
  isNative: boolean;
}

interface SpotFillRecord {
  id: string;
  pair: string;
  side: "buy" | "sell";
  payText: string;
  receiveText: string;
  routeLabel: string;
  txHash: Hash;
  chainId: WagmiChainId;
  time: string;
}

function safeParseUnits(value: string, decimals: number): bigint | undefined {
  const clean = value.trim();
  if (!clean) return 0n;
  try {
    return parseUnits(clean, decimals);
  } catch {
    return undefined;
  }
}

function formatTokenBalance(raw: bigint | undefined, decimals: number, maxFraction = 4): string {
  if (raw === undefined) return "—";
  if (raw === 0n) return "0";
  const n = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(n) || n === 0) return "0";
  if (n >= 10_000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: maxFraction });
  return formatSmall(n, maxFraction);
}

function formatExactInput(raw: bigint, decimals: number): string {
  if (raw <= 0n) return "";
  const str = formatUnits(raw, decimals);
  if (!str.includes(".")) return str;
  const [whole, frac] = str.split(".");
  const cappedFrac = frac.slice(0, Math.min(decimals, 8)).replace(/0+$/, "");
  return cappedFrac ? `${whole}.${cappedFrac}` : whole;
}

function formatUsdSmart(price: number | null | undefined, priceDecimals = 4): string {
  if (price === null || price === undefined || !Number.isFinite(price) || price <= 0) return "—";
  if (price < 0.001) return `$${formatSmall(price, 4)}`;
  return `$${fmtPrice(price, priceDecimals)}`;
}

function formatAgeLabel(iso?: string): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function readSelectedTokenFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const sp = new URLSearchParams(window.location.search);
  const raw = sp.get("token") ?? sp.get("market");
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export default function SpotPage() {
  const [selectedTokenParam, setSelectedTokenParam] = useState<string | null>(null);
  const [urlHydrated, setUrlHydrated] = useState(false);
  const [marketId, setMarketId] = useState<string>("");
  const [deepLinkLookupPending, setDeepLinkLookupPending] = useState(false);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [timeframe, setTimeframe] = useState<DexChartTimeframe>("15m");
  const [bottomTab, setBottomTab] = useState<"trades" | "positions" | "token">("trades");
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [payChainId, setPayChainId] = useState<CrossChainId>(SPOT_CHAIN_ID);
  const [payTokenAddrOverride, setPayTokenAddrOverride] = useState<Address | null>(null);
  const [amountInput, setAmountInput] = useState<string>("");
  const [limitTargetPrice, setLimitTargetPrice] = useState<string>("");
  const [limitExpiryPreset, setLimitExpiryPreset] = useState<LimitExpiryPresetId>("7d");
  const [slippageBps, setSlippageBps] = useState<number>(100); // 1.0%
  const [stepLabel, setStepLabel] = useState<string | null>(null);
  const [history, setHistory] = useState<SpotFillRecord[]>([]);
  const [customSpotMarkets, setCustomSpotMarkets] = useState<ExtendedSpotMarket[]>([]);

  const fetchedDeepLinksRef = useRef<Set<string>>(new Set());

  const { address, isConnected, chainId: walletChainId } = useAccount();
  const activeChain = useActiveChain();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync, isPending: isSwitchingNetwork } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const createLimitOrder = useCreateLimitOrder();

  const isLimitOrder = orderType === "limit";
  const limitExecutor = getLimitExecutorAddress();
  const limitExecutorReady = isLimitExecutorConfigured();

  const effectivePayChainId: CrossChainId =
    !isLimitOrder && side === "buy" ? payChainId : SPOT_CHAIN_ID;
  const isCrossChainBuy = !isLimitOrder && side === "buy" && payChainId !== SPOT_CHAIN_ID;
  const limitNeedsInkSource = isLimitOrder && side === "buy" && payChainId !== SPOT_CHAIN_ID;
  const activePayChain = useMemo(
    () => getCrossChainOption(effectivePayChainId) ?? CROSS_CHAIN_OPTIONS[0],
    [effectivePayChainId],
  );
  const runTx = useTxToast(effectivePayChainId);

  const v4MainnetConfig = useMemo(() => getV4Config(SPOT_CHAIN_ID), []);
  const { tokens: v4Tokens, refetch: refetchV4Tokens } = useTokens();

  const wrongRequiredNetwork = isConnected && walletChainId !== effectivePayChainId;

  const { getLivePrice } = useLiveMarkets();
  const {
    pairs: dexPairs,
    isLive: dexIsLive,
    isLoading: dexLoading,
    isFetching: dexFetching,
    source: dexSource,
    refetch: refetchDex,
  } = useDexTokens();

  const dexSpotMarkets = useMemo<ExtendedSpotMarket[]>(
    () =>
      dexPairs.map((pair) => {
        const mapped = dexPairToSpotMarket(pair);
        if (pair.source === "fallback") {
          const live = getLivePrice(pair.baseSymbol);
          if (live) {
            return {
              ...mapped,
              price: live.price,
              change24h: live.change24h,
            };
          }
        }
        return mapped;
      }),
    [dexPairs, getLivePrice],
  );

  // Strictly Ink Mainnet (57073) graduated DEX pools + pasted Ink contract lookups
  const allMarkets = useMemo<ExtendedSpotMarket[]>(() => {
    const seenIds = new Set<string>();
    const seenBaseAddrs = new Set<string>();
    const out: ExtendedSpotMarket[] = [];
    const combined: ExtendedSpotMarket[] = [...dexSpotMarkets, ...customSpotMarkets];
    for (const m of combined) {
      const baseAddr = m.dexPair?.baseAddress?.toLowerCase();
      if (seenIds.has(m.id)) continue;
      if (m.id.startsWith("custom-") && baseAddr && seenBaseAddrs.has(baseAddr)) continue;
      seenIds.add(m.id);
      if (baseAddr) seenBaseAddrs.add(baseAddr);
      out.push(m);
    }
    return out;
  }, [dexSpotMarkets, customSpotMarkets]);

  // Read initial `?token=0x...` (or legacy `?market=...`) and stay synced with browser Back/Forward
  useEffect(() => {
    setSelectedTokenParam(readSelectedTokenFromUrl());
    setUrlHydrated(true);
    const onPopState = () => {
      setSelectedTokenParam(readSelectedTokenFromUrl());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const findMarketByQuery = useCallback(
    (query: string): ExtendedSpotMarket | undefined => {
      const key = query.trim().toLowerCase();
      if (!key) return undefined;
      return allMarkets.find(
        (m) =>
          m.dexPair?.baseAddress.toLowerCase() === key ||
          m.dexPair?.pairAddress.toLowerCase() === key ||
          m.id.toLowerCase() === key ||
          m.pair.toLowerCase() === key ||
          m.base.toLowerCase() === key,
      );
    },
    [allMarkets],
  );

  // Resolve URL `?token=0x...` against live Ink markets (or auto-lookup on-chain if not yet listed)
  useEffect(() => {
    if (!urlHydrated || !selectedTokenParam) {
      setDeepLinkLookupPending(false);
      return;
    }

    const found = findMarketByQuery(selectedTokenParam);
    if (found) {
      setMarketId(found.id);
      setDeepLinkLookupPending(false);
      return;
    }

    if (dexLoading) return;

    const clean = selectedTokenParam.trim();
    if (isAddress(clean)) {
      const low = clean.toLowerCase();
      if (fetchedDeepLinksRef.current.has(low)) return;
      fetchedDeepLinksRef.current.add(low);

      const controller = new AbortController();
      setDeepLinkLookupPending(true);
      void lookupInkTokenByAddress(clean, controller.signal).then((res) => {
        if (controller.signal.aborted) return;
        setDeepLinkLookupPending(false);
        if (res.token) {
          const imported = lookupToSpotMarket(res.token);
          setCustomSpotMarkets((prev) =>
            prev.some((m) => m.id === imported.id) ? prev : [imported, ...prev],
          );
          setMarketId(imported.id);
        }
      });
      return () => controller.abort();
    }

    // Legacy symbol/slug deep-link that did not match any Ink market -> fall back to top Ink market
    if (allMarkets.length > 0) {
      setMarketId(allMarkets[0].id);
    }
  }, [urlHydrated, selectedTokenParam, findMarketByQuery, dexLoading, allMarkets]);

  const openTokenTerminal = useCallback((target: ExtendedSpotMarket) => {
    const tokenKey =
      target.dexPair?.baseAddress && isAddress(target.dexPair.baseAddress)
        ? getAddress(target.dexPair.baseAddress)
        : target.id;
    setMarketId(target.id);
    setSelectedTokenParam(tokenKey);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", `/spot?token=${encodeURIComponent(tokenKey)}`);
    }
  }, []);

  const returnToDiscover = useCallback(() => {
    setSelectedTokenParam(null);
    setPairMenuOpen(false);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", "/spot");
    }
  }, []);

  const market: ExtendedSpotMarket = useMemo(
    () =>
      allMarkets.find((m) => m.id === marketId) ??
      (selectedTokenParam ? findMarketByQuery(selectedTokenParam) : undefined) ??
      allMarkets[0] ??
      PLACEHOLDER_INK_MARKET,
    [allMarkets, marketId, selectedTokenParam, findMarketByQuery],
  );

  // Clear amount when switching market or Buy/Sell side so quote/base inputs never mix
  useEffect(() => {
    setAmountInput("");
    setLimitTargetPrice("");
  }, [market.id, side]);

  useEffect(() => {
    setPayTokenAddrOverride(null);
  }, [market.id]);

  const handleImportSpotLookup = useCallback(
    (lookup: TokenLookupResult) => {
      const imported = lookupToSpotMarket(lookup);
      setCustomSpotMarkets((prev) =>
        prev.some((m) => m.id === imported.id) ? prev : [imported, ...prev],
      );
      openTokenTerminal(imported);
    },
    [openTokenTerminal],
  );

  // Resolve raw base & quote contract addresses on Ink Mainnet (57073) for the active market
  const marketAddresses = useMemo<{ baseAddress: Address | null; quoteAddress: Address | null }>(() => {
    if (market.dexPair) {
      const baseAddr = isAddress(market.dexPair.baseAddress) ? getAddress(market.dexPair.baseAddress) : null;
      const quoteAddr = isAddress(market.dexPair.quoteAddress) ? getAddress(market.dexPair.quoteAddress) : null;
      return { baseAddress: baseAddr, quoteAddress: quoteAddr };
    }
    return { baseAddress: null, quoteAddress: null };
  }, [market]);

  // Deduplicated list of non-native ERC-20 addresses to read on-chain decimals & wallet balances on Ink Mainnet
  const erc20AddressesToRead = useMemo<Address[]>(() => {
    const seen = new Set<string>();
    const out: Address[] = [];
    const add = (addr: Address | null | undefined) => {
      if (!addr) return;
      const low = addr.toLowerCase();
      if (low === zeroAddress || seen.has(low)) return;
      seen.add(low);
      out.push(getAddress(addr));
    };
    for (const core of CORE_TRACKED_ERC20S) add(core);
    add(marketAddresses.baseAddress);
    add(marketAddresses.quoteAddress);
    return out;
  }, [marketAddresses.baseAddress, marketAddresses.quoteAddress]);

  // Real native ETH balance on Ink Mainnet (57073)
  const { data: ethBalanceData, refetch: refetchEthBalance } = useBalance({
    address,
    chainId: SPOT_CHAIN_ID,
    query: { enabled: !!address, refetchInterval: 6_000 },
  });

  // Real on-chain ERC-20 decimals (immutable -> infinite staleTime)
  const { data: decimalResults } = useReadContracts({
    contracts: erc20AddressesToRead.map((tokenAddr) => ({
      address: tokenAddr,
      abi: erc20Abi,
      functionName: "decimals" as const,
      chainId: SPOT_CHAIN_ID,
    })),
    query: { enabled: erc20AddressesToRead.length > 0, staleTime: Infinity },
  });

  // Real connected wallet ERC-20 balances on Ink Mainnet (57073)
  const { data: balanceResults, refetch: refetchErc20Balances } = useReadContracts({
    contracts: address
      ? erc20AddressesToRead.map((tokenAddr) => ({
          address: tokenAddr,
          abi: erc20Abi,
          functionName: "balanceOf" as const,
          args: [address] as const,
          chainId: SPOT_CHAIN_ID,
        }))
      : [],
    query: { enabled: !!address && erc20AddressesToRead.length > 0, refetchInterval: 6_000 },
  });

  const decimalsByAddr = useMemo(() => {
    const map = new Map<string, number>();
    for (const [k, v] of Object.entries(KNOWN_DECIMALS_BY_ADDRESS)) {
      map.set(k, v);
    }
    for (const m of customSpotMarkets) {
      if (m.dexPair?.baseAddress && typeof m.dexPair.baseDecimals === "number") {
        map.set(m.dexPair.baseAddress.toLowerCase(), m.dexPair.baseDecimals);
      }
    }
    erc20AddressesToRead.forEach((addr, idx) => {
      const res = decimalResults?.[idx];
      if (res?.status === "success" && typeof res.result === "number" && Number.isInteger(res.result)) {
        map.set(addr.toLowerCase(), res.result);
      }
    });
    return map;
  }, [customSpotMarkets, erc20AddressesToRead, decimalResults]);

  const balanceByAddr = useMemo(() => {
    const map = new Map<string, bigint>();
    if (ethBalanceData) {
      map.set(zeroAddress, ethBalanceData.value);
    }
    erc20AddressesToRead.forEach((addr, idx) => {
      const res = balanceResults?.[idx];
      if (res?.status === "success" && typeof res.result === "bigint") {
        map.set(addr.toLowerCase(), res.result);
      }
    });
    return map;
  }, [ethBalanceData, erc20AddressesToRead, balanceResults]);

  const resolveTokenDescriptor = useCallback(
    (addr: Address | null, symbol: string): SpotTokenDescriptor | null => {
      if (!addr) return null;
      const low = addr.toLowerCase();
      const isNative = low === zeroAddress;
      const dec = isNative ? 18 : decimalsByAddr.get(low);
      return {
        address: addr,
        symbol,
        decimals: dec ?? 18,
        decimalsReady: isNative || dec !== undefined,
        isNative,
      };
    },
    [decimalsByAddr],
  );

  const baseToken = useMemo(
    () => resolveTokenDescriptor(marketAddresses.baseAddress, market.base),
    [resolveTokenDescriptor, marketAddresses.baseAddress, market.base],
  );
  const quoteToken = useMemo(
    () => resolveTokenDescriptor(marketAddresses.quoteAddress, market.quote),
    [resolveTokenDescriptor, marketAddresses.quoteAddress, market.quote],
  );

  // Payment token pills available for the active `payChainId` when buying
  const buyPaymentOptions = useMemo<SpotTokenDescriptor[]>(() => {
    if (payChainId !== SPOT_CHAIN_ID) {
      const chainOpt = getCrossChainOption(payChainId) ?? CROSS_CHAIN_OPTIONS[1];
      return chainOpt.tokens.map((t) => ({
        address: t.address,
        symbol: t.symbol,
        decimals: t.decimals,
        decimalsReady: true,
        isNative: t.isNative,
      }));
    }
    const baseLow = baseToken?.address.toLowerCase();
    const seen = new Set<string>();
    const out: SpotTokenDescriptor[] = [];
    const pushIfValid = (tok: SpotTokenDescriptor | null | undefined) => {
      if (!tok) return;
      const low = tok.address.toLowerCase();
      if (low === baseLow || seen.has(low)) return;
      seen.add(low);
      out.push(tok);
    };
    pushIfValid(quoteToken);
    for (const t of CROSS_CHAIN_OPTIONS[0].tokens) {
      pushIfValid({
        address: t.address,
        symbol: t.symbol,
        decimals: t.decimals,
        decimalsReady: true,
        isNative: t.isNative,
      });
    }
    return out;
  }, [payChainId, quoteToken, baseToken]);

  const selectedBuyPayToken = useMemo<SpotTokenDescriptor | null>(() => {
    if (payTokenAddrOverride) {
      const match = buyPaymentOptions.find(
        (t) => t.address.toLowerCase() === payTokenAddrOverride.toLowerCase(),
      );
      if (match) return match;
    }
    if (payChainId === SPOT_CHAIN_ID) {
      return quoteToken ?? buyPaymentOptions[0] ?? null;
    }
    return buyPaymentOptions[0] ?? null;
  }, [payTokenAddrOverride, buyPaymentOptions, payChainId, quoteToken]);

  const payToken = side === "buy" ? selectedBuyPayToken : baseToken;
  const receiveToken = side === "buy" ? baseToken : quoteToken;
  const decimalsReady = Boolean(payToken?.decimalsReady && receiveToken?.decimalsReady);

  // In Limit mode on Ink (57073), native ETH maps to ERC-20 WETH so keeper execution can pull via ERC-20 allowance
  const limitPayToken = useMemo<SpotTokenDescriptor | null>(() => {
    if (!isLimitOrder) return payToken;
    if (side === "sell") return baseToken;
    const candidate =
      payChainId === SPOT_CHAIN_ID
        ? selectedBuyPayToken ?? quoteToken
        : quoteToken;
    if (!candidate) return null;
    if (candidate.isNative) {
      return {
        address: INK_WETH_ADDRESS,
        symbol: "WETH",
        decimals: 18,
        decimalsReady: true,
        isNative: false,
      };
    }
    return candidate;
  }, [isLimitOrder, payToken, side, baseToken, payChainId, selectedBuyPayToken, quoteToken]);

  const limitReceiveToken = useMemo<SpotTokenDescriptor | null>(() => {
    if (!isLimitOrder) return receiveToken;
    if (side === "buy") return baseToken;
    if (!quoteToken) return null;
    if (quoteToken.isNative) {
      return {
        address: INK_WETH_ADDRESS,
        symbol: "WETH",
        decimals: 18,
        decimalsReady: true,
        isNative: false,
      };
    }
    return quoteToken;
  }, [isLimitOrder, receiveToken, side, baseToken, quoteToken]);

  const activeOrderPayToken = isLimitOrder ? limitPayToken : payToken;
  const activeOrderReceiveToken = isLimitOrder ? limitReceiveToken : receiveToken;
  const activeOrderDecimalsReady = Boolean(
    activeOrderPayToken?.decimalsReady && activeOrderReceiveToken?.decimalsReady,
  );
  const limitPriceDirection = side === "buy" ? ("inPerOut" as const) : ("outPerIn" as const);
  const limitQuoteDescriptor = side === "buy" ? limitPayToken : limitReceiveToken;

  // Match against live Ink Mainnet Inktus v4 pools if the active pair was launched on InktusFactory
  const matchedV4Token = useMemo(() => {
    if (!v4MainnetConfig || activeChain.chainId !== SPOT_CHAIN_ID || !baseToken || !quoteToken) {
      return undefined;
    }
    const bLow = baseToken.address.toLowerCase();
    const qLow = quoteToken.address.toLowerCase();
    return v4Tokens.find(
      (t) => t.token.toLowerCase() === bLow && t.quoteCurrency.toLowerCase() === qLow,
    );
  }, [v4MainnetConfig, activeChain.chainId, v4Tokens, baseToken, quoteToken]);

  const payingWithPoolQuoteOnInk = Boolean(
    !isCrossChainBuy &&
      payToken &&
      quoteToken &&
      payToken.address.toLowerCase() === quoteToken.address.toLowerCase(),
  );
  const isV4Route = Boolean(
    matchedV4Token && v4MainnetConfig && (side === "sell" || payingWithPoolQuoteOnInk),
  );
  const isUngraduatedMarket = market.hasDexPool === false;
  const activeSpender: Address | undefined = isLimitOrder
    ? limitExecutorReady
      ? limitExecutor
      : undefined
    : isCrossChainBuy
      ? activePayChain.diamond
      : isV4Route
        ? v4MainnetConfig?.swapRouter
        : LIFI_DIAMOND_INK;
  const quoteScope: "quote" | "dex" = isCrossChainBuy || market.isExternalDex ? "dex" : "quote";

  // Live source-chain balances when buying from a non-Ink chain (ETH, Base, Arbitrum, Optimism)
  const { data: crossChainNativeBal, refetch: refetchCrossNativeBal } = useBalance({
    address,
    chainId: effectivePayChainId,
    query: {
      enabled: !!address && isCrossChainBuy && Boolean(payToken?.isNative),
      refetchInterval: 8_000,
    },
  });

  const { data: crossChainErc20Bal, refetch: refetchCrossErc20Bal } = useReadContract({
    address: isCrossChainBuy && payToken && !payToken.isNative ? payToken.address : undefined,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: effectivePayChainId,
    query: {
      enabled: !!address && isCrossChainBuy && !!payToken && !payToken.isNative,
      refetchInterval: 8_000,
    },
  });

  const payBalance = isCrossChainBuy
    ? payToken?.isNative
      ? crossChainNativeBal?.value
      : crossChainErc20Bal
    : activeOrderPayToken
      ? balanceByAddr.get(activeOrderPayToken.address.toLowerCase())
      : undefined;

  // Real ERC-20 allowance for active input token & spender (`InktusSwapRouter`, `LiFiDiamond`, or `LimitExecutor`)
  const { data: payAllowance, refetch: refetchPayAllowance } = useReadContract({
    address: activeOrderPayToken && !activeOrderPayToken.isNative ? activeOrderPayToken.address : undefined,
    abi: erc20Abi,
    functionName: "allowance",
    args: address && activeSpender ? [address, activeSpender] : undefined,
    chainId: effectivePayChainId,
    query: {
      enabled: !!address && !!activeOrderPayToken && !activeOrderPayToken.isNative && !!activeSpender,
      refetchInterval: 5_000,
    },
  });

  // Exact-input raw amount & debounced live on-chain quote
  const amountInRaw = useMemo(
    () =>
      activeOrderPayToken?.decimalsReady
        ? safeParseUnits(amountInput, activeOrderPayToken.decimals)
        : undefined,
    [amountInput, activeOrderPayToken],
  );
  const debouncedIn = useDebounce(amountInRaw ?? 0n, 240);
  const inputStale = debouncedIn !== (amountInRaw ?? 0n);

  const v4ZeroForOne = matchedV4Token
    ? side === "buy"
      ? !matchedV4Token.tokenIsCurrency0
      : matchedV4Token.tokenIsCurrency0
    : false;

  const v4Quote = useV4Quote({
    chainId: SPOT_CHAIN_ID,
    quoter: v4MainnetConfig?.quoter,
    poolKey: matchedV4Token?.poolKey,
    zeroForOne: v4ZeroForOne,
    amountIn: debouncedIn,
    enabled:
      orderType === "market" && !isUngraduatedMarket && isV4Route && decimalsReady && debouncedIn > 0n,
  });

  const lifiQuoteQuery = useQuery<ExternalSwapQuote, ExternalSwapFetchError>({
    queryKey: [
      "spot-lifi-quote",
      effectivePayChainId,
      SPOT_CHAIN_ID,
      payToken?.address.toLowerCase() ?? "",
      receiveToken?.address.toLowerCase() ?? "",
      debouncedIn.toString(),
      slippageBps,
      address?.toLowerCase() ?? "preview",
      quoteScope,
    ],
    enabled:
      orderType === "market" &&
      !isUngraduatedMarket &&
      !isV4Route &&
      !!payToken &&
      !!receiveToken &&
      (isCrossChainBuy || payToken.address.toLowerCase() !== receiveToken.address.toLowerCase()) &&
      decimalsReady &&
      debouncedIn > 0n,
    queryFn: ({ signal }) =>
      fetchExternalSwapQuote(
        {
          chainId: SPOT_CHAIN_ID,
          fromChainId: effectivePayChainId,
          toChainId: SPOT_CHAIN_ID,
          fromToken: payToken!.address,
          toToken: receiveToken!.address,
          fromAmount: debouncedIn,
          slippageBps,
          fromAddress: address,
          scope: quoteScope,
        },
        signal,
      ),
    staleTime: 6_000,
    refetchInterval: 12_000,
    retry: 0,
  });

  const quotedOutRaw = useMemo<bigint | undefined>(() => {
    if (debouncedIn <= 0n || !receiveToken?.decimalsReady) return undefined;
    if (isV4Route) return v4Quote.data?.amountOut;
    if (lifiQuoteQuery.isError || !lifiQuoteQuery.data) return undefined;
    try {
      return BigInt(lifiQuoteQuery.data.toAmount);
    } catch {
      return undefined;
    }
  }, [debouncedIn, receiveToken, isV4Route, v4Quote.data, lifiQuoteQuery.isError, lifiQuoteQuery.data]);

  const minOutRaw = useMemo<bigint>(() => {
    if (quotedOutRaw === undefined || quotedOutRaw <= 0n) return 0n;
    if (!isV4Route && lifiQuoteQuery.data && !lifiQuoteQuery.isError) {
      try {
        return BigInt(lifiQuoteQuery.data.toAmountMin);
      } catch {
        // fall through to bps calculation
      }
    }
    return (quotedOutRaw * (BPS - BigInt(slippageBps))) / BPS;
  }, [quotedOutRaw, isV4Route, lifiQuoteQuery.data, lifiQuoteQuery.isError, slippageBps]);

  const isQuoting =
    orderType === "market" &&
    debouncedIn > 0n &&
    (inputStale || (isV4Route ? v4Quote.isFetching : lifiQuoteQuery.isFetching));

  const quoteErrorMsg = useMemo<string | null>(() => {
    if (orderType !== "market" || debouncedIn <= 0n || inputStale) return null;
    if (isV4Route && v4Quote.error) {
      const err = v4Quote.error as { shortMessage?: string; message?: string };
      return err.shortMessage || err.message || "Unable to quote Uniswap v4 pool.";
    }
    if (!isV4Route && lifiQuoteQuery.isError) {
      return lifiQuoteQuery.error.message || "No route found for this amount.";
    }
    return null;
  }, [orderType, debouncedIn, inputStale, isV4Route, v4Quote.error, lifiQuoteQuery.isError, lifiQuoteQuery.error]);

  const needsApproval = Boolean(
    isConnected &&
      !wrongRequiredNetwork &&
      activeOrderPayToken &&
      !activeOrderPayToken.isNative &&
      (!isLimitOrder || limitExecutorReady) &&
      amountInRaw !== undefined &&
      amountInRaw > 0n &&
      (payAllowance ?? 0n) < amountInRaw,
  );

  // Reference market price in `limitQuoteDescriptor` units per 1 `market.base` for Limit mode quick-relative pills
  const limitRefPrice = useMemo<number | null>(() => {
    if (
      debouncedIn > 0n &&
      quotedOutRaw !== undefined &&
      quotedOutRaw > 0n &&
      activeOrderPayToken?.decimalsReady &&
      activeOrderReceiveToken?.decimalsReady
    ) {
      const implied = computeImpliedPrice({
        amountIn: debouncedIn,
        amountOut: quotedOutRaw,
        tokenInDecimals: activeOrderPayToken.decimals,
        tokenOutDecimals: activeOrderReceiveToken.decimals,
        priceDirection: limitPriceDirection,
      });
      if (implied !== null) return implied;
    }

    if (market.price !== null && market.price > 0 && limitQuoteDescriptor) {
      const sym = limitQuoteDescriptor.symbol.toUpperCase();
      let quoteUsd: number | null = null;
      if (isStableQuoteSymbol(sym)) {
        quoteUsd = 1;
      } else if (sym === "ETH" || sym === "WETH") {
        quoteUsd = getLivePrice("ETH")?.price ?? null;
      } else {
        quoteUsd = getLivePrice(sym)?.price ?? null;
      }
      if (quoteUsd !== null && quoteUsd > 0) {
        return market.price / quoteUsd;
      }
    }
    return null;
  }, [
    debouncedIn,
    quotedOutRaw,
    activeOrderPayToken,
    activeOrderReceiveToken,
    limitPriceDirection,
    market.price,
    limitQuoteDescriptor,
    getLivePrice,
  ]);

  useEffect(() => {
    if (!isLimitOrder) return;
    if (!limitTargetPrice && limitRefPrice !== null) {
      setLimitTargetPrice(formatEditablePrice(limitRefPrice));
    }
  }, [isLimitOrder, limitTargetPrice, limitRefPrice]);

  const limitMinAmountOut = useMemo(
    () =>
      isLimitOrder &&
      activeOrderPayToken?.decimalsReady &&
      activeOrderReceiveToken?.decimalsReady &&
      amountInRaw &&
      amountInRaw > 0n
        ? computeMinAmountOutFromTargetPrice({
            amountIn: amountInRaw,
            tokenInDecimals: activeOrderPayToken.decimals,
            tokenOutDecimals: activeOrderReceiveToken.decimals,
            targetPrice: limitTargetPrice,
            priceDirection: limitPriceDirection,
          })
        : undefined,
    [
      isLimitOrder,
      activeOrderPayToken,
      activeOrderReceiveToken,
      amountInRaw,
      limitTargetPrice,
      limitPriceDirection,
    ],
  );

  const limitTrust = useMemo(
    () => evaluateLimitPairTrust(limitPayToken?.address, limitReceiveToken?.address),
    [limitPayToken?.address, limitReceiveToken?.address],
  );

  const limitEstimatedUsd = useMemo<number | null>(() => {
    if (!isLimitOrder || !amountInRaw || amountInRaw <= 0n || !activeOrderPayToken?.decimalsReady) {
      return null;
    }
    const humanIn = Number(formatUnits(amountInRaw, activeOrderPayToken.decimals));
    if (!Number.isFinite(humanIn) || humanIn <= 0) return null;
    if (side === "sell") {
      return market.price !== null && market.price > 0 ? humanIn * market.price : null;
    }
    const sym = activeOrderPayToken.symbol.toUpperCase();
    if (isStableQuoteSymbol(sym)) return humanIn;
    if (sym === "ETH" || sym === "WETH") {
      const ethUsd = getLivePrice("ETH")?.price ?? null;
      return ethUsd !== null ? humanIn * ethUsd : null;
    }
    return null;
  }, [isLimitOrder, amountInRaw, activeOrderPayToken, side, market.price, getLivePrice]);

  const limitBelowMinUsd =
    limitEstimatedUsd !== null &&
    limitEstimatedUsd > 0 &&
    limitEstimatedUsd < MIN_RECOMMENDED_LIMIT_ORDER_USD;

  const insufficientBalance = Boolean(
    isConnected &&
      payBalance !== undefined &&
      amountInRaw !== undefined &&
      amountInRaw > 0n &&
      amountInRaw > payBalance,
  );

  const refreshWalletState = useCallback(() => {
    void refetchEthBalance();
    void refetchErc20Balances();
    void refetchCrossNativeBal();
    void refetchCrossErc20Bal();
    void refetchPayAllowance();
    if (isV4Route) void refetchV4Tokens();
  }, [
    refetchEthBalance,
    refetchErc20Balances,
    refetchCrossNativeBal,
    refetchCrossErc20Bal,
    refetchPayAllowance,
    isV4Route,
    refetchV4Tokens,
  ]);

  // Live Ink Mainnet pool OHLCV candles & recent on-chain trades from GeckoTerminal (`/api/dex-pool`)
  const activePoolId =
    selectedTokenParam && !isUngraduatedMarket && market.dexPair?.pairAddress
      ? market.dexPair.pairAddress
      : null;
  const activeBaseTokenAddr =
    selectedTokenParam && !isUngraduatedMarket && baseToken && !baseToken.isNative
      ? baseToken.address
      : null;
  const canQueryPoolTelemetry = Boolean(activePoolId || activeBaseTokenAddr);

  const poolTelemetryQuery = useQuery<DexPoolTelemetryResponse>({
    queryKey: [
      "ink-dex-pool-telemetry",
      activePoolId?.toLowerCase() ?? "",
      activeBaseTokenAddr?.toLowerCase() ?? "",
      timeframe,
    ],
    enabled: canQueryPoolTelemetry,
    queryFn: async ({ signal }) => {
      const qs = new URLSearchParams({ tf: timeframe });
      if (activePoolId) qs.set("pool", activePoolId);
      if (activeBaseTokenAddr) qs.set("token", activeBaseTokenAddr);
      const res = await fetch(`/api/dex-pool?${qs.toString()}`, {
        cache: "no-store",
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as DexPoolTelemetryResponse;
    },
    staleTime: 25_000,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data?.status === "rate_limited") {
        return ((data.retryAfterSec ?? 18) + 2) * 1000;
      }
      return 35_000;
    },
    refetchOnWindowFocus: false,
    retry: 0,
  });

  // Live on-chain ERC-20 totalSupply() for the active token (never fabricated)
  const { data: baseTotalSupplyRaw } = useReadContract({
    address: baseToken && !baseToken.isNative ? baseToken.address : undefined,
    abi: erc20Abi,
    functionName: "totalSupply",
    chainId: SPOT_CHAIN_ID,
    query: {
      enabled: Boolean(selectedTokenParam && baseToken && !baseToken.isNative),
      staleTime: 60_000,
    },
  });

  const liveCandles = poolTelemetryQuery.data?.candles ?? [];
  const livePoolTrades = poolTelemetryQuery.data?.trades ?? [];

  const copyAddressValue = useCallback(async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(key);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // clipboard unavailable
    }
  }, []);

  const availableDisplay = !isConnected
    ? "Connect wallet"
    : !activeOrderPayToken?.decimalsReady
      ? "Loading…"
      : `${formatTokenBalance(payBalance, activeOrderPayToken.decimals)} ${activeOrderPayToken.symbol}`;

  const applyPct = (pct: 25 | 50 | 75 | 100) => {
    if (
      !isConnected ||
      !activeOrderPayToken?.decimalsReady ||
      payBalance === undefined ||
      payBalance <= 0n
    ) {
      return;
    }
    const spendable = activeOrderPayToken.isNative
      ? payBalance > ETH_GAS_BUFFER
        ? payBalance - ETH_GAS_BUFFER
        : 0n
      : payBalance;
    if (spendable <= 0n) {
      toast.error("Insufficient ETH balance after reserving gas.");
      return;
    }
    const part = pct === 100 ? spendable : (spendable * BigInt(pct)) / 100n;
    setAmountInput(formatExactInput(part, activeOrderPayToken.decimals));
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isUngraduatedMarket) {
      toast.error("No DEX pool yet (bonding curve / ungraduated).");
      return;
    }

    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }

    // Off-chain EIP-712 signed Limit Order path on Ink Mainnet (57073)
    if (isLimitOrder) {
      if (limitNeedsInkSource) {
        setPayChainId(SPOT_CHAIN_ID);
        setPayTokenAddrOverride(null);
        return;
      }

      if (walletChainId !== LIMIT_ORDER_CHAIN_ID) {
        try {
          await switchChainAsync({ chainId: LIMIT_ORDER_CHAIN_ID });
        } catch {
          toast.error("Please switch your wallet to Ink Mainnet (57073) to sign limit orders.");
        }
        return;
      }

      if (!limitPayToken || !limitReceiveToken || !activeOrderDecimalsReady) {
        toast.error("Token metadata is still loading. Try again in a moment.");
        return;
      }
      if (!amountInRaw || amountInRaw <= 0n) {
        toast.error(`Enter a valid ${limitPayToken.symbol} amount.`);
        return;
      }
      if (payBalance !== undefined && amountInRaw > payBalance) {
        toast.error(`Insufficient ${limitPayToken.symbol} balance.`);
        return;
      }
      if (!limitMinAmountOut || limitMinAmountOut <= 0n) {
        toast.error("Enter a valid target limit price.");
        return;
      }

      try {
        if (needsApproval && limitExecutorReady) {
          setStepLabel(`Approving ${limitPayToken.symbol}…`);
          const appReceipt = await runTx(`Approve ${limitPayToken.symbol} for Limit Orders`, () =>
            writeContractAsync({
              address: limitPayToken.address,
              abi: erc20Abi,
              functionName: "approve",
              args: [limitExecutor, amountInRaw],
              chainId: LIMIT_ORDER_CHAIN_ID,
            }),
          );
          if (appReceipt?.status !== "success") return;
          await refetchPayAllowance();
          return;
        }

        const expiryOpt =
          LIMIT_ORDER_EXPIRY_PRESETS.find((p) => p.id === limitExpiryPreset) ??
          LIMIT_ORDER_EXPIRY_PRESETS[1];
        const expirySec = BigInt(Math.floor(Date.now() / 1000) + expiryOpt.seconds);

        setStepLabel("Sign limit order…");
        await createLimitOrder.mutateAsync({
          order: {
            maker: address,
            tokenIn: limitPayToken.address,
            tokenOut: limitReceiveToken.address,
            amountIn: amountInRaw,
            minAmountOut: limitMinAmountOut,
            nonce: generateLimitOrderNonce(),
            expiry: expirySec,
            feeBps: DEFAULT_LIMIT_FEE_BPS,
          },
          meta: {
            tokenInSymbol: limitPayToken.symbol,
            tokenOutSymbol: limitReceiveToken.symbol,
            tokenInDecimals: limitPayToken.decimals,
            tokenOutDecimals: limitReceiveToken.decimals,
            targetPrice: limitTargetPrice.trim(),
            priceDirection: limitPriceDirection,
            side,
            pairLabel: market.pair,
            poolKey: matchedV4Token
              ? {
                  currency0: matchedV4Token.poolKey.currency0,
                  currency1: matchedV4Token.poolKey.currency1,
                  fee: matchedV4Token.poolKey.fee,
                  tickSpacing: matchedV4Token.poolKey.tickSpacing,
                  hooks: matchedV4Token.poolKey.hooks,
                }
              : undefined,
          },
        });
        setAmountInput("");
        refreshWalletState();
      } catch {
        // handled by mutation/tx toast
      } finally {
        setStepLabel(null);
      }
      return;
    }

    if (wrongRequiredNetwork) {
      try {
        await switchChainAsync({ chainId: effectivePayChainId });
      } catch {
        toast.error(
          isCrossChainBuy
            ? `Please switch your wallet to ${activePayChain.name} to bridge & buy.`
            : "Please switch your wallet to Ink Mainnet (57073) to trade.",
        );
      }
      return;
    }

    if (!payToken || !receiveToken || !decimalsReady) {
      toast.error("Token metadata is still loading. Try again in a moment.");
      return;
    }

    if (amountInRaw === undefined || amountInRaw <= 0n) {
      toast.error(`Enter a valid ${payToken.symbol} amount.`);
      return;
    }

    if (payBalance !== undefined && amountInRaw > payBalance) {
      toast.error(`Insufficient ${payToken.symbol} balance.`);
      return;
    }

    if (quotedOutRaw === undefined || quotedOutRaw <= 0n) {
      toast.error(quoteErrorMsg || "Waiting for a valid live swap route.");
      return;
    }

    const nowStr = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

    try {
      // Path A: Direct Uniswap v4 swap via InktusSwapRouter (for InktusFactory-launched pools)
      if (isV4Route && matchedV4Token && v4MainnetConfig) {
        if (!payToken.isNative && (payAllowance ?? 0n) < amountInRaw) {
          setStepLabel(`Approving ${payToken.symbol}…`);
          const appReceipt = await runTx(`Approve ${payToken.symbol}`, () =>
            writeContractAsync({
              address: payToken.address,
              abi: erc20Abi,
              functionName: "approve",
              args: [v4MainnetConfig.swapRouter, amountInRaw],
              chainId: SPOT_CHAIN_ID,
            }),
          );
          if (appReceipt?.status !== "success") return;
          await refetchPayAllowance();
        }

        const pk = matchedV4Token.poolKey;
        const actionLabel = `${side === "buy" ? "Buy" : "Sell"} ${market.base}`;
        setStepLabel(`${actionLabel} via Inktus v4…`);
        const receipt = await runTx(actionLabel, () =>
          writeContractAsync({
            address: v4MainnetConfig.swapRouter,
            abi: inktusSwapRouterAbi,
            functionName: "swapExactIn",
            args: [
              {
                currency0: pk.currency0,
                currency1: pk.currency1,
                fee: pk.fee,
                tickSpacing: pk.tickSpacing,
                hooks: pk.hooks,
              },
              v4ZeroForOne,
              amountInRaw,
              minOutRaw,
              address,
            ],
            value: payToken.isNative ? amountInRaw : 0n,
            chainId: SPOT_CHAIN_ID,
          }),
        );

        if (receipt?.status === "success") {
          setHistory((prev) => [
            {
              id: `fill-${receipt.transactionHash.slice(-8)}`,
              pair: market.pair,
              side,
              payText: `${formatTokenBalance(amountInRaw, payToken.decimals)} ${payToken.symbol}`,
              receiveText: `~${formatTokenBalance(quotedOutRaw, receiveToken.decimals)} ${receiveToken.symbol}`,
              routeLabel: "Inktus v4",
              txHash: receipt.transactionHash,
              chainId: SPOT_CHAIN_ID,
              time: nowStr,
            },
            ...prev,
          ]);
          setAmountInput("");
          setBottomTab("trades");
          refreshWalletState();
          void poolTelemetryQuery.refetch();
        }
        return;
      }

      // Path B: Ink Mainnet Spot or Cross-Chain Bridge & Buy via verified LiFiDiamond router
      const expectedDiamond = activePayChain.diamond;
      if (!payToken.isNative && (payAllowance ?? 0n) < amountInRaw) {
        if (
          lifiQuoteQuery.data &&
          lifiQuoteQuery.data.approvalAddress.toLowerCase() !== expectedDiamond.toLowerCase()
        ) {
          toast.error("Approval target verification failed. Order cancelled.");
          return;
        }
        setStepLabel(`Approving ${payToken.symbol} on ${activePayChain.shortLabel}…`);
        const appReceipt = await runTx(`Approve ${payToken.symbol}`, () =>
          writeContractAsync({
            address: payToken.address,
            abi: erc20Abi,
            functionName: "approve",
            args: [expectedDiamond, amountInRaw],
            chainId: effectivePayChainId,
          }),
        );
        if (appReceipt?.status !== "success") return;
        await refetchPayAllowance();
      }

      setStepLabel(isCrossChainBuy ? "Refreshing bridge route…" : "Refreshing route…");
      let freshQuote: ExternalSwapQuote;
      try {
        freshQuote = await fetchExternalSwapQuote({
          chainId: SPOT_CHAIN_ID,
          fromChainId: effectivePayChainId,
          toChainId: SPOT_CHAIN_ID,
          fromToken: payToken.address,
          toToken: receiveToken.address,
          fromAmount: amountInRaw,
          slippageBps,
          fromAddress: address,
          fresh: true,
          scope: quoteScope,
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to refresh swap route.");
        return;
      }

      // Client-side defense-in-depth router, chain, approval, token, and ETH value verification
      let txValue: bigint;
      try {
        txValue = BigInt(freshQuote.tx.value || "0");
      } catch {
        toast.error("Invalid transaction value returned by quote provider.");
        return;
      }

      const valueValid = isCrossChainBuy
        ? payToken.isNative
          ? txValue >= amountInRaw
          : true
        : txValue === (payToken.isNative ? amountInRaw : 0n);

      if (
        freshQuote.tx.to.toLowerCase() !== expectedDiamond.toLowerCase() ||
        freshQuote.tx.chainId !== effectivePayChainId ||
        freshQuote.approvalAddress.toLowerCase() !== expectedDiamond.toLowerCase() ||
        freshQuote.fromToken.toLowerCase() !== payToken.address.toLowerCase() ||
        freshQuote.toToken.toLowerCase() !== receiveToken.address.toLowerCase() ||
        freshQuote.fromAmount !== amountInRaw.toString() ||
        !freshQuote.tx.data.startsWith("0x") ||
        freshQuote.tx.data.length <= 10 ||
        !valueValid
      ) {
        toast.error("Router verification failed. Order cancelled for safety.");
        return;
      }

      const actionLabel = isCrossChainBuy
        ? `Bridge & Buy ${market.base}`
        : `${side === "buy" ? "Buy" : "Sell"} ${market.base}`;
      setStepLabel(`${actionLabel}…`);
      const receipt = await runTx(
        isCrossChainBuy
          ? `${actionLabel} (${activePayChain.shortLabel} ${payToken.symbol} → Ink ${receiveToken.symbol})`
          : `${actionLabel} (${payToken.symbol} → ${receiveToken.symbol})`,
        () =>
          sendTransactionAsync({
            to: expectedDiamond,
            data: freshQuote.tx.data,
            value: txValue,
            chainId: effectivePayChainId,
          }),
      );

      if (receipt?.status === "success") {
        let freshOutBig = quotedOutRaw;
        try {
          freshOutBig = BigInt(freshQuote.toAmount);
        } catch {
          // keep preview out
        }
        setHistory((prev) => [
          {
            id: `fill-${receipt.transactionHash.slice(-8)}`,
            pair: market.pair,
            side,
            payText: `${formatTokenBalance(amountInRaw, payToken.decimals)} ${payToken.symbol}${isCrossChainBuy ? ` (${activePayChain.shortLabel})` : ""}`,
            receiveText: `~${formatTokenBalance(freshOutBig, receiveToken.decimals)} ${receiveToken.symbol}`,
            routeLabel: isCrossChainBuy
              ? `${activePayChain.shortLabel}→Ink · ${freshQuote.toolName}`
              : `LI.FI · ${freshQuote.toolName}`,
            txHash: receipt.transactionHash,
            chainId: effectivePayChainId,
            time: nowStr,
          },
          ...prev,
        ]);
        setAmountInput("");
        setBottomTab("trades");
        refreshWalletState();
        void poolTelemetryQuery.refetch();
      }
    } catch {
      // handled by useTxToast / wallet rejection
    } finally {
      setStepLabel(null);
    }
  };

  // Real wallet balances table rows for the bottom Balances tab (Ink Mainnet native + active pair)
  const walletBalanceRows = useMemo(() => {
    const rows: Array<{
      id: string;
      symbol: string;
      name: string;
      address: Address;
      decimals: number;
      decimalsReady: boolean;
      logo?: string;
      logoPadded?: boolean;
      balanceRaw: bigint | undefined;
      usdPrice: number | null;
      marketIdToTrade?: string;
    }> = [
      {
        id: "eth-native",
        symbol: "ETH",
        name: "Ether (Ink Gas)",
        address: zeroAddress,
        decimals: 18,
        decimalsReady: true,
        logo: "/pairs/eth.png",
        logoPadded: true,
        balanceRaw: balanceByAddr.get(zeroAddress),
        usdPrice: getLivePrice("ETH")?.price ?? null,
      },
      {
        id: "weth",
        symbol: "WETH",
        name: "Wrapped Ether",
        address: WETH_INK,
        decimals: 18,
        decimalsReady: true,
        logo: "/pairs/eth.png",
        logoPadded: true,
        balanceRaw: balanceByAddr.get(WETH_INK.toLowerCase()),
        usdPrice: getLivePrice("ETH")?.price ?? null,
      },
      {
        id: "usdc",
        symbol: "USDC",
        name: "USD Coin",
        address: USDC_INK,
        decimals: 6,
        decimalsReady: true,
        logo: "/pairs/usdc.png",
        balanceRaw: balanceByAddr.get(USDC_INK.toLowerCase()),
        usdPrice: 1,
      },
      {
        id: "usdt0",
        symbol: "USDT0",
        name: "Tether USD0",
        address: USDT0_INK,
        decimals: 6,
        decimalsReady: true,
        logo: "/pairs/usdt0.jpg",
        balanceRaw: balanceByAddr.get(USDT0_INK.toLowerCase()),
        usdPrice: 1,
      },
      {
        id: "usdg",
        symbol: "USDG",
        name: "Global Dollar",
        address: USDG_INK,
        decimals: 6,
        decimalsReady: true,
        logo: "/pairs/usdg.png",
        balanceRaw: balanceByAddr.get(USDG_INK.toLowerCase()),
        usdPrice: 1,
      },
    ];

    const seenAddrs = new Set(rows.map((r) => r.address.toLowerCase()));
    if (baseToken && !seenAddrs.has(baseToken.address.toLowerCase())) {
      rows.unshift({
        id: `dex-base-${baseToken.address.toLowerCase()}`,
        symbol: baseToken.symbol,
        name: market.dexPair?.baseName || baseToken.symbol,
        address: baseToken.address,
        decimals: baseToken.decimals,
        decimalsReady: baseToken.decimalsReady,
        logo: market.logo,
        logoPadded: market.logoPadded,
        balanceRaw: balanceByAddr.get(baseToken.address.toLowerCase()),
        usdPrice: market.price,
        marketIdToTrade: market.id,
      });
      seenAddrs.add(baseToken.address.toLowerCase());
    }
    if (quoteToken && !seenAddrs.has(quoteToken.address.toLowerCase())) {
      rows.unshift({
        id: `dex-quote-${quoteToken.address.toLowerCase()}`,
        symbol: quoteToken.symbol,
        name: quoteToken.symbol,
        address: quoteToken.address,
        decimals: quoteToken.decimals,
        decimalsReady: quoteToken.decimalsReady,
        balanceRaw: balanceByAddr.get(quoteToken.address.toLowerCase()),
        usdPrice: getLivePrice(quoteToken.symbol)?.price ?? null,
      });
    }

    if (isConnected) {
      rows.sort((a, b) => {
        const aNonZero = (a.balanceRaw ?? 0n) > 0n ? 1 : 0;
        const bNonZero = (b.balanceRaw ?? 0n) > 0n ? 1 : 0;
        return bNonZero - aNonZero;
      });
    }

    return rows;
  }, [balanceByAddr, getLivePrice, market, baseToken, quoteToken, isConnected]);

  const isUp = (market.change24h ?? 0) >= 0;
  const activeFeedOffline = false;
  const activeFeedDelayed = !dexIsLive;

  const pending = stepLabel !== null || createLimitOrder.isPending;
  const routeDisplayLabel = isCrossChainBuy
    ? lifiQuoteQuery.data
      ? `${activePayChain.shortLabel} → Ink · ${lifiQuoteQuery.data.toolName}`
      : `${activePayChain.shortLabel} → Ink · LI.FI`
    : isV4Route
      ? "Inktus v4 (Uniswap v4)"
      : lifiQuoteQuery.data
        ? `LI.FI · ${lifiQuoteQuery.data.toolName}`
        : "LI.FI · Ink DEX";
  const bridgeEtaLabel = isCrossChainBuy
    ? formatBridgeEta(lifiQuoteQuery.data?.executionDurationSec)
    : null;

  const uniswapFallbackUrl =
    !isCrossChainBuy && payToken && receiveToken
      ? buildUniswapSwapUrl(
          { address: payToken.address, isNative: payToken.isNative },
          { address: receiveToken.address, isNative: receiveToken.isNative },
        )
      : null;

  // Compute primary submit CTA text & enabled state for Market and Limit orders
  let marketCtaLabel = isLimitOrder
    ? needsApproval
      ? `Approve ${limitPayToken?.symbol ?? ""}`
      : "Sign Limit Order"
    : isCrossChainBuy
      ? `Bridge & Buy ${market.base}`
      : `${side === "buy" ? "Buy" : "Sell"} ${market.base} (Market)`;
  let marketCtaDisabled = false;
  let marketCtaVariant: "buy" | "sell" | "connect" | "switch" = side;

  if (isUngraduatedMarket) {
    marketCtaLabel = "No DEX pool yet";
    marketCtaDisabled = true;
  } else if (!isConnected) {
    marketCtaLabel = "Connect Wallet";
    marketCtaVariant = "connect";
    marketCtaDisabled = false;
  } else if (isLimitOrder) {
    if (limitNeedsInkSource) {
      marketCtaLabel = "Switch source to Ink (57073)";
      marketCtaVariant = "switch";
      marketCtaDisabled = pending;
    } else if (wrongRequiredNetwork) {
      marketCtaLabel = isSwitchingNetwork ? "Switching to Ink Mainnet…" : "Switch to Ink Mainnet (57073)";
      marketCtaVariant = "switch";
      marketCtaDisabled = isSwitchingNetwork;
    } else if (pending) {
      marketCtaLabel = stepLabel ?? "Signing…";
      marketCtaDisabled = true;
    } else if (!activeOrderDecimalsReady) {
      marketCtaLabel = "Loading token metadata…";
      marketCtaDisabled = true;
    } else if (!amountInRaw || amountInRaw <= 0n) {
      marketCtaLabel = `Enter ${limitPayToken?.symbol ?? "amount"}`;
      marketCtaDisabled = true;
    } else if (insufficientBalance) {
      marketCtaLabel = `Insufficient ${limitPayToken?.symbol ?? ""} balance`;
      marketCtaDisabled = true;
    } else if (!limitMinAmountOut || limitMinAmountOut <= 0n) {
      marketCtaLabel = "Enter target price";
      marketCtaDisabled = true;
    } else if (needsApproval) {
      marketCtaLabel = `Approve ${limitPayToken?.symbol}`;
      marketCtaDisabled = false;
    } else {
      marketCtaLabel = "Sign Limit Order";
      marketCtaDisabled = false;
    }
  } else if (wrongRequiredNetwork) {
    marketCtaLabel = isSwitchingNetwork
      ? `Switching to ${activePayChain.name}…`
      : isCrossChainBuy
        ? `Switch to ${activePayChain.name}`
        : "Switch to Ink Mainnet (57073)";
    marketCtaVariant = "switch";
    marketCtaDisabled = isSwitchingNetwork;
  } else if (pending) {
    marketCtaLabel = stepLabel ?? "Signing…";
    marketCtaDisabled = true;
  } else if (!decimalsReady) {
    marketCtaLabel = "Loading token metadata…";
    marketCtaDisabled = true;
  } else if (!amountInRaw || amountInRaw <= 0n) {
    marketCtaLabel = isCrossChainBuy
      ? `Bridge & Buy ${market.base}`
      : `Enter ${payToken?.symbol ?? "amount"}`;
    marketCtaDisabled = true;
  } else if (insufficientBalance) {
    marketCtaLabel = `Insufficient ${payToken?.symbol ?? ""}${isCrossChainBuy ? ` on ${activePayChain.shortLabel}` : ""} balance`;
    marketCtaDisabled = true;
  } else if (isQuoting) {
    marketCtaLabel = isCrossChainBuy ? "Finding bridge route…" : "Fetching live quote…";
    marketCtaDisabled = true;
  } else if (quoteErrorMsg || !quotedOutRaw || quotedOutRaw <= 0n) {
    marketCtaLabel = isCrossChainBuy ? "No bridge route available" : "No route available";
    marketCtaDisabled = true;
  } else if (needsApproval) {
    marketCtaLabel = isCrossChainBuy
      ? `Approve ${payToken?.symbol} & Bridge & Buy`
      : `Approve ${payToken?.symbol} & ${side === "buy" ? "Buy" : "Sell"} ${market.base}`;
    marketCtaDisabled = false;
  }

  // Compute on-chain totalSupply unconditionally BEFORE any early return (prevents React error #310)
  const formattedTotalSupply = useMemo(() => {
    if (baseTotalSupplyRaw === undefined || !baseToken?.decimalsReady) return "—";
    const n = Number(formatUnits(baseTotalSupplyRaw, baseToken.decimals));
    if (!Number.isFinite(n) || n <= 0) return "—";
    return Intl.NumberFormat("en-US", {
      notation: n >= 1_000_000 ? "compact" : "standard",
      maximumFractionDigits: 2,
    }).format(n);
  }, [baseTotalSupplyRaw, baseToken]);

  // Default view (/spot without ?token=0x...): Full-width Ink Mainnet Discover Table
  if (!selectedTokenParam) {
    return (
      <InkDiscoverView
        markets={allMarkets}
        isLoading={dexLoading}
        isFetching={dexFetching}
        isLive={dexIsLive}
        source={dexSource}
        walletAddress={address}
        onRefresh={() => void refetchDex()}
        onSelectToken={openTokenTerminal}
        onImportLookup={handleImportSpotLookup}
      />
    );
  }

  // Active token holding & live USD value for the Holding / Value box
  const activeBaseBalanceRaw = baseToken
    ? balanceByAddr.get(baseToken.address.toLowerCase())
    : undefined;
  const activeQuoteBalanceRaw = quoteToken
    ? balanceByAddr.get(quoteToken.address.toLowerCase())
    : undefined;
  const activeBaseHoldingHuman =
    activeBaseBalanceRaw !== undefined && baseToken?.decimalsReady
      ? Number(formatUnits(activeBaseBalanceRaw, baseToken.decimals))
      : null;
  const activeHoldingValueUsd =
    activeBaseHoldingHuman !== null && market.price !== null && market.price > 0
      ? activeBaseHoldingHuman * market.price
      : null;

  const liveFdvUsd =
    market.fdvUsd ??
    market.marketCapUsd ??
    market.dexPair?.fdvUsd ??
    market.dexPair?.marketCapUsd ??
    null;
  const liveMcapUsd =
    market.marketCapUsd ?? market.dexPair?.marketCapUsd ?? null;
  const liveLiqUsd =
    market.dexPair && market.dexPair.liquidityUsd > 0 ? market.dexPair.liquidityUsd : null;
  const liveVol24hUsd =
    market.dexPair && market.dexPair.volume24hUsd > 0
      ? market.dexPair.volume24hUsd
      : market.volume24hUsd;
  const rawLifetimeVolUsd = poolTelemetryQuery.data?.lifetimeVolumeUsd ?? null;
  const liveLifetimeVolUsd =
    rawLifetimeVolUsd !== null && Number.isFinite(rawLifetimeVolUsd)
      ? Math.max(rawLifetimeVolUsd, liveVol24hUsd ?? 0)
      : null;
  const liveBuys24h = market.buys24h ?? market.dexPair?.buys24h ?? null;
  const liveSells24h = market.sells24h ?? market.dexPair?.sells24h ?? null;

  return (
    <div className="space-y-4 pb-6">
      {/* Top Compact Header & Live Ink DEX Stats Strip */}
      <div className="rounded-2xl border border-line bg-panel px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
          {/* Left: ← Discover + Pair Selector + Contract Copy */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={returnToDiscover}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel-2 px-3 text-xs font-semibold text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2] cursor-pointer"
            >
              <span aria-hidden="true">←</span>
              <span>Discover</span>
            </button>

            <div>
              <button
                type="button"
                onClick={() => setPairMenuOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={pairMenuOpen}
                className="inline-flex items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-3 py-1.5 text-left transition hover:border-slate-300 dark:hover:border-white/[0.22] cursor-pointer"
              >
                <PairLogo
                  logo={market.logo}
                  symbol={market.base}
                  padded={market.logoPadded}
                  size={26}
                />
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-display text-sm sm:text-base font-extrabold text-fg">
                      {deepLinkLookupPending ? "Loading…" : market.pair}
                    </span>
                    {isOfficialToken(baseToken?.address) && <VerifiedCheckBadge size={16} />}
                    {isUngraduatedMarket ? (
                      <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        Ungraduated
                      </span>
                    ) : (
                      <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-fg-muted">
                        {market.dexPair ? market.dexPair.dexName : "Ink DEX"}
                      </span>
                    )}
                    {market.sourceTag && market.sourceTag !== "Ink DEX" && (
                      <SpotSourceBadge tag={market.sourceTag} />
                    )}
                    {market.venueTag && <SpotVenueBadge venue={market.venueTag} />}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
                    <span className="max-w-[160px] truncate">{market.dexPair?.baseName || market.name}</span>
                    {baseToken && !baseToken.isNative && (
                      <span className="font-mono">· {shortAddress(baseToken.address, 4)}</span>
                    )}
                  </div>
                </div>
                <ChevronDown />
              </button>

              <SpotMarketExplorerModal
                open={pairMenuOpen}
                onClose={() => setPairMenuOpen(false)}
                selectedMarketId={market.id}
                allMarkets={allMarkets}
                coreAddressByMarketId={EMPTY_CORE_ADDR_MAP}
                walletAddress={address}
                dexLoading={dexLoading}
                dexFetching={dexFetching}
                dexIsLive={dexIsLive}
                dexSource={dexSource}
                onRefreshDex={() => void refetchDex()}
                onSelectMarket={(id) => {
                  const found = allMarkets.find((m) => m.id === id);
                  if (found) openTokenTerminal(found);
                  else setMarketId(id);
                }}
                onImportLookup={handleImportSpotLookup}
              />
            </div>

            {baseToken && !baseToken.isNative && (
              <button
                type="button"
                onClick={() => void copyAddressValue("header-token", baseToken.address)}
                title={`Copy ${market.base} contract address`}
                className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-panel-2/70 px-2.5 font-mono text-[11px] text-fg-muted transition hover:text-fg cursor-pointer"
              >
                <span>{copiedField === "header-token" ? "Copied" : shortAddress(baseToken.address, 4)}</span>
              </button>
            )}
          </div>

          {/* Right: Compact 7-Metric Stats Strip (Price / Liquidity / FDV / 24h Vol / Lifetime Vol / Buys-Sells / 24h) */}
          <div className="grid grid-cols-3 gap-x-4 gap-y-2 border-t border-line/70 pt-3 sm:grid-cols-4 lg:grid-cols-7 xl:flex xl:items-center xl:gap-5 xl:border-t-0 xl:pt-0">
            <StatCell
              label="Price"
              value={
                dexLoading || deepLinkLookupPending
                  ? "…"
                  : formatUsdSmart(market.price, market.priceDecimals)
              }
            />
            <StatCell label="Liquidity" value={liveLiqUsd !== null ? fmtCompactUsd(liveLiqUsd) : "—"} />
            <StatCell label="FDV" value={liveFdvUsd !== null ? fmtCompactUsd(liveFdvUsd) : "—"} />
            <StatCell label="24h Vol" value={liveVol24hUsd !== null ? fmtCompactUsd(liveVol24hUsd) : "—"} />
            <StatCell
              label="Lifetime Vol"
              value={
                poolTelemetryQuery.isLoading && liveLifetimeVolUsd === null
                  ? "…"
                  : liveLifetimeVolUsd !== null
                    ? fmtCompactUsd(liveLifetimeVolUsd)
                    : "—"
              }
            />
            <div>
              <div className="text-[10.5px] font-medium text-fg-subtle">Buys / Sells</div>
              <div className="font-mono tabular-nums text-xs sm:text-[13px] font-bold">
                {liveBuys24h !== null || liveSells24h !== null ? (
                  <>
                    <span className="text-up">{liveBuys24h ?? 0}</span>
                    <span className="mx-1 text-fg-subtle">/</span>
                    <span className="text-down">{liveSells24h ?? 0}</span>
                  </>
                ) : (
                  <span className="text-fg-subtle">—</span>
                )}
              </div>
            </div>
            <StatCell
              label="24h"
              value={
                market.change24h !== null
                  ? `${isUp ? "+" : ""}${market.change24h.toFixed(2)}%`
                  : "—"
              }
              tone={market.change24h === null ? undefined : isUp ? "up" : "down"}
            />
          </div>
        </div>
      </div>

      {/* Main 2-Column DEX Terminal Grid: Left (8 cols: Chart + Trades/Positions/Token) | Right (4 cols: Trade Ticket + Holding/Value) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start">
        {/* Left Column: Live Candlestick Chart + Bottom Trades / Positions / Token Panel */}
        <div className="space-y-4 xl:col-span-8">
          <InkDexChart
            pair={market.pair}
            candles={liveCandles}
            priceDecimals={market.priceDecimals}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            markPrice={market.price}
            deltas={{
              m5: market.change5m ?? market.dexPair?.change5m ?? null,
              h1: market.change1h ?? market.dexPair?.change1h ?? null,
              h6: market.change6h ?? market.dexPair?.change6h ?? null,
              h24: market.change24h,
            }}
            loading={dexLoading || deepLinkLookupPending || poolTelemetryQuery.isLoading}
            ungraduated={isUngraduatedMarket}
            stale={Boolean(poolTelemetryQuery.data?.stale)}
            statusTone={poolTelemetryQuery.data?.status}
            emptyReason={
              poolTelemetryQuery.data?.reason ??
              (poolTelemetryQuery.isError ? "Unable to reach /api/dex-pool right now." : null)
            }
            onRetry={() => void poolTelemetryQuery.refetch()}
          />

          {/* Bottom Tabbed Panel: Trades | Positions | Token */}
          <div className="overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "trades", label: `Trades${livePoolTrades.length > 0 ? ` (${livePoolTrades.length})` : ""}` },
                    { id: "positions", label: "Positions" },
                    { id: "token", label: "Token" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBottomTab(t.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs sm:text-[13px] font-semibold transition cursor-pointer ${
                      bottomTab === t.id
                        ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                        : "text-fg-muted hover:text-fg"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 text-[11px] font-mono text-fg-subtle">
                {bottomTab === "trades" && (
                  <button
                    type="button"
                    onClick={() => void poolTelemetryQuery.refetch()}
                    disabled={poolTelemetryQuery.isFetching}
                    className="font-semibold text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
                  >
                    {poolTelemetryQuery.isFetching ? "Syncing…" : "Refresh trades"}
                  </button>
                )}
                {bottomTab === "positions" && isConnected && (
                  <button
                    type="button"
                    onClick={refreshWalletState}
                    className="font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                  >
                    Refresh balances
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              {bottomTab === "trades" ? (
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-line/70 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5 text-right">Price</th>
                      <th className="px-3 py-2.5 text-right">Amount ({market.base})</th>
                      <th className="px-3 py-2.5 text-right">Value</th>
                      <th className="px-3 py-2.5 text-right">Maker</th>
                      <th className="px-4 py-2.5 text-right">Tx</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                    {/* User's confirmed session trades on this pair */}
                    {history
                      .filter((h) => h.pair === market.pair)
                      .map((h) => (
                        <tr key={h.id} className="bg-[#6D5CE7]/[0.04] dark:bg-[#9B8CFF]/[0.05]">
                          <td className="px-4 py-2 text-fg-subtle">{h.time}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                h.side === "buy" ? "bg-emerald-500/15 text-up" : "bg-rose-500/15 text-down"
                              }`}
                            >
                              {h.side}
                            </span>
                            <span className="ml-1.5 rounded border border-line bg-panel px-1 py-0.5 text-[9.5px] text-fg-muted">
                              You
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right text-fg-muted">—</td>
                          <td className="px-3 py-2 text-right text-fg">{h.receiveText}</td>
                          <td className="px-3 py-2 text-right text-fg-muted">{h.payText}</td>
                          <td className="px-3 py-2 text-right text-fg-subtle">
                            {address ? shortAddress(address, 4) : "You"}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <a
                              href={explorerTx(h.chainId, h.txHash)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-[#6D5CE7] hover:underline dark:text-[#9B8CFF]"
                            >
                              {shortAddress(h.txHash, 4)} ↗
                            </a>
                          </td>
                        </tr>
                      ))}

                    {poolTelemetryQuery.isLoading ? (
                      Array.from({ length: 5 }).map((_, idx) => (
                        <tr key={`tr-skel-${idx}`}>
                          <td colSpan={7} className="px-4 py-2.5">
                            <div className="h-6 animate-pulse rounded bg-panel-2/70" />
                          </td>
                        </tr>
                      ))
                    ) : livePoolTrades.length === 0 && history.filter((h) => h.pair === market.pair).length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center font-sans text-xs sm:text-sm text-fg-subtle">
                          {isUngraduatedMarket
                            ? "No DEX trades yet — this token does not have a graduated Ink DEX pool."
                            : poolTelemetryQuery.data?.status === "rate_limited"
                              ? poolTelemetryQuery.data.reason || "GeckoTerminal rate-limited (429). Retrying shortly."
                              : "No recent on-chain trades indexed for this pool yet."}
                        </td>
                      </tr>
                    ) : (
                      livePoolTrades.map((t) => (
                        <tr key={t.id} className="hover:bg-panel-2/50">
                          <td className="px-4 py-2 text-fg-subtle">{t.timeLabel}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                t.side === "buy" ? "bg-emerald-500/15 text-up" : "bg-rose-500/15 text-down"
                              }`}
                            >
                              {t.side}
                            </span>
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-semibold ${
                              t.side === "buy" ? "text-up" : "text-down"
                            }`}
                          >
                            {formatUsdSmart(t.priceUsd, market.priceDecimals)}
                          </td>
                          <td className="px-3 py-2 text-right text-fg">
                            {t.baseAmount > 0
                              ? t.baseAmount >= 1_000
                                ? Intl.NumberFormat("en-US", {
                                    notation: "compact",
                                    maximumFractionDigits: 2,
                                  }).format(t.baseAmount)
                                : formatSmall(t.baseAmount, 4)
                              : "—"}
                          </td>
                          <td className="px-3 py-2 text-right text-fg-muted">
                            {fmtCompactUsd(t.volumeUsd)}
                          </td>
                          <td className="px-3 py-2 text-right text-fg-subtle">
                            {t.maker ? shortAddress(t.maker, 4) : "—"}
                          </td>
                          <td className="px-4 py-2 text-right">
                            {t.txHash ? (
                              <a
                                href={explorerTx(SPOT_CHAIN_ID, t.txHash)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-fg-muted hover:text-fg hover:underline"
                              >
                                {shortAddress(t.txHash, 4)} ↗
                              </a>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : bottomTab === "positions" ? (
                !isConnected ? (
                  <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
                    <p className="text-xs sm:text-sm text-fg-muted">
                      Connect your wallet to view your live Ink Mainnet (57073) token positions.
                    </p>
                    <button
                      type="button"
                      onClick={() => openConnectModal?.()}
                      className="rounded-full bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90 cursor-pointer"
                    >
                      Connect Wallet
                    </button>
                  </div>
                ) : (
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-line/70 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
                        <th className="px-4 py-2.5">Asset</th>
                        <th className="px-3 py-2.5 text-right">Holding</th>
                        <th className="px-3 py-2.5 text-right">Value (USD)</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                      {walletBalanceRows.map((row) => {
                        const humanBal =
                          row.balanceRaw !== undefined && row.decimalsReady
                            ? Number(formatUnits(row.balanceRaw, row.decimals))
                            : null;
                        const estUsd =
                          humanBal !== null && row.usdPrice !== null ? humanBal * row.usdPrice : null;
                        return (
                          <tr key={row.id} className="hover:bg-panel-2/50">
                            <td className="px-4 py-2.5 font-sans">
                              <div className="flex items-center gap-2">
                                <PairLogo logo={row.logo} symbol={row.symbol} padded={row.logoPadded} size={20} />
                                <div>
                                  <span className="font-bold text-fg">{row.symbol}</span>
                                  <span className="ml-2 text-xs text-fg-subtle">{row.name}</span>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right text-fg">
                              {row.decimalsReady ? formatTokenBalance(row.balanceRaw, row.decimals) : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right text-fg-muted">
                              {estUsd !== null ? `$${fmtPrice(estUsd, 2)}` : "—"}
                            </td>
                            <td className="px-4 py-2.5 text-right font-sans">
                              {row.marketIdToTrade ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const found = allMarkets.find((m) => m.id === row.marketIdToTrade);
                                    if (found) openTokenTerminal(found);
                                    else setMarketId(row.marketIdToTrade!);
                                  }}
                                  className="text-xs font-semibold text-[#6D5CE7] hover:underline dark:text-[#9B8CFF] cursor-pointer"
                                >
                                  Trade
                                </button>
                              ) : (
                                <span className="text-xs text-fg-subtle">Quote</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )
              ) : (
                /* Token Metadata Tab (100% live on-chain + DEX metadata, never fabricated) */
                <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                  <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">
                      Token Contract
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 font-mono font-semibold text-fg">
                      <span>{baseToken ? shortAddress(baseToken.address, 6) : "—"}</span>
                      {baseToken && !baseToken.isNative && (
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => void copyAddressValue("tab-token", baseToken.address)}
                            className="text-fg-muted hover:text-fg cursor-pointer"
                          >
                            {copiedField === "tab-token" ? "Copied" : "Copy"}
                          </button>
                          <a
                            href={`https://explorer.inkonchain.com/address/${baseToken.address}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#6D5CE7] hover:underline dark:text-[#9B8CFF]"
                          >
                            Explorer ↗
                          </a>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">
                      Pool ({market.dexPair?.dexName || "Ink DEX"})
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 font-mono font-semibold text-fg">
                      <span>
                        {poolTelemetryQuery.data?.pool || market.dexPair?.pairAddress
                          ? shortAddress(
                              poolTelemetryQuery.data?.pool || market.dexPair!.pairAddress,
                              6,
                            )
                          : "—"}
                      </span>
                      {market.dexPair?.explorerUrl && (
                        <a
                          href={market.dexPair.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-[#6D5CE7] hover:underline dark:text-[#9B8CFF]"
                        >
                          Pool ↗
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">
                      Total Supply (On-Chain)
                    </div>
                    <div className="mt-1 font-mono tabular-nums text-sm font-bold text-fg">
                      {formattedTotalSupply}
                      {baseToken?.decimalsReady && (
                        <span className="ml-2 text-[11px] font-normal text-fg-subtle">
                          ({baseToken.decimals} dec)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">
                      Market Cap / FDV
                    </div>
                    <div className="mt-1 font-mono tabular-nums text-sm font-bold text-fg">
                      {liveMcapUsd !== null ? fmtCompactUsd(liveMcapUsd) : "—"}
                      <span className="mx-1.5 text-fg-subtle">/</span>
                      {liveFdvUsd !== null ? fmtCompactUsd(liveFdvUsd) : "—"}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">
                      24h / Lifetime Vol
                    </div>
                    <div className="mt-1 font-mono tabular-nums text-sm font-bold text-fg">
                      {liveVol24hUsd !== null ? fmtCompactUsd(liveVol24hUsd) : "—"}
                      <span className="mx-1.5 text-fg-subtle">/</span>
                      {poolTelemetryQuery.isLoading && liveLifetimeVolUsd === null
                        ? "…"
                        : liveLifetimeVolUsd !== null
                          ? fmtCompactUsd(liveLifetimeVolUsd)
                          : "—"}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">
                      24h Buys / Sells
                    </div>
                    <div className="mt-1 font-mono tabular-nums text-sm font-bold">
                      {liveBuys24h !== null || liveSells24h !== null ? (
                        <>
                          <span className="text-up">{liveBuys24h ?? 0}</span>
                          <span className="mx-1.5 text-fg-subtle">/</span>
                          <span className="text-down">{liveSells24h ?? 0}</span>
                        </>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">
                      Origin · Pool Age
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs font-semibold text-fg">
                      <SpotSourceBadge tag={market.sourceTag ?? "Ink DEX"} />
                      {market.venueTag && <SpotVenueBadge venue={market.venueTag} />}
                      <span className="text-fg-muted">
                        · {formatAgeLabel(market.poolCreatedAt ?? market.dexPair?.poolCreatedAt)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Buy / Sell Execution Ticket + Compact Holding / Value Box */}
        <div className="space-y-4 xl:col-span-4">
          <form
            onSubmit={handleSubmitOrder}
            className="flex flex-col justify-between rounded-2xl border border-line bg-panel p-4"
          >
          <div className="space-y-3.5">
            {/* Buy / Sell Segmented Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-panel-2 p-1">
              <button
                type="button"
                onClick={() => setSide("buy")}
                className={`rounded-lg py-2 text-sm font-bold transition cursor-pointer ${
                  side === "buy"
                    ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#07060A]"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Buy {market.base}
              </button>
              <button
                type="button"
                onClick={() => setSide("sell")}
                className={`rounded-lg py-2 text-sm font-bold transition cursor-pointer ${
                  side === "sell"
                    ? "bg-rose-600 text-white dark:bg-rose-500"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Sell {market.base}
              </button>
            </div>

            {/* Market / Limit Tabs */}
            <div className="flex items-center justify-between border-b border-line/70 pb-2 text-xs font-semibold">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setOrderType("market")}
                  className={`transition cursor-pointer ${
                    orderType === "market"
                      ? "font-bold text-ink-600 dark:text-ink-300"
                      : "text-fg-subtle hover:text-fg"
                  }`}
                >
                  Market
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOrderType("limit");
                    if (limitRefPrice !== null && !limitTargetPrice) {
                      setLimitTargetPrice(formatEditablePrice(limitRefPrice));
                    }
                  }}
                  className={`inline-flex items-center gap-1 transition cursor-pointer ${
                    orderType === "limit"
                      ? "font-bold text-ink-600 dark:text-ink-300"
                      : "text-fg-subtle hover:text-fg"
                  }`}
                >
                  Limit
                </button>
              </div>
              <span className="truncate font-mono text-[11px] text-fg-subtle">
                Avail: {availableDisplay}
              </span>
            </div>

            {/* Ungraduated / No DEX Pool Notice */}
            {isUngraduatedMarket && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-800 dark:text-amber-200">
                <div className="font-semibold">No DEX pool yet (bonding curve / ungraduated)</div>
                <p className="mt-0.5 opacity-90">
                  <span className="font-mono font-semibold">{market.base}</span> exists on Ink Mainnet
                  but does not have active graduated DEX liquidity yet.
                </p>
              </div>
            )}

            {/* Wrong Network Prompt Banner */}
            {wrongRequiredNetwork && !isUngraduatedMarket && !limitNeedsInkSource && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                Connected to chain #{walletChainId}. Switch to{" "}
                <b>{isCrossChainBuy ? activePayChain.name : "Ink Mainnet (57073)"}</b> to{" "}
                {isLimitOrder
                  ? "sign limit orders"
                  : isCrossChainBuy
                    ? `bridge & buy ${market.base}`
                    : "execute Spot trades"}.
              </div>
            )}

            {/* PAY WITH: Cross-chain source selector & payment token pills on Buy */}
            {side === "buy" && !isUngraduatedMarket && (
              <div className="space-y-2 rounded-xl border border-line/80 bg-panel-2/45 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Pay with
                  </span>
                  <span className="font-mono text-[10.5px] text-fg-muted">
                    {isLimitOrder
                      ? payChainId === SPOT_CHAIN_ID
                        ? "Ink Mainnet (57073)"
                        : "Limit requires Ink"
                      : isCrossChainBuy
                        ? `${activePayChain.name} → Ink`
                        : "Ink Mainnet"}
                  </span>
                </div>

                {/* Horizontally Scrollable Compact Chain Logo Pills */}
                <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {CROSS_CHAIN_OPTIONS.map((chainOpt) => {
                    const active = chainOpt.id === payChainId;
                    return (
                      <button
                        key={chainOpt.id}
                        type="button"
                        onClick={() => {
                          if (chainOpt.id === payChainId) return;
                          setPayChainId(chainOpt.id);
                          setPayTokenAddrOverride(null);
                          setAmountInput("");
                        }}
                        title={`Pay from ${chainOpt.name}`}
                        className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                          active
                            ? "border-[#6D5CE7]/60 bg-panel text-fg shadow-xs dark:border-[#9B8CFF]/60"
                            : "border-line/70 bg-panel-2/70 text-fg-muted hover:border-slate-300 hover:text-fg dark:hover:border-white/20"
                        }`}
                      >
                        <ChainIcon chainId={chainOpt.id} size={14} />
                        <span>{chainOpt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Payment Token Pills for Selected Source Chain */}
                {buyPaymentOptions.length > 0 && (!isLimitOrder || payChainId === SPOT_CHAIN_ID) && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    {buyPaymentOptions.map((tok) => {
                      const active =
                        payToken?.address.toLowerCase() === tok.address.toLowerCase();
                      return (
                        <button
                          key={`${payChainId}-${tok.address}`}
                          type="button"
                          onClick={() => {
                            setPayTokenAddrOverride(tok.address);
                            setAmountInput("");
                          }}
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition cursor-pointer ${
                            active
                              ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-[#161619]"
                              : "border-line bg-panel text-fg-muted hover:text-fg"
                          }`}
                        >
                          {isLimitOrder && tok.isNative ? "WETH" : tok.symbol}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Limit Chain Guard Prompt when a non-Ink source chain is selected */}
            {limitNeedsInkSource && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                <span>Limit orders apply to Ink (57073). Switch source to Ink before signing.</span>
                <button
                  type="button"
                  onClick={() => {
                    setPayChainId(SPOT_CHAIN_ID);
                    setPayTokenAddrOverride(null);
                  }}
                  className="shrink-0 rounded-md border border-amber-500/40 bg-panel px-2 py-1 text-[11px] font-semibold text-fg hover:bg-panel-2 cursor-pointer"
                >
                  Use Ink
                </button>
              </div>
            )}

            {/* Shared Order Amount Input & % Balance Chips */}
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-fg-muted">
                <span>
                  {side === "buy"
                    ? isCrossChainBuy
                      ? `Pay on ${activePayChain.shortLabel} (${activeOrderPayToken?.symbol ?? "ETH"})`
                      : `Spend (${activeOrderPayToken?.symbol ?? market.quote})`
                    : `Sell Amount (${activeOrderPayToken?.symbol ?? market.base})`}
                </span>
                <span className="font-mono text-[10px] text-fg-subtle">
                  {isLimitOrder
                    ? "Off-chain EIP-712"
                    : isCrossChainBuy
                      ? "LI.FI Bridge & Buy"
                      : "Market Execution"}
                </span>
              </label>
              <div className="relative">
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amountInput}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9.]/g, "");
                    if ((raw.match(/\./g) ?? []).length <= 1) setAmountInput(raw);
                  }}
                  className="input h-10 pr-16 font-mono tabular-nums text-sm font-semibold"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-fg-subtle">
                  {activeOrderPayToken?.symbol ?? (side === "buy" ? market.quote : market.base)}
                </span>
              </div>
            </div>

            {/* Quick Wallet Balance % Chips */}
            <div className="grid grid-cols-4 gap-1.5">
              {([25, 50, 75, 100] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  disabled={
                    !isConnected ||
                    !activeOrderPayToken?.decimalsReady ||
                    !payBalance ||
                    payBalance <= 0n
                  }
                  onClick={() => applyPct(pct)}
                  className="rounded-lg border border-line bg-panel-2 py-1.5 font-mono text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  {pct}%
                </button>
              ))}
            </div>

            {isLimitOrder ? (
              /* Real Off-Chain EIP-712 Limit Order Controls */
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-fg-muted">
                    <span>
                      Target Price ({limitQuoteDescriptor?.symbol ?? market.quote} / {market.base})
                    </span>
                    {limitRefPrice !== null && (
                      <span className="font-mono text-[10.5px] text-fg-subtle">
                        Mkt: {formatEditablePrice(limitRefPrice)}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      inputMode="decimal"
                      placeholder="0.00"
                      value={limitTargetPrice}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9.]/g, "");
                        if ((raw.match(/\./g) ?? []).length <= 1) setLimitTargetPrice(raw);
                      }}
                      className="input h-10 pr-16 font-mono tabular-nums text-sm font-semibold"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-fg-subtle">
                      {limitQuoteDescriptor?.symbol ?? market.quote}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {LIMIT_ORDER_RELATIVE_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        disabled={limitRefPrice === null}
                        onClick={() => {
                          if (limitRefPrice !== null) {
                            setLimitTargetPrice(applyRelativePricePct(limitRefPrice, p.pct));
                          }
                        }}
                        className="rounded-lg border border-line bg-panel-2 py-1 font-mono text-[11px] font-semibold text-fg-muted transition hover:border-slate-300 hover:text-fg disabled:opacity-40 dark:hover:border-white/20 cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Limit Summary & Expiry */}
                <div className="space-y-1.5 rounded-xl border border-line/70 bg-panel-2/50 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Min. Receive</span>
                    <span className="font-mono tabular-nums font-bold text-fg">
                      {limitMinAmountOut && limitReceiveToken?.decimalsReady
                        ? `${formatTokenBalance(limitMinAmountOut, limitReceiveToken.decimals)} ${limitReceiveToken.symbol}`
                        : "—"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Expiry</span>
                    <div className="inline-flex items-center gap-1">
                      {LIMIT_ORDER_EXPIRY_PRESETS.map((exp) => (
                        <button
                          key={exp.id}
                          type="button"
                          onClick={() => setLimitExpiryPreset(exp.id)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer ${
                            limitExpiryPreset === exp.id
                              ? "bg-slate-900 text-white dark:bg-white dark:text-[#07060A]"
                              : "border border-line bg-panel text-fg-subtle hover:text-fg"
                          }`}
                        >
                          {exp.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Protocol Fee</span>
                    <span className="font-mono text-[11px] text-fg-subtle">
                      {(DEFAULT_LIMIT_FEE_BPS / 100).toFixed(2)}% · Gasless Intent
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Network</span>
                    <span className="font-mono text-[11px] text-fg-subtle">Ink Mainnet (57073)</span>
                  </div>
                </div>

                {/* CA Trust & Gas Coverage Guardrails */}
                <div className="space-y-1.5 text-[11px]">
                  {limitTrust.hasOfficialInktus && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-sky-700 dark:text-sky-300">
                      <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-sky-500 text-[9px] font-bold text-white">
                        ✓
                      </span>
                      <span className="font-semibold">Official $INKTUS contract verified</span>
                    </div>
                  )}
                  {limitTrust.hasUnverifiedToken && baseToken && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-amber-800 dark:text-amber-200">
                      Unverified token CA ({shortAddress(baseToken.address, 4)}) — double-check before signing.
                    </div>
                  )}
                  {limitBelowMinUsd && (
                    <div className="rounded-lg border border-line bg-panel-2/70 px-2.5 py-1.5 text-fg-muted">
                      Est. order value under $10 — keeper fills prioritize orders covering Ink L2 gas.
                    </div>
                  )}
                  {!limitExecutorReady && (
                    <div className="rounded-lg border border-line bg-panel-2/60 px-2.5 py-1.5 text-fg-subtle">
                      Preview signing mode — set <span className="font-mono">NEXT_PUBLIC_LIMIT_EXECUTOR_ADDRESS</span> for approvals &amp; live keeper fills.
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Live Market Quote & Execution Breakdown */
              <>
                <div className="space-y-1.5 rounded-xl border border-line/70 bg-panel-2/50 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Est. Receive</span>
                    <span className="font-mono tabular-nums font-bold text-fg">
                      {isQuoting ? (
                        <span className="text-fg-subtle">Quoting…</span>
                      ) : quotedOutRaw !== undefined && receiveToken?.decimalsReady ? (
                        `~${formatTokenBalance(quotedOutRaw, receiveToken.decimals)} ${receiveToken.symbol}`
                      ) : (
                        "—"
                      )}
                    </span>
                  </div>

                  {!isV4Route && lifiQuoteQuery.data?.toAmountUSD && !lifiQuoteQuery.isError && debouncedIn > 0n && (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-fg-subtle">Est. Value</span>
                      <span className="font-mono tabular-nums text-fg-muted">
                        {formatUsdString(lifiQuoteQuery.data.toAmountUSD) ?? "—"}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Min. Received</span>
                    <span className="font-mono tabular-nums text-fg-muted">
                      {minOutRaw > 0n && receiveToken?.decimalsReady
                        ? `${formatTokenBalance(minOutRaw, receiveToken.decimals)} ${receiveToken.symbol}`
                        : "—"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Slippage</span>
                    <div className="inline-flex items-center gap-1">
                      {SLIPPAGE_PRESETS.map((bps) => (
                        <button
                          key={bps}
                          type="button"
                          onClick={() => setSlippageBps(bps)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer ${
                            slippageBps === bps
                              ? "bg-slate-900 text-white dark:bg-white dark:text-[#07060A]"
                              : "border border-line bg-panel text-fg-subtle hover:text-fg"
                          }`}
                        >
                          {(bps / 100).toFixed(bps === 50 ? 1 : 0)}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Route</span>
                    <span className="truncate font-mono text-[11px] text-fg-subtle">{routeDisplayLabel}</span>
                  </div>

                  {isCrossChainBuy && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-fg-muted">Est. Time</span>
                      <span className="font-mono text-[11px] text-fg-subtle">
                        {bridgeEtaLabel ?? (isQuoting ? "Estimating…" : "~30s")}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Network</span>
                    <span className="font-mono text-[11px] text-fg-subtle">
                      {isCrossChainBuy
                        ? `${activePayChain.name} → Ink (57073)`
                        : "Ink Mainnet (57073)"}
                    </span>
                  </div>
                </div>

                {/* Quote Error + Uniswap Fallback Link */}
                {quoteErrorMsg && (
                  <div className="space-y-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-700 dark:text-rose-200">
                    <div>{quoteErrorMsg}</div>
                    {uniswapFallbackUrl && (
                      <a
                        href={uniswapFallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
                      >
                        Swap on Uniswap ↗
                      </a>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <button
            type="submit"
            disabled={marketCtaDisabled}
            className={`mt-4 w-full rounded-xl py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
              marketCtaVariant === "connect"
                ? "bg-[#0F172A] text-white hover:bg-[#1E293B] dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90"
                : marketCtaVariant === "switch"
                  ? "bg-amber-500 text-[#07060A] hover:bg-amber-400"
                  : marketCtaVariant === "buy"
                    ? "bg-emerald-600 text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-[#07060A] dark:hover:bg-emerald-400"
                    : "bg-rose-600 text-white hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400"
            }`}
          >
            {marketCtaLabel}
          </button>
        </form>

          {/* Compact Collapsible Open Limit Orders Strip */}
          <OpenLimitOrdersStrip
            maker={address}
            filterTokenAddress={baseToken?.address}
            resolveCurrentPrice={() => limitRefPrice}
          />

          {/* Compact Holding / Value Box */}
          <div className="rounded-2xl border border-line bg-panel p-4">
            <div className="mb-2.5 flex items-center justify-between text-xs">
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
                Your {market.base} Position
              </span>
              {isConnected ? (
                <button
                  type="button"
                  onClick={refreshWalletState}
                  className="font-mono text-[11px] font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
                >
                  Refresh
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openConnectModal?.()}
                  className="font-mono text-[11px] font-semibold text-[#6D5CE7] hover:underline dark:text-[#9B8CFF] cursor-pointer"
                >
                  Connect wallet
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-line/70 bg-panel-2/55 p-3 font-mono tabular-nums">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-fg-subtle">Holding</div>
                <div className="mt-0.5 truncate text-sm font-bold text-fg">
                  {!isConnected
                    ? "—"
                    : baseToken?.decimalsReady
                      ? `${formatTokenBalance(activeBaseBalanceRaw, baseToken.decimals)} ${market.base}`
                      : "…"}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-fg-subtle">Value</div>
                <div className="mt-0.5 truncate text-sm font-bold text-fg">
                  {!isConnected
                    ? "—"
                    : activeHoldingValueUsd !== null
                      ? `$${fmtPrice(activeHoldingValueUsd, 2)}`
                      : "—"}
                </div>
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between px-0.5 font-mono text-[11px] text-fg-subtle">
              <span>Quote ({quoteToken?.symbol ?? market.quote})</span>
              <span className="text-fg-muted">
                {!isConnected
                  ? "Connect wallet"
                  : quoteToken?.decimalsReady
                    ? `${formatTokenBalance(activeQuoteBalanceRaw, quoteToken.decimals)} ${quoteToken.symbol}`
                    : "…"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCell({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div>
      <div className="text-[11px] font-medium text-fg-subtle">{label}</div>
      <div
        className={`font-mono tabular-nums text-xs sm:text-sm font-bold ${
          tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-fg"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function ChevronDown() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-fg-subtle"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
