"use client";

import Link from "next/link";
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
import { PairLogo } from "@/components/PairLogo";
import { useLiveMarkets, useLiveOrderbookAndTrades } from "@/components/LiveMarketProvider";
import { ShowcaseMarketChart } from "@/components/ShowcaseMarketChart";
import { inktusSwapRouterAbi } from "@/contracts/v4/InktusSwapRouterAbi";
import { inkMainnetV4Deployment } from "@/contracts/v4/inkMainnetDeployment";
import { getV4Config } from "@/contracts/v4Config";
import { useActiveChain } from "@/hooks/useActiveChain";
import { useDebounce } from "@/hooks/useDebounce";
import { useDexTokens } from "@/hooks/useDexTokens";
import { useTokens } from "@/hooks/useTokens";
import { useTxToast } from "@/hooks/useTxToast";
import { useV4Quote } from "@/hooks/useV4Quote";
import { explorerTx, inkMainnet } from "@/lib/chains";
import {
  dexPairToSpotMarket,
  lookupInkTokenByAddress,
  lookupToSpotMarket,
  type ExtendedSpotMarket,
  type TokenLookupResult,
} from "@/lib/dexTokens";
import {
  buildUniswapSwapUrl,
  ExternalSwapFetchError,
  fetchExternalSwapQuote,
  formatUsdString,
  LIFI_DIAMOND_INK,
  type ExternalSwapQuote,
} from "@/lib/externalSwap";
import { formatSmall, shortAddress } from "@/lib/format";
import {
  buildMockCandles,
  fmtCompactUsd,
  fmtPrice,
  SPOT_MARKETS,
  type MarketTimeframe,
} from "@/lib/showcaseMarkets";

const SPOT_CHAIN_ID = inkMainnet.id; // Ink Mainnet (57073)
const SLIPPAGE_PRESETS = [50, 100, 300] as const; // bps: 0.5%, 1%, 3%
const BPS = 10_000n;
const ETH_GAS_BUFFER = parseEther("0.0002");

const USDC_INK = inkMainnetV4Deployment.quoteTokens.USDC;
const USDT0_INK = inkMainnetV4Deployment.quoteTokens.USDT0;
const USDG_INK = inkMainnetV4Deployment.quoteTokens.USDG;
const WETH_INK = inkMainnetV4Deployment.external.weth9;
const KBTC_INK: Address = "0x73E0C0d45E048D25Fc26Fa3159b0aA04Bfa4Db98";
const KHYPE_INK: Address = "0xaD09CD20E513e4D8cB78036f77AB9afde8555929";

const CORE_SPOT_BASE_ADDRESS: Record<string, Address> = {
  "eth-usdc": zeroAddress,
  "kbtc-usdc": KBTC_INK,
  "khype-usdc": KHYPE_INK,
  "wnvdax-usdc": inkMainnetV4Deployment.quoteTokens.wNVDAx,
  "wspyx-usdc": inkMainnetV4Deployment.quoteTokens.wSPYx,
  "wtslax-usdc": inkMainnetV4Deployment.quoteTokens.wTSLAx,
  "waaplx-usdc": inkMainnetV4Deployment.quoteTokens.wAAPLx,
  "wpltrx-usdc": inkMainnetV4Deployment.quoteTokens.wPLTRx,
  "wspcxx-usdc": inkMainnetV4Deployment.quoteTokens.wSPCXx,
};

const KNOWN_DECIMALS_BY_ADDRESS: Record<string, number> = {
  [zeroAddress]: 18,
  [WETH_INK.toLowerCase()]: 18,
  [USDC_INK.toLowerCase()]: 6,
  [USDT0_INK.toLowerCase()]: 6,
  [USDG_INK.toLowerCase()]: 6,
  [inkMainnetV4Deployment.quoteTokens.wSPYx.toLowerCase()]: 18,
  [inkMainnetV4Deployment.quoteTokens.wNVDAx.toLowerCase()]: 18,
  [inkMainnetV4Deployment.quoteTokens.wTSLAx.toLowerCase()]: 18,
  [inkMainnetV4Deployment.quoteTokens.wAAPLx.toLowerCase()]: 18,
  [inkMainnetV4Deployment.quoteTokens.wSPCXx.toLowerCase()]: 18,
  [inkMainnetV4Deployment.quoteTokens.wPLTRx.toLowerCase()]: 18,
  [inkMainnetV4Deployment.quoteTokens.wNFLXx.toLowerCase()]: 18,
};

const CORE_TRACKED_ERC20S: Address[] = [
  USDC_INK,
  USDT0_INK,
  USDG_INK,
  WETH_INK,
  KBTC_INK,
  KHYPE_INK,
  inkMainnetV4Deployment.quoteTokens.wNVDAx,
  inkMainnetV4Deployment.quoteTokens.wSPYx,
  inkMainnetV4Deployment.quoteTokens.wTSLAx,
  inkMainnetV4Deployment.quoteTokens.wAAPLx,
  inkMainnetV4Deployment.quoteTokens.wPLTRx,
  inkMainnetV4Deployment.quoteTokens.wSPCXx,
];

const erc20Abi = parseAbi([
  "function decimals() view returns (uint8)",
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

export default function SpotPage() {
  const [marketId, setMarketId] = useState<string>(SPOT_MARKETS[0].id);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [pairFilter, setPairFilter] = useState<"all" | "spot" | "dex">("all");
  const [dexSort, setDexSort] = useState<"volume" | "liquidity" | "change">("volume");
  const [pairSearch, setPairSearch] = useState("");
  const [timeframe, setTimeframe] = useState<MarketTimeframe>("1H");
  const [bookTab, setBookTab] = useState<"book" | "trades">("book");
  const [bottomTab, setBottomTab] = useState<"balances" | "history" | "open">("balances");

  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [amountInput, setAmountInput] = useState<string>("");
  const [slippageBps, setSlippageBps] = useState<number>(100); // 1.0%
  const [stepLabel, setStepLabel] = useState<string | null>(null);
  const [history, setHistory] = useState<SpotFillRecord[]>([]);
  const [customSpotMarkets, setCustomSpotMarkets] = useState<ExtendedSpotMarket[]>([]);
  const [pastedLookupLoading, setPastedLookupLoading] = useState(false);
  const [pastedLookupResult, setPastedLookupResult] = useState<TokenLookupResult | null>(null);
  const [pastedLookupError, setPastedLookupError] = useState<string | null>(null);

  const pairMenuRef = useRef<HTMLDivElement>(null);
  const appliedQueryRef = useRef(false);

  const { address, isConnected, chainId: walletChainId } = useAccount();
  const activeChain = useActiveChain();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync, isPending: isSwitchingNetwork } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const runTx = useTxToast(SPOT_CHAIN_ID);

  const v4MainnetConfig = useMemo(() => getV4Config(SPOT_CHAIN_ID), []);
  const { tokens: v4Tokens, refetch: refetchV4Tokens } = useTokens();

  const wrongSpotNetwork = isConnected && walletChainId !== SPOT_CHAIN_ID;

  const { spots, status: feedStatus, isLoading: pricesLoading, getLivePrice } = useLiveMarkets();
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

  const allMarkets = useMemo<ExtendedSpotMarket[]>(() => {
    const seenIds = new Set<string>();
    const seenBaseAddrs = new Set<string>();
    const out: ExtendedSpotMarket[] = [];
    const combined: ExtendedSpotMarket[] = [...spots, ...dexSpotMarkets, ...customSpotMarkets];
    for (const m of combined) {
      const baseAddr = m.dexPair?.baseAddress?.toLowerCase();
      if (seenIds.has(m.id)) continue;
      if (m.id.startsWith("custom-") && baseAddr && seenBaseAddrs.has(baseAddr)) continue;
      seenIds.add(m.id);
      if (baseAddr) seenBaseAddrs.add(baseAddr);
      out.push(m);
    }
    return out;
  }, [spots, dexSpotMarkets, customSpotMarkets]);

  // Honor `?market=<id|pair|base>` deep-links once without fighting manual market selection
  useEffect(() => {
    if (appliedQueryRef.current || typeof window === "undefined") return;
    const requested = new URLSearchParams(window.location.search).get("market");
    if (!requested) {
      appliedQueryRef.current = true;
      return;
    }
    const key = requested.trim().toLowerCase();
    const found = allMarkets.find(
      (m) =>
        m.id.toLowerCase() === key ||
        m.pair.toLowerCase() === key ||
        m.base.toLowerCase() === key,
    );
    if (found) {
      setMarketId(found.id);
      appliedQueryRef.current = true;
    }
  }, [allMarkets]);

  const market: ExtendedSpotMarket = useMemo(
    () => allMarkets.find((m) => m.id === marketId) ?? spots[0],
    [allMarkets, marketId, spots],
  );

  // Clear amount when switching market or Buy/Sell side so quote/base inputs never mix
  useEffect(() => {
    setAmountInput("");
  }, [market.id, side]);

  useEffect(() => {
    if (!pairMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pairMenuRef.current && !pairMenuRef.current.contains(e.target as Node)) {
        setPairMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPairMenuOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pairMenuOpen]);

  const trimmedPairSearch = pairSearch.trim();
  const pastedLookupAddress = useMemo<Address | null>(() => {
    if (!pairMenuOpen || !isAddress(trimmedPairSearch)) return null;
    const low = trimmedPairSearch.toLowerCase();
    const alreadyExists = allMarkets.some(
      (m) =>
        m.dexPair?.baseAddress.toLowerCase() === low ||
        m.dexPair?.pairAddress.toLowerCase() === low ||
        CORE_SPOT_BASE_ADDRESS[m.id]?.toLowerCase() === low,
    );
    if (alreadyExists) return null;
    try {
      return getAddress(trimmedPairSearch);
    } catch {
      return null;
    }
  }, [pairMenuOpen, trimmedPairSearch, allMarkets]);

  useEffect(() => {
    if (!pastedLookupAddress) {
      setPastedLookupLoading(false);
      setPastedLookupResult(null);
      setPastedLookupError(null);
      return;
    }
    const controller = new AbortController();
    setPastedLookupLoading(true);
    setPastedLookupError(null);
    setPastedLookupResult(null);

    const timer = setTimeout(() => {
      void lookupInkTokenByAddress(pastedLookupAddress, controller.signal).then((res) => {
        if (controller.signal.aborted) return;
        setPastedLookupLoading(false);
        if (res.token) {
          setPastedLookupResult(res.token);
          setPastedLookupError(null);
        } else if (res.error) {
          setPastedLookupResult(null);
          setPastedLookupError(res.error);
        }
      });
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pastedLookupAddress]);

  const { data: pastedLookupBalance } = useReadContract({
    address: pastedLookupResult && isAddress(pastedLookupResult.address)
      ? getAddress(pastedLookupResult.address)
      : undefined,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: SPOT_CHAIN_ID,
    query: {
      enabled: !!address && !!pastedLookupResult && isAddress(pastedLookupResult.address),
      staleTime: 10_000,
    },
  });

  const handleImportSpotLookup = useCallback((lookup: TokenLookupResult) => {
    const imported = lookupToSpotMarket(lookup);
    setCustomSpotMarkets((prev) =>
      prev.some((m) => m.id === imported.id) ? prev : [imported, ...prev],
    );
    setMarketId(imported.id);
    setPairMenuOpen(false);
    setPairSearch("");
  }, []);

  // Resolve raw base & quote contract addresses on Ink Mainnet (57073) for the active market
  const marketAddresses = useMemo<{ baseAddress: Address | null; quoteAddress: Address | null }>(() => {
    if (market.isExternalDex && market.dexPair) {
      const baseAddr = isAddress(market.dexPair.baseAddress) ? getAddress(market.dexPair.baseAddress) : null;
      const quoteAddr = isAddress(market.dexPair.quoteAddress) ? getAddress(market.dexPair.quoteAddress) : null;
      return { baseAddress: baseAddr, quoteAddress: quoteAddr };
    }
    const baseAddr = CORE_SPOT_BASE_ADDRESS[market.id] ?? null;
    return { baseAddress: baseAddr, quoteAddress: USDC_INK };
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

  const payToken = side === "buy" ? quoteToken : baseToken;
  const receiveToken = side === "buy" ? baseToken : quoteToken;
  const decimalsReady = Boolean(payToken?.decimalsReady && receiveToken?.decimalsReady);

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

  const isV4Route = Boolean(matchedV4Token && v4MainnetConfig);
  const isUngraduatedMarket = market.hasDexPool === false;
  const activeSpender: Address | undefined = isV4Route ? v4MainnetConfig?.swapRouter : LIFI_DIAMOND_INK;
  const quoteScope: "quote" | "dex" = market.isExternalDex ? "dex" : "quote";

  const payBalance = payToken ? balanceByAddr.get(payToken.address.toLowerCase()) : undefined;

  // Real ERC-20 allowance for active input token & spender (`InktusSwapRouter` or `LiFiDiamond`)
  const { data: payAllowance, refetch: refetchPayAllowance } = useReadContract({
    address: payToken && !payToken.isNative ? payToken.address : undefined,
    abi: erc20Abi,
    functionName: "allowance",
    args: address && activeSpender ? [address, activeSpender] : undefined,
    chainId: SPOT_CHAIN_ID,
    query: {
      enabled: !!address && !!payToken && !payToken.isNative && !!activeSpender,
      refetchInterval: 5_000,
    },
  });

  // Exact-input raw amount & debounced live on-chain quote
  const amountInRaw = useMemo(
    () => (payToken?.decimalsReady ? safeParseUnits(amountInput, payToken.decimals) : undefined),
    [amountInput, payToken],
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
      decimalsReady &&
      debouncedIn > 0n,
    queryFn: ({ signal }) =>
      fetchExternalSwapQuote(
        {
          chainId: SPOT_CHAIN_ID,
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
      !wrongSpotNetwork &&
      payToken &&
      !payToken.isNative &&
      amountInRaw !== undefined &&
      amountInRaw > 0n &&
      (payAllowance ?? 0n) < amountInRaw,
  );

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
    void refetchPayAllowance();
    if (isV4Route) void refetchV4Tokens();
  }, [refetchEthBalance, refetchErc20Balances, refetchPayAllowance, isV4Route, refetchV4Tokens]);

  const candles = useMemo(
    () => buildMockCandles(market.seed, market.price, market.change24h, timeframe),
    [market.seed, market.price, market.change24h, timeframe],
  );
  const { orderbook, trades: recentTrades, flash } = useLiveOrderbookAndTrades({
    marketId: market.id,
    seed: market.seed,
    price: market.price,
    tickSize: market.tickSize,
    levels: 9,
  });

  const filteredMarkets = useMemo<ExtendedSpotMarket[]>(() => {
    const mergedDex: ExtendedSpotMarket[] = [...dexSpotMarkets];
    const seenDex = new Set(mergedDex.map((m) => m.id));
    for (const c of customSpotMarkets) {
      if (!seenDex.has(c.id)) {
        mergedDex.unshift(c);
        seenDex.add(c.id);
      }
    }
    const sortedDex = [...mergedDex].sort((a, b) => {
      if (dexSort === "liquidity") {
        return (b.dexPair?.liquidityUsd ?? 0) - (a.dexPair?.liquidityUsd ?? 0);
      }
      if (dexSort === "change") {
        return (b.change24h ?? -Infinity) - (a.change24h ?? -Infinity);
      }
      return (b.dexPair?.volume24hUsd ?? b.volume24hUsd ?? 0) - (a.dexPair?.volume24hUsd ?? a.volume24hUsd ?? 0);
    });
    const baseList: ExtendedSpotMarket[] =
      pairFilter === "spot"
        ? spots
        : pairFilter === "dex"
          ? sortedDex
          : [...spots, ...sortedDex];
    const q = pairSearch.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.base.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.sourceTag?.toLowerCase().includes(q) ?? false) ||
        (CORE_SPOT_BASE_ADDRESS[m.id]?.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.dexName.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.baseAddress.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.pairAddress.toLowerCase().includes(q) ?? false),
    );
  }, [customSpotMarkets, dexSort, dexSpotMarkets, pairFilter, pairSearch, spots]);

  const availableDisplay = !isConnected
    ? "Connect wallet"
    : !payToken?.decimalsReady
      ? "Loading…"
      : `${formatTokenBalance(payBalance, payToken.decimals)} ${payToken.symbol}`;

  const applyPct = (pct: 25 | 50 | 75 | 100) => {
    if (!isConnected || !payToken?.decimalsReady || payBalance === undefined || payBalance <= 0n) {
      return;
    }
    const spendable = payToken.isNative
      ? payBalance > ETH_GAS_BUFFER
        ? payBalance - ETH_GAS_BUFFER
        : 0n
      : payBalance;
    if (spendable <= 0n) {
      toast.error("Insufficient ETH balance after reserving gas.");
      return;
    }
    const part = pct === 100 ? spendable : (spendable * BigInt(pct)) / 100n;
    setAmountInput(formatExactInput(part, payToken.decimals));
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();

    // Limit orders are informational / coming soon — never mutate local fake state
    if (orderType === "limit") return;

    if (isUngraduatedMarket) {
      toast.error("No DEX pool yet (bonding curve / ungraduated).");
      return;
    }

    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }

    if (wrongSpotNetwork) {
      try {
        await switchChainAsync({ chainId: SPOT_CHAIN_ID });
      } catch {
        toast.error("Please switch your wallet to Ink Mainnet (57073) to trade.");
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
              time: nowStr,
            },
            ...prev,
          ]);
          setAmountInput("");
          setBottomTab("history");
          refreshWalletState();
        }
        return;
      }

      // Path B: Ink Mainnet Spot & Ink DEX swap via verified LiFiDiamond aggregator
      if (!payToken.isNative && (payAllowance ?? 0n) < amountInRaw) {
        if (
          lifiQuoteQuery.data &&
          lifiQuoteQuery.data.approvalAddress.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase()
        ) {
          toast.error("Approval target verification failed. Order cancelled.");
          return;
        }
        setStepLabel(`Approving ${payToken.symbol}…`);
        const appReceipt = await runTx(`Approve ${payToken.symbol}`, () =>
          writeContractAsync({
            address: payToken.address,
            abi: erc20Abi,
            functionName: "approve",
            args: [LIFI_DIAMOND_INK, amountInRaw],
            chainId: SPOT_CHAIN_ID,
          }),
        );
        if (appReceipt?.status !== "success") return;
        await refetchPayAllowance();
      }

      setStepLabel("Refreshing route…");
      let freshQuote: ExternalSwapQuote;
      try {
        freshQuote = await fetchExternalSwapQuote({
          chainId: SPOT_CHAIN_ID,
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

      // Client-side defense-in-depth router, approval, token, and ETH value verification
      let txValue: bigint;
      try {
        txValue = BigInt(freshQuote.tx.value || "0");
      } catch {
        toast.error("Invalid transaction value returned by quote provider.");
        return;
      }

      const expectedValue = payToken.isNative ? amountInRaw : 0n;
      if (
        freshQuote.tx.to.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase() ||
        freshQuote.approvalAddress.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase() ||
        freshQuote.fromToken.toLowerCase() !== payToken.address.toLowerCase() ||
        freshQuote.toToken.toLowerCase() !== receiveToken.address.toLowerCase() ||
        freshQuote.fromAmount !== amountInRaw.toString() ||
        !freshQuote.tx.data.startsWith("0x") ||
        freshQuote.tx.data.length <= 10 ||
        txValue !== expectedValue
      ) {
        toast.error("Router verification failed. Order cancelled for safety.");
        return;
      }

      const actionLabel = `${side === "buy" ? "Buy" : "Sell"} ${market.base}`;
      setStepLabel(`${actionLabel}…`);
      const receipt = await runTx(`${actionLabel} (${payToken.symbol} → ${receiveToken.symbol})`, () =>
        sendTransactionAsync({
          to: LIFI_DIAMOND_INK,
          data: freshQuote.tx.data,
          value: txValue,
          chainId: SPOT_CHAIN_ID,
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
            payText: `${formatTokenBalance(amountInRaw, payToken.decimals)} ${payToken.symbol}`,
            receiveText: `~${formatTokenBalance(freshOutBig, receiveToken.decimals)} ${receiveToken.symbol}`,
            routeLabel: `LI.FI · ${freshQuote.toolName}`,
            txHash: receipt.transactionHash,
            time: nowStr,
          },
          ...prev,
        ]);
        setAmountInput("");
        setBottomTab("history");
        refreshWalletState();
      }
    } catch {
      // handled by useTxToast / wallet rejection
    } finally {
      setStepLabel(null);
    }
  };

  // Real wallet balances table rows for the bottom Balances tab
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
    ];

    for (const s of spots) {
      const addr = CORE_SPOT_BASE_ADDRESS[s.id];
      if (!addr) continue;
      const low = addr.toLowerCase();
      const isNative = low === zeroAddress;
      const dec = isNative ? 18 : decimalsByAddr.get(low);
      rows.push({
        id: s.id,
        symbol: s.base,
        name: s.name,
        address: addr,
        decimals: dec ?? 18,
        decimalsReady: isNative || dec !== undefined,
        logo: s.logo,
        logoPadded: s.logoPadded,
        balanceRaw: balanceByAddr.get(low),
        usdPrice: s.price,
        marketIdToTrade: s.id,
      });
    }

    // Also include active Ink DEX base/quote tokens if they aren't already in the core table
    const seenAddrs = new Set(rows.map((r) => r.address.toLowerCase()));
    if (market.isExternalDex && baseToken && !seenAddrs.has(baseToken.address.toLowerCase())) {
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
    if (market.isExternalDex && quoteToken && !seenAddrs.has(quoteToken.address.toLowerCase())) {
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

    // Sort non-zero balances to the top when wallet is connected
    if (isConnected) {
      rows.sort((a, b) => {
        const aNonZero = (a.balanceRaw ?? 0n) > 0n ? 1 : 0;
        const bNonZero = (b.balanceRaw ?? 0n) > 0n ? 1 : 0;
        return bNonZero - aNonZero;
      });
    }

    return rows;
  }, [spots, balanceByAddr, decimalsByAddr, getLivePrice, market, baseToken, quoteToken, isConnected]);

  const isUp = (market.change24h ?? 0) >= 0;
  const activeFeedOffline = !market.isExternalDex && feedStatus === "offline";
  const activeFeedDelayed = market.isExternalDex
    ? !dexIsLive
    : feedStatus === "delayed" || feedStatus === "partial";

  const pending = stepLabel !== null;
  const routeDisplayLabel = isV4Route
    ? "Inktus v4 (Uniswap v4)"
    : lifiQuoteQuery.data
      ? `LI.FI · ${lifiQuoteQuery.data.toolName}`
      : "LI.FI · Ink DEX";

  const uniswapFallbackUrl =
    payToken && receiveToken
      ? buildUniswapSwapUrl(
          { address: payToken.address, isNative: payToken.isNative },
          { address: receiveToken.address, isNative: receiveToken.isNative },
        )
      : null;

  // Compute primary submit CTA text & enabled state for Market orders
  let marketCtaLabel = `${side === "buy" ? "Buy" : "Sell"} ${market.base} (Market)`;
  let marketCtaDisabled = false;
  let marketCtaVariant: "buy" | "sell" | "connect" | "switch" = side;

  if (isUngraduatedMarket) {
    marketCtaLabel = "No DEX pool yet";
    marketCtaDisabled = true;
  } else if (!isConnected) {
    marketCtaLabel = "Connect Wallet";
    marketCtaVariant = "connect";
    marketCtaDisabled = false;
  } else if (wrongSpotNetwork) {
    marketCtaLabel = isSwitchingNetwork ? "Switching to Ink Mainnet…" : "Switch to Ink Mainnet (57073)";
    marketCtaVariant = "switch";
    marketCtaDisabled = isSwitchingNetwork;
  } else if (pending) {
    marketCtaLabel = stepLabel;
    marketCtaDisabled = true;
  } else if (!decimalsReady) {
    marketCtaLabel = "Loading token metadata…";
    marketCtaDisabled = true;
  } else if (!amountInRaw || amountInRaw <= 0n) {
    marketCtaLabel = `Enter ${payToken?.symbol ?? "amount"}`;
    marketCtaDisabled = true;
  } else if (insufficientBalance) {
    marketCtaLabel = `Insufficient ${payToken?.symbol ?? ""} balance`;
    marketCtaDisabled = true;
  } else if (isQuoting) {
    marketCtaLabel = "Fetching live quote…";
    marketCtaDisabled = true;
  } else if (quoteErrorMsg || !quotedOutRaw || quotedOutRaw <= 0n) {
    marketCtaLabel = "No route available";
    marketCtaDisabled = true;
  } else if (needsApproval) {
    marketCtaLabel = `Approve ${payToken?.symbol} & ${side === "buy" ? "Buy" : "Sell"} ${market.base}`;
    marketCtaDisabled = false;
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Top Market Header & Price Stats Bar */}
      <div className="rounded-2xl border border-line bg-panel px-4 py-3.5 sm:px-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          {/* Pair Selector Dropdown */}
          <div className="flex flex-wrap items-center gap-3">
            <div ref={pairMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setPairMenuOpen((v) => !v)}
                aria-expanded={pairMenuOpen}
                className="inline-flex items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-3.5 py-2 text-left transition hover:border-slate-300 dark:hover:border-white/[0.22] cursor-pointer"
              >
                <PairLogo
                  logo={market.logo}
                  symbol={market.base}
                  padded={market.logoPadded}
                  size={26}
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-display text-base font-extrabold text-fg">{market.pair}</span>
                    {isUngraduatedMarket ? (
                      <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        Ungraduated
                      </span>
                    ) : (
                      <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-fg-muted">
                        {market.isExternalDex && market.dexPair ? market.dexPair.dexName : "Spot"}
                      </span>
                    )}
                    {market.sourceTag && market.sourceTag !== "Ink DEX" && (
                      <span className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5 text-[10px] font-semibold text-fg-subtle">
                        {market.sourceTag}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-fg-subtle">{market.name}</div>
                </div>
                <ChevronDown />
              </button>

              {pairMenuOpen && (
                <div className="absolute left-0 z-30 mt-2 w-[340px] sm:w-[460px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
                  <div className="space-y-2 border-b border-line p-2.5">
                    <input
                      className="input h-9 rounded-xl px-3 text-xs"
                      placeholder="Search symbol, DEX, or paste 0x address..."
                      value={pairSearch}
                      onChange={(e) => setPairSearch(e.target.value)}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl border border-line bg-panel-2 p-0.5 text-[11px] font-semibold">
                        {(
                          [
                            { id: "all", label: `All (${allMarkets.length})` },
                            { id: "spot", label: `Spot (${SPOT_MARKETS.length})` },
                            { id: "dex", label: `Ink DEX (${dexSpotMarkets.length})` },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setPairFilter(tab.id)}
                            className={`rounded-lg py-1 transition cursor-pointer ${
                              pairFilter === tab.id
                                ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                                : "text-fg-muted hover:text-fg"
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      {pairFilter !== "spot" && (
                        <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-panel-2 p-0.5 text-[10px] font-semibold">
                          {(
                            [
                              { id: "volume", label: "Vol" },
                              { id: "liquidity", label: "Liq" },
                              { id: "change", label: "24h" },
                            ] as const
                          ).map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setDexSort(s.id)}
                              className={`rounded px-1.5 py-0.5 transition cursor-pointer ${
                                dexSort === s.id
                                  ? "bg-panel text-fg shadow-xs dark:bg-white/[0.1] dark:text-white"
                                  : "text-fg-subtle hover:text-fg"
                              }`}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-line/70 bg-panel-2/40 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                    <span>Market</span>
                    <span className="hidden text-right sm:block">Liq / 24h Vol</span>
                    <span className="text-right">Price / 24h</span>
                  </div>
                  <div className="max-h-96 overflow-y-auto p-1.5">
                    {/* Paste-Address On-Chain / DEX Lookup */}
                    {pastedLookupAddress && (
                      <div className="mb-2 border-b border-line/70 pb-2">
                        <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                          Ink Mainnet Contract Lookup
                        </div>
                        {pastedLookupLoading ? (
                          <div className="flex items-center gap-2.5 rounded-xl border border-line bg-panel-2/60 px-3 py-2.5 text-xs text-fg-muted">
                            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-fg-subtle border-t-transparent" />
                            <span>
                              Looking up{" "}
                              <span className="font-mono">{shortAddress(pastedLookupAddress, 4)}</span>…
                            </span>
                          </div>
                        ) : pastedLookupResult ? (
                          <button
                            type="button"
                            onClick={() => handleImportSpotLookup(pastedLookupResult)}
                            className="w-full rounded-xl border border-line bg-panel-2/60 px-3 py-2.5 text-left transition hover:border-slate-300 hover:bg-panel-2 dark:hover:border-white/[0.18] cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <PairLogo
                                  logo={pastedLookupResult.logo}
                                  symbol={pastedLookupResult.symbol}
                                  padded={pastedLookupResult.logoPadded}
                                  size={24}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-sm font-bold text-fg">
                                      {pastedLookupResult.symbol}
                                      {pastedLookupResult.quoteSymbol
                                        ? ` / ${pastedLookupResult.quoteSymbol}`
                                        : ""}
                                    </span>
                                    <span className="shrink-0 rounded border border-line bg-panel px-1 py-0.5 text-[9px] font-semibold text-fg-muted">
                                      {pastedLookupResult.sourceTag}
                                    </span>
                                  </div>
                                  <div className="truncate text-[11px] text-fg-subtle">
                                    {pastedLookupResult.name} ·{" "}
                                    <span className="font-mono">
                                      {shortAddress(pastedLookupResult.address, 4)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <div className="shrink-0 text-right font-mono tabular-nums text-xs">
                                {pastedLookupResult.hasDexPool && pastedLookupResult.priceUsd ? (
                                  <>
                                    <div className="font-bold text-fg">
                                      ${fmtPrice(pastedLookupResult.priceUsd, pastedLookupResult.priceUsd < 0.01 ? 6 : 4)}
                                    </div>
                                    <div className="text-[10px] text-fg-subtle">
                                      Liq {fmtCompactUsd(pastedLookupResult.liquidityUsd)}
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                                    No pool
                                  </div>
                                )}
                                {address && pastedLookupBalance !== undefined && (
                                  <div className="text-[10px] text-fg-muted">
                                    Bal: {formatTokenBalance(pastedLookupBalance, pastedLookupResult.decimals)}
                                  </div>
                                )}
                              </div>
                            </div>
                            {!pastedLookupResult.hasDexPool && (
                              <div className="mt-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                No DEX pool yet (bonding curve / ungraduated)
                              </div>
                            )}
                          </button>
                        ) : pastedLookupError ? (
                          <div className="rounded-xl border border-line bg-panel-2/40 px-3 py-2 text-xs text-fg-muted">
                            {pastedLookupError}
                          </div>
                        ) : null}
                      </div>
                    )}

                    {dexLoading && pairFilter === "dex" ? (
                      <div className="space-y-1.5 p-2">
                        {Array.from({ length: 6 }).map((_, idx) => (
                          <div key={idx} className="h-11 animate-pulse rounded-xl bg-panel-2/70" />
                        ))}
                      </div>
                    ) : filteredMarkets.length === 0 ? (
                      !pastedLookupAddress ? (
                        <div className="px-3 py-6 text-center text-xs text-fg-subtle">
                          No matching pairs found. Paste any Ink Mainnet 0x token address to look it up.
                        </div>
                      ) : null
                    ) : (
                      filteredMarkets.map((m) => {
                        const active = m.id === market.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setMarketId(m.id);
                              setPairMenuOpen(false);
                              setPairSearch("");
                            }}
                            className={`grid w-full grid-cols-[1fr_auto] sm:grid-cols-[1fr_auto_auto] items-center gap-3 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                              active
                                ? "bg-slate-900/[0.08] text-fg dark:bg-white/[0.08] dark:text-white"
                                : "hover:bg-panel-2"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={22} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-bold text-fg">{m.pair}</span>
                                  {m.hasDexPool === false ? (
                                    <span className="shrink-0 rounded border border-amber-500/35 bg-amber-500/10 px-1 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                                      No pool
                                    </span>
                                  ) : m.isExternalDex && m.dexPair ? (
                                    <span className="shrink-0 rounded border border-line bg-panel-2 px-1 py-0.5 text-[9px] font-semibold text-fg-muted">
                                      {m.dexPair.dexName}
                                    </span>
                                  ) : null}
                                  {m.sourceTag && m.sourceTag !== "Ink DEX" && (
                                    <span className="shrink-0 rounded border border-line bg-panel px-1 py-0.5 text-[9px] font-semibold text-fg-subtle">
                                      {m.sourceTag}
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[11px] text-fg-subtle sm:hidden">
                                  {m.isExternalDex && m.dexPair
                                    ? `Liq ${fmtCompactUsd(m.dexPair.liquidityUsd)} · Vol ${fmtCompactUsd(m.dexPair.volume24hUsd)}`
                                    : m.category}
                                </div>
                                <div className="hidden truncate text-[11px] text-fg-subtle sm:block">
                                  {m.isExternalDex && m.dexPair ? m.dexPair.baseName : m.category}
                                </div>
                              </div>
                            </div>
                            <div className="hidden shrink-0 text-right font-mono tabular-nums text-[11px] sm:block">
                              <div className="font-semibold text-fg-muted">
                                {m.isExternalDex && m.dexPair
                                  ? fmtCompactUsd(m.dexPair.liquidityUsd > 0 ? m.dexPair.liquidityUsd : null)
                                  : "—"}
                              </div>
                              <div className="text-[10px] text-fg-subtle">
                                {fmtCompactUsd(
                                  m.isExternalDex && m.dexPair
                                    ? m.dexPair.volume24hUsd > 0
                                      ? m.dexPair.volume24hUsd
                                      : null
                                    : m.volume24hUsd,
                                )}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono tabular-nums text-xs">
                              <div className="font-bold text-fg">
                                {m.price !== null ? `$${fmtPrice(m.price, m.priceDecimals)}` : "—"}
                              </div>
                              <div
                                className={
                                  m.change24h === null
                                    ? "text-fg-subtle"
                                    : m.change24h >= 0
                                      ? "text-up"
                                      : "text-down"
                                }
                              >
                                {m.change24h !== null
                                  ? `${m.change24h >= 0 ? "+" : ""}${m.change24h.toFixed(2)}%`
                                  : "—"}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-line bg-panel-2/60 px-3 py-1.5 text-[10px] text-fg-subtle">
                    <span>
                      Ink Mainnet DEX · Sorted by{" "}
                      {dexSort === "liquidity" ? "Liquidity" : dexSort === "change" ? "24h %" : "24h Vol"}
                    </span>
                    <div className="inline-flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-fg-muted">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            dexIsLive ? "bg-emerald-500 dark:bg-emerald-400" : "bg-amber-500"
                          }`}
                        />
                        {dexSource === "geckoterminal"
                          ? "GeckoTerminal"
                          : dexSource === "dexscreener"
                            ? "DexScreener"
                            : "Delayed"}
                      </span>
                      <button
                        type="button"
                        onClick={() => void refetchDex()}
                        disabled={dexFetching}
                        className="font-semibold text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
                      >
                        {dexFetching ? "…" : "Refresh"}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Live Last Price */}
            <div className="pl-1">
              <div
                className={`font-mono tabular-nums text-xl sm:text-2xl font-extrabold tracking-tight transition-colors duration-300 ${
                  market.price === null
                    ? "text-fg-subtle"
                    : flash === "up"
                      ? "text-up"
                      : flash === "down"
                        ? "text-down"
                        : isUp
                          ? "text-up"
                          : "text-down"
                }`}
              >
                {market.price !== null ? (
                  `$${fmtPrice(market.price, market.priceDecimals)}`
                ) : pricesLoading ? (
                  <span className="inline-block h-6 w-24 animate-pulse rounded-md bg-panel-2" />
                ) : (
                  "—"
                )}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-fg-subtle">
                {market.price !== null
                  ? `Spread $${fmtPrice(orderbook.spread, market.priceDecimals)} (${orderbook.spreadPct.toFixed(2)}%)`
                  : "Spread —"}
              </div>
            </div>
          </div>

          {/* 24h Market Stats Strip */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4 xl:flex xl:items-center xl:gap-6">
            <StatCell
              label="24h Change"
              value={
                market.change24h !== null
                  ? `${isUp ? "+" : ""}${market.change24h.toFixed(2)}%`
                  : "—"
              }
              tone={market.change24h === null ? undefined : isUp ? "up" : "down"}
            />
            {market.isExternalDex && market.dexPair ? (
              <>
                <StatCell label="Liquidity" value={fmtCompactUsd(market.dexPair.liquidityUsd)} />
                <StatCell label="24h Volume" value={fmtCompactUsd(market.dexPair.volume24hUsd)} />
                <div>
                  <div className="text-[11px] font-medium text-fg-subtle">Pool ({market.dexPair.dexName})</div>
                  <a
                    href={market.dexPair.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-xs sm:text-sm font-bold text-ink-600 hover:underline dark:text-ink-300"
                  >
                    {shortAddress(market.dexPair.pairAddress, 4)} ↗
                  </a>
                </div>
              </>
            ) : (
              <>
                <StatCell
                  label="24h High"
                  value={market.high24h !== null ? `$${fmtPrice(market.high24h, market.priceDecimals)}` : "—"}
                />
                <StatCell
                  label="24h Low"
                  value={market.low24h !== null ? `$${fmtPrice(market.low24h, market.priceDecimals)}` : "—"}
                />
                <StatCell label="24h Volume" value={fmtCompactUsd(market.volume24hUsd)} />
              </>
            )}
            <div className="col-span-2 flex items-center gap-2 sm:col-span-4 xl:col-span-1">
              {(activeFeedOffline || activeFeedDelayed) && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    activeFeedOffline
                      ? "border-rose-500/35 bg-rose-500/10 text-down"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      activeFeedOffline ? "bg-rose-500" : "bg-amber-500"
                    }`}
                  />
                  {activeFeedOffline ? "Offline" : "Delayed"}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-[11px] font-semibold text-fg-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    activeFeedOffline
                      ? "bg-rose-500"
                      : activeFeedDelayed
                        ? "bg-amber-500"
                        : "bg-emerald-500 dark:bg-emerald-400"
                  }`}
                />
                {market.isExternalDex ? "Ink DEX" : "Spot"}
              </span>
              <Link
                href="/swap"
                className="rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:hover:border-white/[0.22]"
              >
                Swap →
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Column Trading Grid: Chart (6) | Orderbook (3) | Buy/Sell Ticket (3) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Candlestick / Area Chart */}
        <div className="xl:col-span-6">
          <ShowcaseMarketChart
            pair={market.pair}
            candles={candles}
            priceDecimals={market.priceDecimals}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            markPrice={market.price}
            loading={pricesLoading && !market.isExternalDex}
            offline={activeFeedOffline}
          />
        </div>

        {/* Middle: Bid/Ask Orderbook + Recent Trades */}
        <div className="flex flex-col rounded-2xl border border-line bg-panel p-3.5 sm:p-4 xl:col-span-3">
          <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5">
            <div className="flex items-center gap-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setBookTab("book")}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  bookTab === "book"
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Orderbook
              </button>
              <button
                type="button"
                onClick={() => setBookTab("trades")}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  bookTab === "trades"
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Trades
              </button>
            </div>
            <span className="font-mono text-[11px] text-fg-subtle">{market.quote}</span>
          </div>

          {bookTab === "book" ? (
            <div className="flex flex-1 flex-col justify-between font-mono tabular-nums text-xs">
              <div className="mb-1.5 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Price</span>
                <span className="text-right">Size ({market.base})</span>
                <span className="text-right">Total</span>
              </div>

              {/* Asks */}
              <div className="space-y-0.5">
                {orderbook.asks.map((lvl, idx) => (
                  <div
                    key={`ask-${idx}`}
                    className="relative grid w-full grid-cols-3 items-center overflow-hidden rounded px-1.5 py-1 text-left"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 bg-rose-500/12"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="relative z-10 font-semibold text-down">
                      {fmtPrice(lvl.price, market.priceDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg">
                      {lvl.size.toFixed(market.sizeDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg-subtle">
                      {lvl.total.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Mid Spread Bar */}
              <div className="my-2 flex items-center justify-between rounded-lg border border-line/70 bg-panel-2/70 px-2.5 py-1.5">
                <span
                  className={`text-sm font-extrabold ${
                    market.price === null ? "text-fg-subtle" : isUp ? "text-up" : "text-down"
                  }`}
                >
                  {market.price !== null ? `$${fmtPrice(market.price, market.priceDecimals)}` : "—"}
                </span>
                <span className="text-[11px] text-fg-subtle">
                  {market.price !== null ? `Spread ${orderbook.spreadPct.toFixed(2)}%` : "—"}
                </span>
              </div>

              {/* Bids */}
              <div className="space-y-0.5">
                {orderbook.bids.map((lvl, idx) => (
                  <div
                    key={`bid-${idx}`}
                    className="relative grid w-full grid-cols-3 items-center overflow-hidden rounded px-1.5 py-1 text-left"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 bg-emerald-500/12"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="relative z-10 font-semibold text-up">
                      {fmtPrice(lvl.price, market.priceDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg">
                      {lvl.size.toFixed(market.sizeDecimals)}
                    </span>
                    <span className="relative z-10 text-right text-fg-subtle">
                      {lvl.total.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="font-mono tabular-nums text-xs">
              <div className="mb-1.5 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Price</span>
                <span className="text-right">Size</span>
                <span className="text-right">Time</span>
              </div>
              <div className="max-h-[340px] space-y-1 overflow-y-auto pr-0.5">
                {recentTrades.map((t) => (
                  <div key={t.id} className="grid grid-cols-3 items-center py-0.5">
                    <span className={t.side === "buy" ? "font-semibold text-up" : "font-semibold text-down"}>
                      {fmtPrice(t.price, market.priceDecimals)}
                    </span>
                    <span className="text-right text-fg">{t.size.toFixed(market.sizeDecimals)}</span>
                    <span className="text-right text-fg-subtle">{t.time}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: On-Chain Market Buy / Sell Order Form */}
        <form
          onSubmit={handleSubmitOrder}
          className="flex flex-col justify-between rounded-2xl border border-line bg-panel p-4 xl:col-span-3"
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

            {/* Market / Limit (Coming Soon) Tabs */}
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
                  onClick={() => setOrderType("limit")}
                  className={`inline-flex items-center gap-1 transition cursor-pointer ${
                    orderType === "limit"
                      ? "font-bold text-fg"
                      : "text-fg-subtle hover:text-fg"
                  }`}
                >
                  Limit
                  <span className="rounded border border-line bg-panel-2 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-fg-subtle">
                    Soon
                  </span>
                </button>
              </div>
              <span className="truncate font-mono text-[11px] text-fg-subtle">
                Avail: {availableDisplay}
              </span>
            </div>

            {/* Ungraduated / No DEX Pool Notice */}
            {isUngraduatedMarket && orderType === "market" && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-800 dark:text-amber-200">
                <div className="font-semibold">No DEX pool yet (bonding curve / ungraduated)</div>
                <p className="mt-0.5 opacity-90">
                  <span className="font-mono font-semibold">{market.base}</span> exists on Ink Mainnet
                  but does not have active graduated DEX liquidity yet.
                </p>
              </div>
            )}

            {/* Wrong Network Prompt Banner */}
            {wrongSpotNetwork && orderType === "market" && !isUngraduatedMarket && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                Connected to chain #{walletChainId}. Switch to <b>Ink Mainnet (57073)</b> to execute Spot trades.
              </div>
            )}

            {orderType === "limit" ? (
              /* Limit Order Coming Soon Panel (no fake local order submission) */
              <div className="space-y-3 rounded-xl border border-dashed border-line bg-panel-2/40 p-4 text-center">
                <div className="inline-flex items-center rounded-full border border-line bg-panel px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
                  Limit Orders · Coming Soon
                </div>
                <p className="text-xs leading-relaxed text-fg-muted">
                  On-chain limit orders require our upcoming Ink L2 orderbook settlement integration. Use{" "}
                  <strong className="text-fg">Market</strong> orders to execute real on-chain swaps right now.
                </p>
                <button
                  type="button"
                  onClick={() => setOrderType("market")}
                  className="inline-flex items-center justify-center rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:hover:border-white/[0.2] cursor-pointer"
                >
                  Switch to Market Order
                </button>
              </div>
            ) : (
              /* Real On-Chain Market Order Inputs */
              <>
                <div>
                  <label className="mb-1 flex items-center justify-between text-xs font-medium text-fg-muted">
                    <span>
                      {side === "buy"
                        ? `Spend (${payToken?.symbol ?? market.quote})`
                        : `Sell Amount (${payToken?.symbol ?? market.base})`}
                    </span>
                    <span className="font-mono text-[10px] text-fg-subtle">Market Execution</span>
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
                      {payToken?.symbol ?? (side === "buy" ? market.quote : market.base)}
                    </span>
                  </div>
                </div>

                {/* Quick Wallet Balance % Chips */}
                <div className="grid grid-cols-4 gap-1.5">
                  {([25, 50, 75, 100] as const).map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={!isConnected || !payToken?.decimalsReady || !payBalance || payBalance <= 0n}
                      onClick={() => applyPct(pct)}
                      className="rounded-lg border border-line bg-panel-2 py-1.5 font-mono text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                    >
                      {pct}%
                    </button>
                  ))}
                </div>

                {/* Live Quote & Execution Breakdown */}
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

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-muted">Network</span>
                    <span className="font-mono text-[11px] text-fg-subtle">Ink Mainnet (57073)</span>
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

          {orderType === "limit" ? (
            <button
              type="button"
              disabled
              className="mt-4 w-full cursor-not-allowed rounded-xl border border-line bg-panel-2 py-3 text-sm font-bold text-fg-subtle opacity-70"
            >
              Limit Orders Coming Soon
            </button>
          ) : (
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
          )}
        </form>
      </div>

      {/* Bottom Balances, On-Chain Fills & Open Orders Panel */}
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "balances", label: "Wallet Balances" },
                { id: "history", label: `Order History (${history.length})` },
                { id: "open", label: "Open Orders (Soon)" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBottomTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  bottomTab === t.id
                    ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {isConnected && (
            <button
              type="button"
              onClick={refreshWalletState}
              className="text-xs font-semibold text-fg-muted transition hover:text-fg cursor-pointer"
            >
              Refresh balances
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          {bottomTab === "balances" ? (
            !isConnected ? (
              <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
                <p className="text-sm text-fg-muted">
                  Connect your wallet to view live Ink Mainnet (57073) token balances and execute Market orders.
                </p>
                <button
                  type="button"
                  onClick={() => openConnectModal?.()}
                  className="rounded-full bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90 cursor-pointer"
                >
                  Connect Wallet
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[540px] text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                    <th className="px-4 py-2.5">Asset</th>
                    <th className="px-3 py-2.5 text-right">Wallet Balance</th>
                    <th className="px-3 py-2.5 text-right">Est. Value (USD)</th>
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
                              onClick={() => setMarketId(row.marketIdToTrade!)}
                              className="text-xs font-semibold text-ink-600 hover:underline dark:text-ink-300 cursor-pointer"
                            >
                              Trade
                            </button>
                          ) : (
                            <span className="text-xs text-fg-subtle">Quote asset</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          ) : bottomTab === "open" ? (
            <div className="px-4 py-9 text-center text-sm text-fg-subtle">
              On-chain limit orders are coming soon. Market Buy/Sell orders settle directly on Ink Mainnet (57073).
            </div>
          ) : (
            <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  <th className="px-4 py-2.5">Pair</th>
                  <th className="px-3 py-2.5">Side</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5">Route</th>
                  <th className="px-3 py-2.5 text-right">Tx</th>
                  <th className="px-4 py-2.5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 font-mono tabular-nums">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center font-sans text-sm text-fg-subtle">
                      No confirmed on-chain Spot orders in this session yet.
                    </td>
                  </tr>
                ) : (
                  history.map((o) => (
                    <tr key={o.id} className="hover:bg-panel-2/60">
                      <td className="px-4 py-2.5 font-sans font-bold text-fg">{o.pair}</td>
                      <td className="px-3 py-2.5 font-sans">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-bold uppercase ${
                            o.side === "buy"
                              ? "bg-emerald-500/12 text-up"
                              : "bg-rose-500/12 text-down"
                          }`}
                        >
                          {o.side}
                        </span>
                        <span className="ml-1.5 text-xs text-fg-subtle">Market</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-fg">{o.payText}</td>
                      <td className="px-3 py-2.5 text-right text-fg">{o.receiveText}</td>
                      <td className="px-3 py-2.5 font-sans text-xs text-fg-muted">{o.routeLabel}</td>
                      <td className="px-3 py-2.5 text-right">
                        <a
                          href={explorerTx(SPOT_CHAIN_ID, o.txHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-ink-600 hover:underline dark:text-ink-300"
                        >
                          {shortAddress(o.txHash, 4)} ↗
                        </a>
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs text-fg-subtle">{o.time}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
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
