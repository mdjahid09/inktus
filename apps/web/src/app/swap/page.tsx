"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
import { useConnectModal } from "@rainbow-me/rainbowkit";
import {
  formatEther,
  formatUnits,
  getAddress,
  isAddress,
  parseAbi,
  parseEther,
  parseEventLogs,
  parseUnits,
  zeroAddress,
  type Address,
} from "viem";
import { isHiddenToken } from "@/config/tokenBadges";
import { inktusSwapRouterAbi } from "@/contracts/v4/InktusSwapRouterAbi";
import { inktusTaxHookAbi } from "@/contracts/v4/InktusTaxHookAbi";
import { inktusTokenAbi } from "@/contracts/v4/InktusTokenAbi";
import { mockXStockAbi } from "@/contracts/v4/MockXStockAbi";
import { poolManagerAbi } from "@/contracts/v4/UniswapV4Abis";
import { useActiveChain } from "@/hooks/useActiveChain";
import { useDebounce } from "@/hooks/useDebounce";
import { useDexTokens } from "@/hooks/useDexTokens";
import { useLiveEthPrice } from "@/hooks/useEthPrice";
import { useTokens, type V4TokenInfo } from "@/hooks/useTokens";
import { useTxToast } from "@/hooks/useTxToast";
import { useV4Quote } from "@/hooks/useV4Quote";
import { ChainIcon } from "@/components/ChainIcon";
import { PairLogo } from "@/components/PairLogo";
import { TokenAvatar } from "@/components/TokenAvatar";
import {
  TokenSelectModal,
  type SwapAsset,
  type TokenSelectOption,
} from "@/components/TokenSelectModal";
import {
  compact,
  formatQuoteUnits,
  formatSmall,
  formatTaxBps,
  formatTokenAmount,
  formatUsd,
  shortAddress,
} from "@/lib/format";
import { getChain } from "@/lib/chains";
import { lookupInkTokenByAddress } from "@/lib/dexTokens";
import {
  BRIDGE_SOURCE_OPTIONS,
  buildUniswapSwapUrl,
  CROSS_CHAIN_OPTIONS,
  EXTERNAL_SWAP_CHAIN_ID,
  ExternalSwapFetchError,
  fetchExternalSwapQuote,
  formatBridgeEta,
  formatUsdString,
  getCrossChainOption,
  LIFI_DIAMOND_INK,
  type ChainPaymentToken,
  type CrossChainId,
  type ExternalSwapQuote,
} from "@/lib/externalSwap";
import { decodeMetadata } from "@/lib/metadata";
import { isStableQuoteSymbol, previewHookTax } from "@/lib/v4";

const SLIPPAGE_PRESETS = [50, 100, 300] as const; // bps: 0.5%, 1%, 3%
const BPS = 10_000n;
const ETH_GAS_BUFFER = parseEther("0.0002");
const ERC20_DECIMALS_ABI = parseAbi(["function decimals() view returns (uint8)"]);

type SwapRoute =
  | { kind: "direct-buy"; token: V4TokenInfo; quote: SwapAsset }
  | { kind: "direct-sell"; token: V4TokenInfo; quote: SwapAsset }
  | { kind: "two-hop"; sellToken: V4TokenInfo; buyToken: V4TokenInfo; viaQuote: SwapAsset }
  | { kind: "external-aggregator"; from: SwapAsset; to: SwapAsset; scope: "quote" | "dex" }
  | { kind: "external-fallback"; from: SwapAsset; to: SwapAsset }
  | { kind: "ungraduated"; asset: SwapAsset };

function resolveRoute(
  pay: SwapAsset | undefined,
  receive: SwapAsset | undefined,
  assetById: Map<string, SwapAsset>,
  chainId: number,
): SwapRoute | null {
  if (!pay || !receive || pay.id === receive.id) return null;

  if (pay.hasDexPool === false) return { kind: "ungraduated", asset: pay };
  if (receive.hasDexPool === false) return { kind: "ungraduated", asset: receive };

  if (
    (pay.kind === "quote" || pay.kind === "external") &&
    (receive.kind === "quote" || receive.kind === "external")
  ) {
    if (chainId === EXTERNAL_SWAP_CHAIN_ID) {
      const scope = pay.kind === "external" || receive.kind === "external" ? "dex" : "quote";
      return { kind: "external-aggregator", from: pay, to: receive, scope };
    }
    return { kind: "external-fallback", from: pay, to: receive };
  }

  if (pay.kind === "quote" && receive.kind === "token" && receive.tokenInfo) {
    if (receive.tokenInfo.quoteCurrency.toLowerCase() === pay.id) {
      return { kind: "direct-buy", token: receive.tokenInfo, quote: pay };
    }
    return null;
  }

  if (pay.kind === "token" && pay.tokenInfo && receive.kind === "quote") {
    if (pay.tokenInfo.quoteCurrency.toLowerCase() === receive.id) {
      return { kind: "direct-sell", token: pay.tokenInfo, quote: receive };
    }
    return null;
  }

  if (pay.kind === "token" && pay.tokenInfo && receive.kind === "token" && receive.tokenInfo) {
    const qA = pay.tokenInfo.quoteCurrency.toLowerCase();
    const qB = receive.tokenInfo.quoteCurrency.toLowerCase();
    if (qA === qB) {
      const viaQuote = assetById.get(qA);
      if (viaQuote) {
        return { kind: "two-hop", sellToken: pay.tokenInfo, buyToken: receive.tokenInfo, viaQuote };
      }
    }
  }

  return null;
}

function safeParseUnits(value: string, decimals: number): bigint | undefined {
  if (!value.trim()) return 0n;
  try {
    return parseUnits(value.trim(), decimals);
  } catch {
    return undefined;
  }
}

function SwapContent() {
  const searchParams = useSearchParams();
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { chainId, v4, wrongNetwork } = useActiveChain();
  const { tokens: rawTokens, isLoading: tokensLoading, refetch: refetchTokens } = useTokens();
  const tokens = useMemo(() => rawTokens.filter((t) => !isHiddenToken(t)), [rawTokens]);
  const { pairs: dexPairs } = useDexTokens();
  const liveEthUsd = useLiveEthPrice();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const runTx = useTxToast(chainId);

  const [importedAssets, setImportedAssets] = useState<SwapAsset[]>([]);

  // Read exact on-chain ERC-20 decimals for graduated Ink Mainnet DEX tokens whose decimals aren't static
  const externalDexAddresses = useMemo<Address[]>(() => {
    if (chainId !== EXTERNAL_SWAP_CHAIN_ID) return [];
    const seen = new Set<string>(
      (v4?.quoteCurrencies ?? []).map((q) => q.address.toLowerCase()),
    );
    const out: Address[] = [];
    for (const p of dexPairs) {
      if (!isAddress(p.baseAddress)) continue;
      const checksum = getAddress(p.baseAddress);
      const low = checksum.toLowerCase();
      if (low === zeroAddress || seen.has(low)) continue;
      seen.add(low);
      out.push(checksum);
    }
    return out;
  }, [chainId, v4, dexPairs]);

  const { data: extDecimalsResults } = useReadContracts({
    contracts: externalDexAddresses.map((addr) => ({
      address: addr,
      abi: ERC20_DECIMALS_ABI,
      functionName: "decimals" as const,
      chainId: EXTERNAL_SWAP_CHAIN_ID,
    })),
    query: { enabled: externalDexAddresses.length > 0, staleTime: Infinity },
  });

  const extDecimalsByAddr = useMemo(() => {
    const map = new Map<string, number>();
    externalDexAddresses.forEach((addr, idx) => {
      const res = extDecimalsResults?.[idx];
      if (res?.status === "success" && typeof res.result === "number" && Number.isInteger(res.result)) {
        map.set(addr.toLowerCase(), res.result);
      }
    });
    return map;
  }, [externalDexAddresses, extDecimalsResults]);

  // Build unified SwapAsset catalog: native ETH + allowlisted quotes + graduated Ink DEX tokens + imported tokens + Inktus v4 pools
  const allAssets = useMemo<SwapAsset[]>(() => {
    const quotes: SwapAsset[] = (v4?.quoteCurrencies ?? []).map((q) => ({
      id: q.address.toLowerCase(),
      address: q.address,
      symbol: q.symbol,
      name: q.name,
      decimals: q.decimals,
      kind: "quote",
      isNative: q.isNative,
      logo: q.logo,
      logoPadded: q.logoPadded,
      hasDexPool: true,
    }));

    const launched: SwapAsset[] = tokens.map((t) => {
      const meta = decodeMetadata(t.metadataURI);
      return {
        id: t.token.toLowerCase(),
        address: t.token,
        symbol: t.symbol,
        name: t.name,
        decimals: 18,
        kind: "token",
        isNative: false,
        image: meta?.image,
        tokenInfo: t,
        hasDexPool: true,
      };
    });

    const seenIds = new Set<string>([...quotes.map((q) => q.id), ...launched.map((l) => l.id)]);
    const externals: SwapAsset[] = [];

    if (chainId === EXTERNAL_SWAP_CHAIN_ID) {
      for (const p of dexPairs) {
        if (!isAddress(p.baseAddress)) continue;
        const checksum = getAddress(p.baseAddress);
        const low = checksum.toLowerCase();
        if (low === zeroAddress || seenIds.has(low)) continue;
        seenIds.add(low);
        const resolvedDecimals = extDecimalsByAddr.get(low) ?? p.baseDecimals ?? 18;
        externals.push({
          id: low,
          address: checksum,
          symbol: p.baseSymbol,
          name: p.baseName,
          decimals: resolvedDecimals,
          kind: "external",
          isNative: false,
          logo: p.logo,
          logoPadded: p.logoPadded,
          sourceTag: p.sourceTag ?? "Ink DEX",
          venueTag: p.venueTag,
          priceUsd: p.priceUsd > 0 ? p.priceUsd : null,
          liquidityUsd: p.liquidityUsd > 0 ? p.liquidityUsd : null,
          dexName: p.dexName,
          hasDexPool: true,
        });
      }

      for (const imp of importedAssets) {
        if (seenIds.has(imp.id)) continue;
        seenIds.add(imp.id);
        externals.push(imp);
      }
    }

    return [...quotes, ...externals, ...launched];
  }, [v4, tokens, chainId, dexPairs, extDecimalsByAddr, importedAssets]);

  const assetById = useMemo(() => {
    const m = new Map<string, SwapAsset>();
    for (const a of allAssets) m.set(a.id, a);
    return m;
  }, [allAssets]);

  const [mode, setMode] = useState<"swap" | "bridge">("swap");
  const [bridgeFromChainId, setBridgeFromChainId] = useState<CrossChainId>(8453); // Base -> Ink default
  const [bridgeFromTokenAddr, setBridgeFromTokenAddr] = useState<Address>(zeroAddress);

  const runBridgeTx = useTxToast(bridgeFromChainId);
  const bridgeSourceChain = useMemo(
    () => getCrossChainOption(bridgeFromChainId) ?? BRIDGE_SOURCE_OPTIONS[1],
    [bridgeFromChainId],
  );
  const bridgeFromToken: ChainPaymentToken = useMemo(
    () =>
      bridgeSourceChain.tokens.find(
        (t) => t.address.toLowerCase() === bridgeFromTokenAddr.toLowerCase(),
      ) ?? bridgeSourceChain.tokens[0],
    [bridgeSourceChain, bridgeFromTokenAddr],
  );

  const [payId, setPayId] = useState<string>(zeroAddress);
  const [receiveId, setReceiveId] = useState<string>("");
  const [amountInText, setAmountInText] = useState<string>("");
  const [slippageBps, setSlippageBps] = useState<number>(100); // 1%
  const [customSlippage, setCustomSlippage] = useState<string>("");
  const [slippageOpen, setSlippageOpen] = useState(false);
  const [invertRate, setInvertRate] = useState(false);
  const [selectorSide, setSelectorSide] = useState<"pay" | "receive" | null>(null);
  const [stepLabel, setStepLabel] = useState<string | null>(null);

  const slippageRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);

  // Close slippage popover on outside click / Escape
  useEffect(() => {
    if (!slippageOpen) return;
    const onDown = (e: MouseEvent) => {
      if (slippageRef.current && !slippageRef.current.contains(e.target as Node)) setSlippageOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSlippageOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [slippageOpen]);

  // Auto-resolve `?outputCurrency=0x...` or `?to=0x...` when pasting/linking an Ink Mainnet token not yet in default list
  const requestedOutputRef = useRef<string | null>(null);
  useEffect(() => {
    if (chainId !== EXTERNAL_SWAP_CHAIN_ID) return;
    const rawOut = (searchParams.get("outputCurrency") ?? searchParams.get("to") ?? "").trim();
    if (!isAddress(rawOut)) return;
    const low = rawOut.toLowerCase();
    if (low === zeroAddress || assetById.has(low) || requestedOutputRef.current === low) return;
    requestedOutputRef.current = low;
    const controller = new AbortController();
    void lookupInkTokenByAddress(rawOut, controller.signal).then(({ token }) => {
      if (controller.signal.aborted || !token) return;
      const checksum = getAddress(token.address);
      const imported: SwapAsset = {
        id: checksum.toLowerCase(),
        address: checksum,
        symbol: token.symbol,
        name: token.name,
        decimals: token.decimals,
        kind: "external",
        isNative: false,
        logo: token.logo,
        logoPadded: token.logoPadded,
        sourceTag: token.sourceTag,
        venueTag: token.venueTag,
        priceUsd: token.priceUsd,
        liquidityUsd: token.liquidityUsd,
        dexName: token.dexName,
        hasDexPool: token.hasDexPool,
      };
      setImportedAssets((prev) => (prev.some((a) => a.id === imported.id) ? prev : [...prev, imported]));
      setPayId(zeroAddress);
      setReceiveId(imported.id);
      initializedRef.current = true;
    });
    return () => controller.abort();
  }, [chainId, searchParams, assetById]);

  // Initialize default pair (or respect ?from=...&to=... / ?outputCurrency=... query params) once assets hydrate
  useEffect(() => {
    if (initializedRef.current || allAssets.length === 0) return;

    const fromParam = searchParams.get("from")?.toLowerCase();
    const toParam = (searchParams.get("to") ?? searchParams.get("outputCurrency"))?.toLowerCase();
    const defaultCounterQuote = (excludeId: string) => {
      const quotes = allAssets.filter((a) => a.kind === "quote" && a.id !== excludeId);
      if (excludeId === zeroAddress) {
        return quotes.find((q) => q.symbol === "USDC")?.id ?? quotes[0]?.id ?? "";
      }
      return quotes.find((q) => q.isNative)?.id ?? quotes[0]?.id ?? "";
    };

    if (!fromParam && toParam && assetById.has(toParam)) {
      setPayId(toParam === zeroAddress ? defaultCounterQuote(zeroAddress) : zeroAddress);
      setReceiveId(toParam);
      initializedRef.current = true;
      return;
    }

    if (fromParam && assetById.has(fromParam)) {
      setPayId(fromParam);
      if (toParam && assetById.has(toParam) && toParam !== fromParam) {
        setReceiveId(toParam);
        initializedRef.current = true;
        return;
      }
      const fromAsset = assetById.get(fromParam)!;
      if (fromAsset.kind === "token" && fromAsset.tokenInfo) {
        setReceiveId(fromAsset.tokenInfo.quoteCurrency.toLowerCase());
        initializedRef.current = true;
        return;
      }
      setReceiveId(defaultCounterQuote(fromParam));
      initializedRef.current = true;
      return;
    }

    // Default pair: ETH -> USDC (or first available counter quote)
    const defaultOut = defaultCounterQuote(zeroAddress);
    if (defaultOut) {
      setPayId(zeroAddress);
      setReceiveId(defaultOut);
      initializedRef.current = true;
    }
  }, [allAssets, assetById, searchParams]);

  const payAsset = assetById.get(payId) ?? assetById.get(zeroAddress);
  const receiveAsset = receiveId ? assetById.get(receiveId) : undefined;
  const isBridgeMode = mode === "bridge";

  // Source-chain native & ERC-20 balances + allowance for LI.FI Bridge mode
  const { data: bridgeNativeBal, refetch: refetchBridgeNative } = useBalance({
    address,
    chainId: bridgeFromChainId,
    query: { enabled: !!address && isBridgeMode, refetchInterval: 6_000 },
  });

  const { data: bridgeErc20Bal, refetch: refetchBridgeErc20 } = useReadContract({
    address: !bridgeFromToken.isNative ? bridgeFromToken.address : undefined,
    abi: inktusTokenAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: bridgeFromChainId,
    query: {
      enabled: !!address && isBridgeMode && !bridgeFromToken.isNative,
      refetchInterval: 6_000,
    },
  });

  const { data: bridgeAllowance, refetch: refetchBridgeAllowance } = useReadContract({
    address: !bridgeFromToken.isNative ? bridgeFromToken.address : undefined,
    abi: inktusTokenAbi,
    functionName: "allowance",
    args: address ? [address, bridgeSourceChain.diamond] : undefined,
    chainId: bridgeFromChainId,
    query: {
      enabled: !!address && isBridgeMode && !bridgeFromToken.isNative,
      refetchInterval: 6_000,
    },
  });

  const bridgePayBalance = bridgeFromToken.isNative ? bridgeNativeBal?.value : bridgeErc20Bal;
  const parsedBridgeIn = useMemo(
    () => (isBridgeMode ? safeParseUnits(amountInText, bridgeFromToken.decimals) : 0n),
    [isBridgeMode, amountInText, bridgeFromToken.decimals],
  );
  const debouncedBridgeIn = useDebounce(parsedBridgeIn ?? 0n, 260);
  const bridgeInputStale = debouncedBridgeIn !== (parsedBridgeIn ?? 0n);

  const bridgeQuoteQuery = useQuery<ExternalSwapQuote, ExternalSwapFetchError>({
    queryKey: [
      "lifi-bridge-quote",
      bridgeFromChainId,
      EXTERNAL_SWAP_CHAIN_ID,
      bridgeFromToken.address.toLowerCase(),
      receiveAsset?.id ?? "",
      debouncedBridgeIn.toString(),
      slippageBps,
      address?.toLowerCase() ?? "preview",
    ],
    enabled:
      isBridgeMode &&
      !!receiveAsset &&
      receiveAsset.hasDexPool !== false &&
      debouncedBridgeIn > 0n,
    queryFn: ({ signal }) =>
      fetchExternalSwapQuote(
        {
          chainId: EXTERNAL_SWAP_CHAIN_ID,
          fromChainId: bridgeFromChainId,
          toChainId: EXTERNAL_SWAP_CHAIN_ID,
          fromToken: bridgeFromToken.address,
          toToken: receiveAsset!.address,
          fromAmount: debouncedBridgeIn,
          slippageBps,
          fromAddress: address,
          scope: "dex",
        },
        signal,
      ),
    staleTime: 8_000,
    refetchInterval: 15_000,
    retry: 0,
  });

  const bridgeAmountOut = useMemo(() => {
    if (!isBridgeMode || bridgeQuoteQuery.isError || !bridgeQuoteQuery.data) return undefined;
    try {
      return BigInt(bridgeQuoteQuery.data.toAmount);
    } catch {
      return undefined;
    }
  }, [isBridgeMode, bridgeQuoteQuery.isError, bridgeQuoteQuery.data]);

  const bridgeMinOut = useMemo(() => {
    if (!isBridgeMode || bridgeQuoteQuery.isError || !bridgeQuoteQuery.data) return 0n;
    try {
      return BigInt(bridgeQuoteQuery.data.toAmountMin);
    } catch {
      return 0n;
    }
  }, [isBridgeMode, bridgeQuoteQuery.isError, bridgeQuoteQuery.data]);

  const route = useMemo(
    () => resolveRoute(payAsset, receiveAsset, assetById, chainId),
    [payAsset, receiveAsset, assetById, chainId],
  );

  const isExternalRoute = route?.kind === "external-aggregator";
  const isExternalFallback = route?.kind === "external-fallback";
  const isUngraduatedRoute = route?.kind === "ungraduated";
  const externalScope = route?.kind === "external-aggregator" ? route.scope : "quote";
  const isV4Route =
    route?.kind === "direct-buy" || route?.kind === "direct-sell" || route?.kind === "two-hop";

  // Balances: native ETH + batched ERC-20 multicall for all quotes & launched tokens
  const { data: ethBalance, refetch: refetchEth } = useBalance({
    address,
    chainId,
    query: { enabled: !!address, refetchInterval: 5_000 },
  });

  const erc20Assets = useMemo(() => allAssets.filter((a) => !a.isNative), [allAssets]);

  const { data: erc20BalResults, refetch: refetchErc20Bals } = useReadContracts({
    contracts: address
      ? erc20Assets.map((a) => ({
          address: a.address,
          abi: inktusTokenAbi,
          functionName: "balanceOf" as const,
          args: [address] as const,
          chainId,
        }))
      : [],
    query: { enabled: !!address && erc20Assets.length > 0, refetchInterval: 5_000 },
  });

  const balanceById = useMemo(() => {
    const map = new Map<string, bigint>();
    if (ethBalance) map.set(zeroAddress, ethBalance.value);
    erc20Assets.forEach((a, i) => {
      const res = erc20BalResults?.[i];
      if (res?.status === "success" && typeof res.result === "bigint") {
        map.set(a.id, res.result);
      }
    });
    return map;
  }, [ethBalance, erc20Assets, erc20BalResults]);

  const payBalance = payAsset ? balanceById.get(payAsset.id) : undefined;
  const receiveBalance = receiveAsset ? balanceById.get(receiveAsset.id) : undefined;

  // Allowance for payAsset (when ERC-20) — dynamically targets LiFiDiamond for external swaps or InktusSwapRouter for v4
  const approvalSpender = isExternalRoute ? LIFI_DIAMOND_INK : v4?.swapRouter;

  const { data: payAllowance, refetch: refetchPayAllowance } = useReadContract({
    address: payAsset && !payAsset.isNative ? payAsset.address : undefined,
    abi: inktusTokenAbi,
    functionName: "allowance",
    args: address && approvalSpender ? [address, approvalSpender] : undefined,
    chainId,
    query: {
      enabled: !!address && !!approvalSpender && !!payAsset && !payAsset.isNative && !isExternalFallback,
      refetchInterval: 5_000,
    },
  });

  const viaErc20Quote =
    route?.kind === "two-hop" && !route.viaQuote.isNative ? route.viaQuote : undefined;

  const { data: viaAllowance, refetch: refetchViaAllowance } = useReadContract({
    address: viaErc20Quote?.address,
    abi: mockXStockAbi,
    functionName: "allowance",
    args: address && v4 ? [address, v4.swapRouter] : undefined,
    chainId,
    query: { enabled: !!address && !!v4 && !!viaErc20Quote, refetchInterval: 5_000 },
  });

  // Parse input amount & live quote (V4Quoter for Inktus tokens; /api/swap-quote LI.FI proxy for quote/stock pairs)
  const parsedIn = useMemo(
    () => safeParseUnits(amountInText, payAsset?.decimals ?? 18),
    [amountInText, payAsset?.decimals],
  );
  const debouncedIn = useDebounce(parsedIn ?? 0n, 240);
  const inputStale = debouncedIn !== (parsedIn ?? 0n);

  const hop1Config = useMemo(() => {
    if (!route || !isV4Route) return undefined;
    if (route.kind === "direct-buy") {
      return { poolKey: route.token.poolKey, zeroForOne: !route.token.tokenIsCurrency0 };
    }
    if (route.kind === "direct-sell") {
      return { poolKey: route.token.poolKey, zeroForOne: route.token.tokenIsCurrency0 };
    }
    return { poolKey: route.sellToken.poolKey, zeroForOne: route.sellToken.tokenIsCurrency0 };
  }, [route, isV4Route]);

  const quote1 = useV4Quote({
    chainId,
    quoter: v4?.quoter,
    poolKey: hop1Config?.poolKey,
    zeroForOne: hop1Config?.zeroForOne ?? false,
    amountIn: debouncedIn,
    enabled: isV4Route && debouncedIn > 0n,
  });

  const hop1Out = quote1.data?.amountOut;

  const quote2 = useV4Quote({
    chainId,
    quoter: v4?.quoter,
    poolKey: route?.kind === "two-hop" ? route.buyToken.poolKey : undefined,
    zeroForOne: route?.kind === "two-hop" ? !route.buyToken.tokenIsCurrency0 : false,
    amountIn: hop1Out ?? 0n,
    enabled: route?.kind === "two-hop" && (hop1Out ?? 0n) > 0n && !quote1.isFetching,
  });

  const extQuoteQuery = useQuery<ExternalSwapQuote, ExternalSwapFetchError>({
    queryKey: [
      "lifi-swap-quote",
      chainId,
      payAsset?.id,
      receiveAsset?.id,
      debouncedIn.toString(),
      slippageBps,
      address?.toLowerCase() ?? "preview",
      externalScope,
    ],
    enabled:
      isExternalRoute &&
      chainId === EXTERNAL_SWAP_CHAIN_ID &&
      !!payAsset &&
      !!receiveAsset &&
      debouncedIn > 0n,
    queryFn: ({ signal }) =>
      fetchExternalSwapQuote(
        {
          chainId,
          fromToken: payAsset!.address,
          toToken: receiveAsset!.address,
          fromAmount: debouncedIn,
          slippageBps,
          fromAddress: address,
          scope: externalScope,
        },
        signal,
      ),
    staleTime: 6_000,
    refetchInterval: 12_000,
    retry: 0,
  });

  const extAmountOut = useMemo(() => {
    if (!isExternalRoute || extQuoteQuery.isError || !extQuoteQuery.data) return undefined;
    try {
      return BigInt(extQuoteQuery.data.toAmount);
    } catch {
      return undefined;
    }
  }, [isExternalRoute, extQuoteQuery.isError, extQuoteQuery.data]);

  const finalAmountOut = isExternalRoute
    ? extAmountOut
    : route?.kind === "two-hop"
      ? quote2.data?.amountOut
      : hop1Out;

  const isInitialQuoting =
    debouncedIn > 0n &&
    (inputStale ||
      (isExternalRoute
        ? extQuoteQuery.isPending
        : isV4Route && (quote1.isPending || (route?.kind === "two-hop" && quote2.isPending))));

  const isQuoting =
    debouncedIn > 0n &&
    (inputStale ||
      (isExternalRoute
        ? extQuoteQuery.isFetching
        : isV4Route && (quote1.isFetching || (route?.kind === "two-hop" && quote2.isFetching))));

  const v4QuoteError = isV4Route
    ? ((route?.kind === "two-hop" ? quote1.error ?? quote2.error : quote1.error) as {
        shortMessage?: string;
      } | null)
    : null;
  const extQuoteError = isExternalRoute && extQuoteQuery.isError ? extQuoteQuery.error : null;

  const minFinalOut = useMemo(() => {
    if (isExternalRoute && extQuoteQuery.data && !extQuoteQuery.isError) {
      try {
        return BigInt(extQuoteQuery.data.toAmountMin);
      } catch {
        // fallback below
      }
    }
    if (finalAmountOut === undefined) return 0n;
    return (finalAmountOut * (BPS - BigInt(slippageBps))) / BPS;
  }, [isExternalRoute, extQuoteQuery.data, extQuoteQuery.isError, finalAmountOut, slippageBps]);

  // Tax/fee breakdown & exchange rate calculation
  const breakdown = useMemo(() => {
    if (
      !route ||
      route.kind === "external-fallback" ||
      route.kind === "ungraduated" ||
      !payAsset ||
      !receiveAsset ||
      finalAmountOut === undefined ||
      debouncedIn === 0n
    ) {
      return null;
    }

    const inNum = Number(formatUnits(debouncedIn, payAsset.decimals));
    const outNum = Number(formatUnits(finalAmountOut, receiveAsset.decimals));
    const rateForward = inNum > 0 ? outNum / inNum : 0;
    const rateInverse = outNum > 0 ? inNum / outNum : 0;

    let taxSummary = "0% (Tax-free)";
    let taxQuoteText: string | null = null;

    if (route.kind === "external-aggregator") {
      const feePct = extQuoteQuery.data?.feePct ?? 0.25;
      taxSummary = `${feePct}% (LI.FI · 0% Inktus)`;
    } else if (route.kind === "direct-buy") {
      const totalBps = route.token.totalFeeBps;
      if (totalBps > 0) {
        const t = previewHookTax(debouncedIn, route.token.taxBps, route.token.protocolBaseFeeBps);
        taxSummary =
          route.token.taxBps === 0
            ? `${formatTaxBps(route.token.protocolBaseFeeBps)} protocol fee`
            : route.token.protocolBaseFeeBps > 0
              ? `${formatTaxBps(totalBps)} (${formatTaxBps(route.token.protocolBaseFeeBps)} base + ${formatTaxBps(route.token.taxBps)} tax)`
              : `${formatTaxBps(route.token.taxBps)} (${route.quote.symbol} · 80/20)`;
        taxQuoteText = `${formatQuoteUnits(t.totalTax, route.quote.decimals, 6)} ${route.quote.symbol}`;
      }
    } else if (route.kind === "direct-sell") {
      const totalBps = route.token.totalFeeBps;
      if (totalBps > 0) {
        const gross = totalBps < 10_000 ? (finalAmountOut * BPS) / (BPS - BigInt(totalBps)) : finalAmountOut;
        const estTax = gross > finalAmountOut ? gross - finalAmountOut : 0n;
        taxSummary =
          route.token.taxBps === 0
            ? `${formatTaxBps(route.token.protocolBaseFeeBps)} protocol fee`
            : route.token.protocolBaseFeeBps > 0
              ? `${formatTaxBps(totalBps)} (${formatTaxBps(route.token.protocolBaseFeeBps)} base + ${formatTaxBps(route.token.taxBps)} tax)`
              : `${formatTaxBps(route.token.taxBps)} (${route.quote.symbol} · 80/20)`;
        taxQuoteText = `${formatQuoteUnits(estTax, route.quote.decimals, 6)} ${route.quote.symbol}`;
      }
    } else if (route.kind === "two-hop") {
      const totalA = route.sellToken.totalFeeBps;
      const totalB = route.buyToken.totalFeeBps;
      if (totalA > 0 || totalB > 0) {
        const parts: string[] = [];
        if (totalA > 0) parts.push(`${formatTaxBps(totalA)} sell`);
        if (totalB > 0) parts.push(`${formatTaxBps(totalB)} buy`);
        taxSummary = `${parts.join(" + ")} (${route.viaQuote.symbol})`;
        if (hop1Out) {
          const sellGross = totalA > 0 && totalA < 10_000 ? (hop1Out * BPS) / (BPS - BigInt(totalA)) : hop1Out;
          const sellTax = sellGross > hop1Out ? sellGross - hop1Out : 0n;
          const buyTax = previewHookTax(
            hop1Out,
            route.buyToken.taxBps,
            route.buyToken.protocolBaseFeeBps,
          ).totalTax;
          taxQuoteText = `${formatQuoteUnits(sellTax + buyTax, route.viaQuote.decimals, 6)} ${route.viaQuote.symbol}`;
        }
      }
    }

    return { rateForward, rateInverse, taxSummary, taxQuoteText };
  }, [route, payAsset, receiveAsset, finalAmountOut, debouncedIn, hop1Out, extQuoteQuery.data]);

  // Token selector options for "You pay" vs "You receive"
  const selectorOptions = useMemo<TokenSelectOption[]>(() => {
    const quoteCount = allAssets.filter((a) => a.kind === "quote").length;

    if (selectorSide === "pay") {
      return allAssets.map((asset) => {
        if (asset.hasDexPool === false) {
          return {
            asset,
            balance: balanceById.get(asset.id),
            routeHint: "No DEX pool yet",
          };
        }
        const hasV4Pool =
          asset.kind === "token" ||
          tokens.some((t) => t.quoteCurrency.toLowerCase() === asset.id);
        const canRouteExternally =
          (asset.kind === "quote" || asset.kind === "external") && quoteCount >= 2;
        const enabled = hasV4Pool || canRouteExternally;

        let routeHint: string;
        if (asset.tokenInfo) {
          routeHint = `${asset.tokenInfo.quoteSymbol} pool`;
        } else if (asset.kind === "external") {
          routeHint = asset.dexName || "via LI.FI";
        } else if (chainId === EXTERNAL_SWAP_CHAIN_ID) {
          routeHint = hasV4Pool ? "Direct v4 / LI.FI" : "via LI.FI";
        } else {
          routeHint = hasV4Pool ? "Direct v4" : "Uniswap ↗";
        }

        return {
          asset,
          balance: balanceById.get(asset.id),
          disabled: !enabled,
          disabledReason: enabled ? undefined : "No pools yet",
          routeHint,
        };
      });
    }

    // "You receive": in Bridge mode allow any Ink destination asset with active liquidity;
    // in Swap mode enable all assets routable from current `payAsset`.
    if (isBridgeMode) {
      return allAssets.map((asset) => {
        if (asset.hasDexPool === false) {
          return {
            asset,
            balance: balanceById.get(asset.id),
            routeHint: "No DEX pool yet",
          };
        }
        return {
          asset,
          balance: balanceById.get(asset.id),
          routeHint: `${bridgeSourceChain.shortLabel} → Ink`,
        };
      });
    }

    return allAssets.map((asset) => {
      if (payAsset && asset.id === payAsset.id) {
        return { asset, balance: balanceById.get(asset.id), disabled: true, disabledReason: "Selected" };
      }
      if (asset.hasDexPool === false) {
        return {
          asset,
          balance: balanceById.get(asset.id),
          routeHint: "No DEX pool yet",
        };
      }
      const r = resolveRoute(payAsset, asset, assetById, chainId);
      if (!r) {
        const reqPair =
          asset.kind === "token" && asset.tokenInfo
            ? `${asset.tokenInfo.quoteSymbol} pair`
            : payAsset?.kind === "token" && payAsset.tokenInfo
              ? `Requires ${payAsset.tokenInfo.quoteSymbol}`
              : "No direct pool";
        return { asset, balance: balanceById.get(asset.id), disabled: true, disabledReason: reqPair };
      }
      const routeHint =
        r.kind === "ungraduated"
          ? "No DEX pool yet"
          : r.kind === "external-aggregator"
            ? "via LI.FI"
            : r.kind === "external-fallback"
              ? "Uniswap ↗"
              : r.kind === "two-hop"
                ? `via ${r.viaQuote.symbol}`
                : "Direct v4";
      return {
        asset,
        balance: balanceById.get(asset.id),
        routeHint,
      };
    });
  }, [selectorSide, isBridgeMode, bridgeSourceChain.shortLabel, allAssets, tokens, balanceById, payAsset, assetById, chainId]);

  const handleSelectPay = useCallback(
    (asset: SwapAsset) => {
      setPayId(asset.id);
      setAmountInText("");
      // Keep current receive if routable; otherwise auto-pick the natural paired asset (USDC for ETH, ETH otherwise)
      if (receiveAsset && resolveRoute(asset, receiveAsset, assetById, chainId)) return;
      if (asset.kind === "token" && asset.tokenInfo) {
        setReceiveId(asset.tokenInfo.quoteCurrency.toLowerCase());
      } else {
        const otherQuotes = allAssets.filter((a) => a.kind === "quote" && a.id !== asset.id);
        const fallbackQuote = asset.isNative
          ? otherQuotes.find((q) => q.symbol === "USDC") ?? otherQuotes[0]
          : otherQuotes.find((q) => q.isNative) ?? otherQuotes[0];
        setReceiveId(fallbackQuote?.id ?? "");
      }
    },
    [receiveAsset, assetById, chainId, allAssets],
  );

  const handleSelectReceive = useCallback((asset: SwapAsset) => {
    setReceiveId(asset.id);
  }, []);

  const handleFlip = () => {
    if (!payAsset || !receiveAsset) return;
    setPayId(receiveAsset.id);
    setReceiveId(payAsset.id);
    setAmountInText("");
  };

  const handleSelectChainBar = useCallback((targetChainId: CrossChainId) => {
    setAmountInText("");
    if (targetChainId === EXTERNAL_SWAP_CHAIN_ID) {
      setMode("swap");
      return;
    }
    const nextChain = getCrossChainOption(targetChainId);
    setBridgeFromChainId(targetChainId);
    if (nextChain) {
      setBridgeFromTokenAddr(nextChain.tokens[0].address);
    }
    setMode("bridge");
  }, []);

  const applyQuickPct = (pct: 25 | 50 | 100) => {
    const activeBal = isBridgeMode ? bridgePayBalance : payBalance;
    const activeDec = isBridgeMode ? bridgeFromToken.decimals : (payAsset?.decimals ?? 18);
    const activeNative = isBridgeMode ? bridgeFromToken.isNative : Boolean(payAsset?.isNative);
    if (activeBal === undefined) return;
    let base = activeBal;
    if (pct === 100 && activeNative) {
      base = activeBal > ETH_GAS_BUFFER ? activeBal - ETH_GAS_BUFFER : 0n;
    }
    const target = pct === 100 ? base : (base * BigInt(pct)) / 100n;
    const rawStr = activeDec === 18 ? formatEther(target) : formatUnits(target, activeDec);
    // Keep clean display precision for fractional clicks while exact for MAX
    if (pct === 100) {
      setAmountInText(rawStr);
    } else {
      const [intPart, decPart] = rawStr.split(".");
      setAmountInText(decPart ? `${intPart}.${decPart.slice(0, 6).replace(/0+$/, "")}`.replace(/\.$/, "") : intPart);
    }
  };

  const insufficient = isBridgeMode
    ? parsedBridgeIn !== undefined &&
      parsedBridgeIn > 0n &&
      bridgePayBalance !== undefined &&
      parsedBridgeIn > bridgePayBalance
    : parsedIn !== undefined &&
      parsedIn > 0n &&
      payBalance !== undefined &&
      parsedIn > payBalance;

  const needsBridgeApproval =
    isBridgeMode &&
    !bridgeFromToken.isNative &&
    parsedBridgeIn !== undefined &&
    parsedBridgeIn > 0n &&
    (bridgeAllowance ?? 0n) < parsedBridgeIn;

  const needsPayApproval =
    !isBridgeMode &&
    !!payAsset &&
    !payAsset.isNative &&
    parsedIn !== undefined &&
    parsedIn > 0n &&
    (payAllowance ?? 0n) < parsedIn;

  const refreshAllBalances = useCallback(() => {
    void refetchEth();
    void refetchErc20Bals();
    void refetchPayAllowance();
    void refetchViaAllowance();
    void refetchTokens();
    void refetchBridgeNative();
    void refetchBridgeErc20();
    void refetchBridgeAllowance();
  }, [
    refetchEth,
    refetchErc20Bals,
    refetchPayAllowance,
    refetchViaAllowance,
    refetchTokens,
    refetchBridgeNative,
    refetchBridgeErc20,
    refetchBridgeAllowance,
  ]);

  // Execute cross-chain bridge + swap via verified LI.FI Diamond on source chain -> Ink Mainnet (57073)
  async function executeBridge() {
    if (!isConnected || !address) return openConnectModal?.();
    if (
      !receiveAsset ||
      receiveAsset.hasDexPool === false ||
      !parsedBridgeIn ||
      parsedBridgeIn === 0n ||
      bridgeAmountOut === undefined
    ) {
      return;
    }

    try {
      if (walletChainId !== bridgeFromChainId) {
        setStepLabel(`Switching to ${bridgeSourceChain.name}…`);
        await switchChainAsync({ chainId: bridgeFromChainId });
      }

      if (!bridgeFromToken.isNative && (bridgeAllowance ?? 0n) < parsedBridgeIn) {
        if (
          bridgeQuoteQuery.data &&
          bridgeQuoteQuery.data.approvalAddress.toLowerCase() !==
            bridgeSourceChain.diamond.toLowerCase()
        ) {
          toast.error("Approval target verification failed. Bridge cancelled.");
          return;
        }
        setStepLabel(`Approving ${bridgeFromToken.symbol} on ${bridgeSourceChain.shortLabel}…`);
        const appReceipt = await runBridgeTx(
          `Approve ${bridgeFromToken.symbol} (${bridgeSourceChain.shortLabel})`,
          () =>
            writeContractAsync({
              address: bridgeFromToken.address,
              abi: inktusTokenAbi,
              functionName: "approve",
              args: [bridgeSourceChain.diamond, parsedBridgeIn],
              chainId: bridgeFromChainId,
            }),
        );
        if (appReceipt?.status !== "success") return;
        await refetchBridgeAllowance();
      }

      setStepLabel("Refreshing bridge route…");
      let freshQuote: ExternalSwapQuote;
      try {
        freshQuote = await fetchExternalSwapQuote({
          chainId: EXTERNAL_SWAP_CHAIN_ID,
          fromChainId: bridgeFromChainId,
          toChainId: EXTERNAL_SWAP_CHAIN_ID,
          fromToken: bridgeFromToken.address,
          toToken: receiveAsset.address,
          fromAmount: parsedBridgeIn,
          slippageBps,
          fromAddress: address,
          fresh: true,
          scope: "dex",
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to refresh bridge route.");
        return;
      }

      let txValue: bigint;
      try {
        txValue = BigInt(freshQuote.tx.value || "0");
      } catch {
        toast.error("Invalid transaction value returned by bridge provider.");
        return;
      }

      // Note: cross-chain bridges may include a native gas relay fee in `tx.value` above `parsedBridgeIn`
      if (
        freshQuote.tx.to.toLowerCase() !== bridgeSourceChain.diamond.toLowerCase() ||
        freshQuote.approvalAddress.toLowerCase() !== bridgeSourceChain.diamond.toLowerCase() ||
        freshQuote.tx.chainId !== bridgeFromChainId ||
        freshQuote.fromToken.toLowerCase() !== bridgeFromToken.address.toLowerCase() ||
        freshQuote.toToken.toLowerCase() !== receiveAsset.address.toLowerCase() ||
        freshQuote.fromAmount !== parsedBridgeIn.toString() ||
        !freshQuote.tx.data.startsWith("0x") ||
        freshQuote.tx.data.length <= 10 ||
        (bridgeFromToken.isNative && txValue < parsedBridgeIn)
      ) {
        toast.error("Bridge router verification failed. Transaction cancelled for safety.");
        return;
      }

      setStepLabel(`Bridging ${bridgeSourceChain.shortLabel} → Ink…`);
      const receipt = await runBridgeTx(
        `Bridge ${bridgeFromToken.symbol} (${bridgeSourceChain.shortLabel}) → ${receiveAsset.symbol} (Ink)`,
        () =>
          sendTransactionAsync({
            to: bridgeSourceChain.diamond,
            data: freshQuote.tx.data,
            value: txValue,
            chainId: bridgeFromChainId,
          }),
      );

      if (receipt?.status === "success") {
        setAmountInText("");
        refreshAllBalances();
      }
    } catch {
      // handled by toast / wallet rejection
    } finally {
      setStepLabel(null);
    }
  }

  // Execute swap: LI.FI aggregator for quote/stock pairs on Ink Mainnet, or InktusSwapRouter for Inktus tokens
  async function executeSwap() {
    if (!isConnected || !address) return openConnectModal?.();
    if (
      !v4 ||
      !route ||
      route.kind === "external-fallback" ||
      route.kind === "ungraduated" ||
      !payAsset ||
      !receiveAsset ||
      !parsedIn ||
      parsedIn === 0n ||
      finalAmountOut === undefined
    ) {
      return;
    }

    try {
      if (walletChainId !== chainId) {
        setStepLabel("Switching network…");
        await switchChainAsync({ chainId });
      }

      // Quote-to-quote multi-DEX swap via verified LiFiDiamond on Ink Mainnet (57073)
      if (route.kind === "external-aggregator") {
        if (chainId !== EXTERNAL_SWAP_CHAIN_ID) return;

        // 1. Approve ERC-20 input strictly to verified LiFiDiamond if allowance is insufficient
        if (!payAsset.isNative && (payAllowance ?? 0n) < parsedIn) {
          if (
            extQuoteQuery.data &&
            extQuoteQuery.data.approvalAddress.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase()
          ) {
            toast.error("Approval target verification failed. Swap cancelled.");
            return;
          }
          setStepLabel(`Approving ${payAsset.symbol}…`);
          const appReceipt = await runTx(`Approve ${payAsset.symbol}`, () =>
            writeContractAsync({
              address: payAsset.address,
              abi: inktusTokenAbi,
              functionName: "approve",
              args: [LIFI_DIAMOND_INK, parsedIn],
              chainId,
            }),
          );
          if (appReceipt?.status !== "success") return;
          await refetchPayAllowance();
        }

        // 2. Always fetch fresh calldata bound to the connected wallet address before signing
        setStepLabel("Refreshing route…");
        let freshQuote: ExternalSwapQuote;
        try {
          freshQuote = await fetchExternalSwapQuote({
            chainId,
            fromToken: payAsset.address,
            toToken: receiveAsset.address,
            fromAmount: parsedIn,
            slippageBps,
            fromAddress: address,
            fresh: true,
            scope: route.scope,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to refresh swap quote.";
          toast.error(msg);
          return;
        }

        // 3. Client-side defense-in-depth router, approval, token, and value checks
        let txValue: bigint;
        try {
          txValue = BigInt(freshQuote.tx.value || "0");
        } catch {
          toast.error("Invalid transaction value returned by quote provider.");
          return;
        }

        const expectedValue = payAsset.isNative ? parsedIn : 0n;
        if (
          freshQuote.tx.to.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase() ||
          freshQuote.approvalAddress.toLowerCase() !== LIFI_DIAMOND_INK.toLowerCase() ||
          freshQuote.fromToken.toLowerCase() !== payAsset.address.toLowerCase() ||
          freshQuote.toToken.toLowerCase() !== receiveAsset.address.toLowerCase() ||
          freshQuote.fromAmount !== parsedIn.toString() ||
          !freshQuote.tx.data.startsWith("0x") ||
          freshQuote.tx.data.length <= 10 ||
          txValue !== expectedValue
        ) {
          toast.error("Router verification failed. Swap cancelled for safety.");
          return;
        }

        setStepLabel(`Swapping ${payAsset.symbol} → ${receiveAsset.symbol}…`);
        const receipt = await runTx(`Swap ${payAsset.symbol} → ${receiveAsset.symbol}`, () =>
          sendTransactionAsync({
            to: LIFI_DIAMOND_INK,
            data: freshQuote.tx.data,
            value: txValue,
            chainId,
          }),
        );

        if (receipt?.status === "success") {
          setAmountInText("");
          refreshAllBalances();
        }
        return;
      }

      // Approve input ERC-20 for InktusSwapRouter if needed
      if (!payAsset.isNative && (payAllowance ?? 0n) < parsedIn) {
        setStepLabel(`Approving ${payAsset.symbol}…`);
        const appReceipt = await runTx(`Approve ${payAsset.symbol}`, () =>
          writeContractAsync({
            address: payAsset.address,
            abi: inktusTokenAbi,
            functionName: "approve",
            args: [v4.swapRouter, parsedIn],
            chainId,
          }),
        );
        if (appReceipt?.status !== "success") return;
        await refetchPayAllowance();
      }

      if (route.kind === "direct-buy" || route.kind === "direct-sell") {
        const isBuy = route.kind === "direct-buy";
        const zeroForOne = isBuy ? !route.token.tokenIsCurrency0 : route.token.tokenIsCurrency0;
        const pk = route.token.poolKey;

        setStepLabel(`Swapping ${payAsset.symbol} → ${receiveAsset.symbol}…`);
        const receipt = await runTx(`Swap ${payAsset.symbol} → ${receiveAsset.symbol}`, () =>
          writeContractAsync({
            address: v4.swapRouter,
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
              zeroForOne,
              parsedIn,
              minFinalOut,
              address,
            ],
            value: payAsset.isNative ? parsedIn : 0n,
            chainId,
          }),
        );

        if (receipt?.status === "success") {
          setAmountInText("");
          refreshAllBalances();
        }
        return;
      }

      // 2-step swap via common quote asset: sellToken -> viaQuote -> buyToken
      if (route.kind === "two-hop" && hop1Out !== undefined && hop1Out > 0n) {
        const slip = BigInt(slippageBps);
        const minHop1Out = (hop1Out * (BPS - slip)) / BPS;
        const pk1 = route.sellToken.poolKey;

        setStepLabel(`Step 1/2: ${route.sellToken.symbol} → ${route.viaQuote.symbol}…`);
        const receipt1 = await runTx(`Step 1/2: Sell $${route.sellToken.symbol} → ${route.viaQuote.symbol}`, () =>
          writeContractAsync({
            address: v4.swapRouter,
            abi: inktusSwapRouterAbi,
            functionName: "swapExactIn",
            args: [
              {
                currency0: pk1.currency0,
                currency1: pk1.currency1,
                fee: pk1.fee,
                tickSpacing: pk1.tickSpacing,
                hooks: pk1.hooks,
              },
              route.sellToken.tokenIsCurrency0,
              parsedIn,
              minHop1Out,
              address,
            ],
            value: 0n,
            chainId,
          }),
        );
        if (receipt1?.status !== "success") return;

        // Compute exact net quote received from Hop 1 via Swap + TaxCollected logs
        let actualHop1Out = minHop1Out;
        try {
          const swapEvents = parseEventLogs({
            abi: poolManagerAbi,
            eventName: "Swap",
            logs: receipt1.logs,
          });
          const taxEvents = parseEventLogs({
            abi: inktusTaxHookAbi,
            eventName: "TaxCollected",
            logs: receipt1.logs,
          });
          const hop1Swap = swapEvents.find(
            (ev) => ev.args.id?.toLowerCase() === route.sellToken.poolId.toLowerCase(),
          );
          if (hop1Swap) {
            const qDelta = route.sellToken.tokenIsCurrency0
              ? (hop1Swap.args.amount1 ?? 0n)
              : (hop1Swap.args.amount0 ?? 0n);
            const grossQuoteOut = qDelta > 0n ? qDelta : -qDelta;
            const hop1Tax = taxEvents.reduce((acc, ev) => acc + (ev.args.totalTax ?? 0n), 0n);
            const netOut = grossQuoteOut > hop1Tax ? grossQuoteOut - hop1Tax : grossQuoteOut;
            if (netOut > 0n) actualHop1Out = netOut;
          }
        } catch {
          // safe fallback to minHop1Out
        }

        // Approve ERC-20 intermediate quote if needed (e.g. wNVDAx)
        if (!route.viaQuote.isNative && (viaAllowance ?? 0n) < actualHop1Out) {
          setStepLabel(`Approving ${route.viaQuote.symbol} for step 2…`);
          const app2 = await runTx(`Approve ${route.viaQuote.symbol}`, () =>
            writeContractAsync({
              address: route.viaQuote.address,
              abi: mockXStockAbi,
              functionName: "approve",
              args: [v4.swapRouter, actualHop1Out],
              chainId,
            }),
          );
          if (app2?.status !== "success") return;
          await refetchViaAllowance();
        }

        const scaledExpectedOut = (finalAmountOut * actualHop1Out) / hop1Out;
        const minHop2Out = (scaledExpectedOut * (BPS - slip)) / BPS;
        const pk2 = route.buyToken.poolKey;

        setStepLabel(`Step 2/2: ${route.viaQuote.symbol} → $${route.buyToken.symbol}…`);
        const receipt2 = await runTx(`Step 2/2: Buy $${route.buyToken.symbol}`, () =>
          writeContractAsync({
            address: v4.swapRouter,
            abi: inktusSwapRouterAbi,
            functionName: "swapExactIn",
            args: [
              {
                currency0: pk2.currency0,
                currency1: pk2.currency1,
                fee: pk2.fee,
                tickSpacing: pk2.tickSpacing,
                hooks: pk2.hooks,
              },
              !route.buyToken.tokenIsCurrency0,
              actualHop1Out,
              minHop2Out,
              address,
            ],
            value: route.viaQuote.isNative ? actualHop1Out : 0n,
            chainId,
          }),
        );

        if (receipt2?.status === "success") {
          setAmountInText("");
          refreshAllBalances();
        }
      }
    } catch {
      // handled by toast / wallet cancellation
    } finally {
      setStepLabel(null);
    }
  }

  const pending = stepLabel !== null;

  // Format output display (supports both Swap and Bridge modes)
  const activeDebouncedIn = isBridgeMode ? debouncedBridgeIn : debouncedIn;
  const activeFinalOut = isBridgeMode ? bridgeAmountOut : finalAmountOut;
  const activeIsQuoting = isBridgeMode
    ? debouncedBridgeIn > 0n && (bridgeInputStale || bridgeQuoteQuery.isFetching)
    : isQuoting;

  const outputDisplay = useMemo(() => {
    if (!activeDebouncedIn || activeDebouncedIn === 0n) return "";
    if (activeFinalOut === undefined) return "";
    if (!receiveAsset) return "";
    const n = Number(formatUnits(activeFinalOut, receiveAsset.decimals));
    if (!Number.isFinite(n) || n === 0) return "0";
    if (n >= 1_000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
    return formatSmall(n, 4);
  }, [activeDebouncedIn, activeFinalOut, receiveAsset]);

  // Primary CTA label & disabled state
  let ctaLabel = isBridgeMode ? "Bridge to Ink" : "Swap";
  let ctaDisabled = pending;

  if (isBridgeMode) {
    if (receiveAsset?.hasDexPool === false) {
      ctaLabel = "No DEX pool yet";
      ctaDisabled = true;
    } else if (!isConnected) {
      ctaLabel = "Connect wallet";
      ctaDisabled = false;
    } else if (walletChainId !== bridgeFromChainId) {
      ctaLabel = `Switch to ${bridgeSourceChain.name}`;
      ctaDisabled = pending;
    } else if (!receiveAsset) {
      ctaLabel = "Select Ink destination token";
      ctaDisabled = true;
    } else if (parsedBridgeIn === undefined) {
      ctaLabel = "Invalid amount";
      ctaDisabled = true;
    } else if (parsedBridgeIn === 0n) {
      ctaLabel = "Enter an amount";
      ctaDisabled = true;
    } else if (insufficient) {
      ctaLabel = `Insufficient ${bridgeFromToken.symbol} on ${bridgeSourceChain.shortLabel}`;
      ctaDisabled = true;
    } else if (bridgeInputStale || bridgeQuoteQuery.isPending || bridgeAmountOut === undefined) {
      ctaLabel = bridgeQuoteQuery.isError ? "Bridge route unavailable" : "Fetching bridge quote…";
      ctaDisabled = true;
    } else if (needsBridgeApproval) {
      ctaLabel = `Approve ${bridgeFromToken.symbol} & Bridge to Ink`;
    } else {
      ctaLabel = `Bridge ${bridgeFromToken.symbol} → ${receiveAsset.symbol}`;
    }
  } else if (isUngraduatedRoute) {
    ctaLabel = "No DEX pool yet";
    ctaDisabled = true;
  } else if (isExternalFallback) {
    ctaLabel = "Available on Ink Mainnet / Uniswap";
    ctaDisabled = true;
  } else if (!isConnected) {
    ctaLabel = "Connect wallet";
    ctaDisabled = false;
  } else if (wrongNetwork || (walletChainId !== undefined && walletChainId !== chainId)) {
    ctaLabel = `Switch to ${getChain(chainId).name}`;
    ctaDisabled = pending;
  } else if (!v4) {
    ctaLabel = "Unsupported network";
    ctaDisabled = true;
  } else if (!payAsset || !receiveAsset) {
    ctaLabel = "Select a token";
    ctaDisabled = true;
  } else if (!route) {
    ctaLabel = "No route between selected assets";
    ctaDisabled = true;
  } else if (parsedIn === undefined) {
    ctaLabel = "Invalid amount";
    ctaDisabled = true;
  } else if (parsedIn === 0n) {
    ctaLabel = "Enter an amount";
    ctaDisabled = true;
  } else if (insufficient) {
    ctaLabel = `Insufficient ${payAsset.symbol}`;
    ctaDisabled = true;
  } else if (isInitialQuoting || finalAmountOut === undefined) {
    ctaLabel = v4QuoteError || extQuoteError ? "Quote unavailable" : "Fetching quote…";
    ctaDisabled = true;
  } else if (needsPayApproval) {
    ctaLabel = `Approve ${payAsset.kind === "token" ? `$${payAsset.symbol}` : payAsset.symbol} & Swap`;
  } else if (route.kind === "two-hop") {
    ctaLabel = `Swap via ${route.viaQuote.symbol} (2 steps)`;
  } else {
    ctaLabel = "Swap";
  }

  if (pending) ctaLabel = stepLabel;

  const activeTokenLink =
    receiveAsset?.kind === "token"
      ? receiveAsset.tokenInfo
      : payAsset?.kind === "token"
        ? payAsset.tokenInfo
        : undefined;

  const activeExternalAsset =
    receiveAsset?.kind === "external"
      ? receiveAsset
      : payAsset?.kind === "external"
        ? payAsset
        : undefined;

  const payUsdNote = isBridgeMode
    ? parsedBridgeIn && parsedBridgeIn > 0n && bridgeQuoteQuery.data && !bridgeQuoteQuery.isError
      ? formatUsdString(bridgeQuoteQuery.data.fromAmountUSD)
      : null
    : parsedIn && parsedIn > 0n
      ? isExternalRoute && extQuoteQuery.data && !extQuoteQuery.isError && extQuoteQuery.data.fromAmountUSD
        ? formatUsdString(extQuoteQuery.data.fromAmountUSD)
        : payAsset?.isNative && liveEthUsd !== null
          ? formatUsd(parsedIn, liveEthUsd)
          : payAsset && isStableQuoteSymbol(payAsset.symbol)
            ? formatUsd(parsedIn, 1, payAsset.decimals)
            : payAsset?.kind === "external" && payAsset.priceUsd && payAsset.priceUsd > 0
              ? formatUsd(parsedIn, payAsset.priceUsd, payAsset.decimals)
              : null
      : null;

  const receiveUsdNote = isBridgeMode
    ? bridgeAmountOut && bridgeAmountOut > 0n && bridgeQuoteQuery.data && !bridgeQuoteQuery.isError
      ? formatUsdString(bridgeQuoteQuery.data.toAmountUSD)
      : null
    : finalAmountOut && finalAmountOut > 0n
      ? isExternalRoute && extQuoteQuery.data && !extQuoteQuery.isError && extQuoteQuery.data.toAmountUSD
        ? formatUsdString(extQuoteQuery.data.toAmountUSD)
        : receiveAsset?.isNative && liveEthUsd !== null
          ? formatUsd(finalAmountOut, liveEthUsd)
          : receiveAsset && isStableQuoteSymbol(receiveAsset.symbol)
            ? formatUsd(finalAmountOut, 1, receiveAsset.decimals)
            : receiveAsset?.kind === "external" && receiveAsset.priceUsd && receiveAsset.priceUsd > 0
              ? formatUsd(finalAmountOut, receiveAsset.priceUsd, receiveAsset.decimals)
              : null
      : null;

  const uniswapFallbackUrl =
    payAsset && receiveAsset ? buildUniswapSwapUrl(payAsset, receiveAsset) : null;

  const routerBadgeLabel = isBridgeMode
    ? bridgeQuoteQuery.data && !bridgeQuoteQuery.isError
      ? `LI.FI · ${bridgeQuoteQuery.data.toolName}`
      : "LI.FI Multi-DEX"
    : isExternalRoute
      ? extQuoteQuery.data && !extQuoteQuery.isError
        ? `LI.FI · ${extQuoteQuery.data.toolName}`
        : "LI.FI Multi-DEX"
      : isExternalFallback
        ? "Uniswap"
        : "Uniswap v4";

  const bridgeEtaLabel = formatBridgeEta(bridgeQuoteQuery.data?.executionDurationSec);

  return (
    <div className="mx-auto flex w-full max-w-[468px] flex-col gap-3.5 py-4 sm:py-8">
      {/* Flat, Minimal Centered Swap / Bridge Card */}
      <div className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
        {/* Card Header: Compact Swap | Bridge Segmented Toggle + LI.FI Multi-DEX Badge + Slippage Pill */}
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Swap or Bridge mode"
              className="inline-flex items-center rounded-xl border border-line bg-panel-2 p-0.5 text-xs sm:text-[13px] font-bold"
            >
              {(["swap", "bridge"] as const).map((tab) => {
                const active = mode === tab;
                return (
                  <button
                    key={tab}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => {
                      if (mode !== tab) {
                        setMode(tab);
                        setAmountInText("");
                      }
                    }}
                    className={`rounded-lg px-3 py-1 capitalize transition cursor-pointer ${
                      active
                        ? "bg-panel text-fg shadow-xs dark:bg-white/[0.11] dark:text-white"
                        : "text-fg-muted hover:text-fg"
                    }`}
                  >
                    {tab}
                  </button>
                );
              })}
            </div>

            <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-fg-subtle">
              {routerBadgeLabel}
            </span>
          </div>

          <div ref={slippageRef} className="relative">
            <button
              type="button"
              onClick={() => setSlippageOpen((v) => !v)}
              aria-label="Slippage settings"
              aria-expanded={slippageOpen}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
            >
              <span className="font-mono">{slippageBps / 100}%</span>
              <GearIcon />
            </button>

            {slippageOpen && (
              <div className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-line bg-panel p-3.5 shadow-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-fg-muted">Max slippage</span>
                  <span className="font-mono text-xs font-bold text-ink-600 dark:text-ink-300">
                    {slippageBps / 100}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SLIPPAGE_PRESETS.map((bps) => {
                    const active = slippageBps === bps && !customSlippage;
                    return (
                      <button
                        key={bps}
                        type="button"
                        onClick={() => {
                          setSlippageBps(bps);
                          setCustomSlippage("");
                        }}
                        className={`rounded-lg border py-1.5 font-mono text-xs font-semibold transition cursor-pointer ${
                          active
                            ? "border-ink-500 bg-ink-500 text-white dark:border-ink-400 dark:bg-ink-400"
                            : "border-line bg-panel-2 text-fg-muted hover:text-fg"
                        }`}
                      >
                        {bps / 100}%
                      </button>
                    );
                  })}
                </div>
                <div className="relative">
                  <input
                    inputMode="decimal"
                    placeholder="Custom (0.1 – 15)"
                    value={customSlippage}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/[^0-9.]/g, "");
                      setCustomSlippage(clean);
                      const pct = Number(clean);
                      if (Number.isFinite(pct) && pct >= 0.1 && pct <= 15) {
                        setSlippageBps(Math.round(pct * 100));
                      }
                    }}
                    className="input h-9 pr-7 font-mono text-xs"
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-fg-subtle">
                    %
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* "You pay" Box */}
        <div className="rounded-xl border border-line/80 bg-panel-2/80 p-4 transition-colors focus-within:border-ink-500/60">
          {isBridgeMode && (
            <div className="mb-2.5 space-y-1.5 border-b border-line/60 pb-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
                  From chain
                </span>
                <span className="font-mono text-[10.5px] text-fg-muted">
                  {bridgeSourceChain.name} → Ink
                </span>
              </div>
              <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {BRIDGE_SOURCE_OPTIONS.map((ch) => {
                  const active = ch.id === bridgeFromChainId;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setBridgeFromChainId(ch.id);
                        setBridgeFromTokenAddr(ch.tokens[0].address);
                        setAmountInText("");
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                        active
                          ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-white dark:bg-white dark:text-[#161619]"
                          : "border-line bg-panel text-fg-muted hover:text-fg"
                      }`}
                    >
                      <ChainIcon chainId={ch.id} size={14} />
                      <span>{ch.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mb-2 flex items-center justify-between text-xs text-fg-muted">
            <span className="font-medium">
              {isBridgeMode ? `You pay (${bridgeSourceChain.name})` : "You pay"}
            </span>
            <div className="flex items-center gap-1.5">
              {([25, 50, 100] as const).map((pct) => {
                const activeBal = isBridgeMode ? bridgePayBalance : payBalance;
                return (
                  <button
                    key={pct}
                    type="button"
                    disabled={!isConnected || !activeBal || activeBal === 0n}
                    onClick={() => applyQuickPct(pct)}
                    className="rounded-md border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    {pct === 100 ? "MAX" : `${pct}%`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <input
              inputMode="decimal"
              aria-label="You pay amount"
              placeholder="0"
              value={amountInText}
              onChange={(e) => setAmountInText(e.target.value.replace(/[^0-9.]/g, ""))}
              className="w-full min-w-0 bg-transparent font-mono text-2xl sm:text-[1.7rem] font-bold text-fg placeholder:text-fg-subtle/60 outline-none"
            />
            {isBridgeMode ? (
              <div className="flex shrink-0 items-center gap-1 rounded-full border border-line bg-panel p-1">
                {bridgeSourceChain.tokens.map((tok) => {
                  const active =
                    tok.address.toLowerCase() === bridgeFromToken.address.toLowerCase();
                  return (
                    <button
                      key={tok.address}
                      type="button"
                      onClick={() => {
                        setBridgeFromTokenAddr(tok.address);
                        setAmountInText("");
                      }}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold transition cursor-pointer ${
                        active
                          ? "bg-panel-2 text-fg ring-1 ring-line"
                          : "text-fg-muted hover:text-fg"
                      }`}
                    >
                      {tok.isNative && bridgeFromChainId === 137 ? (
                        <ChainIcon chainId={137} size={16} />
                      ) : (
                        <PairLogo
                          logo={tok.logo}
                          symbol={tok.symbol}
                          padded={tok.logoPadded}
                          size={16}
                        />
                      )}
                      <span>{tok.symbol}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <TokenPill asset={payAsset} onClick={() => setSelectorSide("pay")} />
            )}
          </div>

          <div className="mt-2.5 flex items-center justify-between text-xs text-fg-subtle">
            <span className="font-mono">{payUsdNote ?? ""}</span>
            <span>
              Balance:{" "}
              <span className="font-mono font-medium text-fg-muted">
                {isBridgeMode
                  ? bridgePayBalance !== undefined
                    ? `${formatQuoteUnits(bridgePayBalance, bridgeFromToken.decimals, 4)} ${bridgeFromToken.symbol}`
                    : "–"
                  : payBalance !== undefined && payAsset
                    ? payAsset.kind !== "token"
                      ? `${formatQuoteUnits(payBalance, payAsset.decimals, 4)} ${payAsset.symbol}`
                      : `${formatTokenAmount(payBalance, payAsset.decimals)} ${payAsset.symbol}`
                    : "–"}
              </span>
            </span>
          </div>
        </div>

        {/* Centered Reverse Flip Button (Swap) or Directional Arrow (Bridge -> Ink) */}
        <div className="relative z-10 -my-3 flex justify-center">
          {isBridgeMode ? (
            <div
              aria-hidden="true"
              className="grid h-9 w-9 place-items-center rounded-xl border-2 border-panel bg-panel-2 text-fg-muted"
            >
              <ArrowDownIcon />
            </div>
          ) : (
            <button
              type="button"
              onClick={handleFlip}
              disabled={!payAsset || !receiveAsset}
              aria-label="Reverse swap direction"
              title="Switch tokens"
              className="grid h-9 w-9 place-items-center rounded-xl border-2 border-panel bg-panel-2 text-fg-muted transition hover:border-ink-500/50 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <FlipIcon />
            </button>
          )}
        </div>

        {/* "You receive" Box */}
        <div className="rounded-xl border border-line/80 bg-panel-2/80 p-4">
          <div className="mb-2 flex items-center justify-between text-xs text-fg-muted">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span>{isBridgeMode ? "You receive on Ink" : "You receive"}</span>
              {isBridgeMode && <ChainIcon chainId={EXTERNAL_SWAP_CHAIN_ID} size={15} />}
            </span>
            {!isBridgeMode && route?.kind === "two-hop" && (
              <span className="rounded-full bg-ink-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-600 dark:bg-ink-400/18 dark:text-ink-300">
                2-step via {route.viaQuote.symbol}
              </span>
            )}
            {isBridgeMode && bridgeEtaLabel && (
              <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-[10px] font-semibold text-fg-muted">
                ETA {bridgeEtaLabel}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <input
              readOnly
              aria-label="You receive estimated amount"
              placeholder={tokensLoading ? "…" : "0"}
              value={outputDisplay}
              className={`w-full min-w-0 bg-transparent font-mono text-2xl sm:text-[1.7rem] font-bold text-fg placeholder:text-fg-subtle/60 outline-none ${
                activeIsQuoting ? "opacity-50" : ""
              }`}
            />
            <TokenPill asset={receiveAsset} onClick={() => setSelectorSide("receive")} />
          </div>

          <div className="mt-2.5 flex items-center justify-between text-xs text-fg-subtle">
            <span className="font-mono">{receiveUsdNote ?? ""}</span>
            <span>
              Balance:{" "}
              <span className="font-mono font-medium text-fg-muted">
                {receiveBalance !== undefined && receiveAsset
                  ? receiveAsset.kind !== "token"
                    ? `${formatQuoteUnits(receiveBalance, receiveAsset.decimals, 4)} ${receiveAsset.symbol}`
                    : `${formatTokenAmount(receiveBalance, receiveAsset.decimals)} ${receiveAsset.symbol}`
                  : "–"}
              </span>
            </span>
          </div>
        </div>

        {/* Bridge Mode Route & Breakdown */}
        {isBridgeMode && receiveAsset && receiveAsset.hasDexPool !== false && (
          <div className="mt-3 space-y-1.5 rounded-xl border border-line/70 bg-panel-2/45 px-3.5 py-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Route</span>
              <span className="font-mono font-medium text-fg">
                {bridgeSourceChain.shortLabel} {bridgeFromToken.symbol} → Ink {receiveAsset.symbol}
                {bridgeQuoteQuery.data && !bridgeQuoteQuery.isError
                  ? ` · ${bridgeQuoteQuery.data.toolName}`
                  : " · LI.FI"}
              </span>
            </div>

            {bridgeEtaLabel && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-muted">Est. time</span>
                <span className="font-mono text-fg">{bridgeEtaLabel}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Aggregator fee</span>
              <span className="font-mono text-fg-muted">
                {bridgeQuoteQuery.data && !bridgeQuoteQuery.isError
                  ? `${bridgeQuoteQuery.data.feePct}% (LI.FI · 0% Inktus)`
                  : "LI.FI Multi-DEX · 0% Inktus"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Slippage</span>
              <button
                type="button"
                onClick={() => setSlippageOpen(true)}
                className="font-mono font-semibold text-ink-600 hover:underline dark:text-ink-300 cursor-pointer"
              >
                {slippageBps / 100}%
              </button>
            </div>

            {bridgeAmountOut !== undefined && debouncedBridgeIn > 0n && (
              <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-1.5">
                <span className="text-fg-muted">Min. received</span>
                <span className="font-mono font-bold text-fg">
                  {receiveAsset.kind !== "token"
                    ? `${formatQuoteUnits(bridgeMinOut, receiveAsset.decimals, 6)} ${receiveAsset.symbol}`
                    : `${formatTokenAmount(bridgeMinOut, receiveAsset.decimals)} ${receiveAsset.symbol}`}
                </span>
              </div>
            )}

            {bridgeQuoteQuery.isError && !bridgeInputStale && (
              <div className="space-y-2 border-t border-line/60 pt-2">
                <p className="text-down">{bridgeQuoteQuery.error.message}</p>
                <button
                  type="button"
                  onClick={() => void bridgeQuoteQuery.refetch()}
                  className="inline-flex items-center rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
                >
                  Retry quote
                </button>
              </div>
            )}
          </div>
        )}

        {isBridgeMode && receiveAsset?.hasDexPool === false && (
          <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-800 dark:text-amber-200">
            <div className="font-semibold">No DEX pool yet (bonding curve / ungraduated)</div>
            <p className="mt-1 opacity-90">
              Select a graduated Ink token (or bridge ETH/USDC to Ink first).
            </p>
          </div>
        )}

        {/* Swap Mode Route & Breakdown Row */}
        {!isBridgeMode && route && route.kind === "ungraduated" && (
          <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-800 dark:text-amber-200">
            <div className="font-semibold">No DEX pool yet (bonding curve / ungraduated)</div>
            <p className="mt-1 opacity-90">
              <span className="font-mono font-semibold">{route.asset.symbol}</span> exists on Ink
              Mainnet (<span className="font-mono">{shortAddress(route.asset.address, 4)}</span>)
              but does not have active graduated DEX liquidity yet.
            </p>
          </div>
        )}

        {!isBridgeMode && route && route.kind === "external-fallback" && payAsset && receiveAsset && uniswapFallbackUrl && (
          <div className="mt-3 flex flex-col gap-2.5 rounded-xl border border-line/70 bg-panel-2/45 px-3.5 py-3 text-xs">
            <p className="text-fg-muted">
              In-app multi-DEX routing for quote &amp; stock pairs runs on{" "}
              <span className="font-semibold text-fg">Ink Mainnet</span>. Swap{" "}
              <span className="font-mono font-semibold text-fg">
                {payAsset.symbol} → {receiveAsset.symbol}
              </span>{" "}
              externally on Uniswap or switch to Ink Mainnet.
            </p>
            <a
              href={uniswapFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-ink-600 transition hover:border-ink-500/60 dark:text-ink-300"
            >
              Swap on Uniswap ↗
            </a>
          </div>
        )}

        {!isBridgeMode && route && route.kind !== "external-fallback" && route.kind !== "ungraduated" && payAsset && receiveAsset && (
          <div className="mt-3 space-y-1.5 rounded-xl border border-line/70 bg-panel-2/45 px-3.5 py-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Rate</span>
              {breakdown ? (
                <button
                  type="button"
                  onClick={() => setInvertRate((v) => !v)}
                  title="Click to invert rate"
                  className="font-mono font-semibold text-fg hover:text-ink-600 dark:hover:text-ink-300 cursor-pointer"
                >
                  {invertRate
                    ? `1 ${receiveAsset.symbol} ≈ ${formatSmall(breakdown.rateInverse, 4)} ${payAsset.symbol}`
                    : `1 ${payAsset.symbol} ≈ ${
                        breakdown.rateForward >= 1000
                          ? compact(breakdown.rateForward)
                          : formatSmall(breakdown.rateForward, 4)
                      } ${receiveAsset.symbol}`}
                </button>
              ) : (
                <span className="font-mono text-fg-subtle">
                  {isQuoting ? "Quoting…" : "Enter amount"}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Route</span>
              <span className="font-mono font-medium text-fg">
                {route.kind === "external-aggregator"
                  ? `${payAsset.symbol} → ${receiveAsset.symbol} · ${
                      extQuoteQuery.data && !extQuoteQuery.isError
                        ? `LI.FI (${extQuoteQuery.data.toolName})`
                        : "via LI.FI"
                    }`
                  : route.kind === "two-hop"
                    ? `${payAsset.symbol} → ${route.viaQuote.symbol} → ${receiveAsset.symbol}`
                    : `${payAsset.symbol} → ${receiveAsset.symbol} · Direct v4`}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">
                {route.kind === "external-aggregator" ? "Aggregator fee" : "Swap fee"}
              </span>
              <span className="font-mono text-fg-muted">
                {breakdown
                  ? breakdown.taxQuoteText
                    ? `${breakdown.taxQuoteText} · ${breakdown.taxSummary}`
                    : breakdown.taxSummary
                  : route.kind === "external-aggregator"
                    ? "0.25% (LI.FI · 0% Inktus)"
                    : route.kind === "direct-buy" || route.kind === "direct-sell"
                      ? route.token.totalFeeBps > 0
                        ? route.token.taxBps === 0
                          ? `${formatTaxBps(route.token.protocolBaseFeeBps)} protocol fee`
                          : `${formatTaxBps(route.token.totalFeeBps)} (${route.quote.symbol})`
                        : "0% (Tax-free)"
                      : "Per-pool swap fee"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">Slippage</span>
              <button
                type="button"
                onClick={() => setSlippageOpen(true)}
                className="font-mono font-semibold text-ink-600 hover:underline dark:text-ink-300 cursor-pointer"
              >
                {slippageBps / 100}%
              </button>
            </div>

            {finalAmountOut !== undefined && debouncedIn > 0n && (
              <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-1.5">
                <span className="text-fg-muted">Min. received</span>
                <span className="font-mono font-bold text-fg">
                  {receiveAsset.kind !== "token"
                    ? `${formatQuoteUnits(minFinalOut, receiveAsset.decimals, 6)} ${receiveAsset.symbol}`
                    : `${formatTokenAmount(minFinalOut, receiveAsset.decimals)} ${receiveAsset.symbol}`}
                </span>
              </div>
            )}

            {v4QuoteError && !inputStale && (
              <p className="pt-1 text-down">{v4QuoteError.shortMessage ?? "Quote unavailable for this amount."}</p>
            )}

            {extQuoteError && !inputStale && (
              <div className="space-y-2 border-t border-line/60 pt-2">
                <p className="text-down">{extQuoteError.message}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void extQuoteQuery.refetch()}
                    className="inline-flex items-center rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
                  >
                    Retry quote
                  </button>
                  {uniswapFallbackUrl && (
                    <a
                      href={uniswapFallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-ink-600 transition hover:border-ink-500/60 dark:text-ink-300"
                    >
                      Swap on Uniswap ↗
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Primary Violet CTA */}
        <button
          type="button"
          disabled={ctaDisabled}
          onClick={() => {
            if (!isConnected) {
              openConnectModal?.();
              return;
            }
            if (isBridgeMode) {
              if (walletChainId !== bridgeFromChainId) {
                void switchChainAsync({ chainId: bridgeFromChainId });
                return;
              }
              void executeBridge();
              return;
            }
            if (wrongNetwork || walletChainId !== chainId) {
              void switchChainAsync({ chainId });
              return;
            }
            void executeSwap();
          }}
          className="mt-3.5 w-full rounded-xl bg-[#6D28D9] py-3.5 text-base font-bold text-white transition hover:bg-[#7C3AED] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#7C3AED] dark:hover:bg-[#9D4EDD] cursor-pointer"
        >
          {ctaLabel}
        </button>

        {((!isBridgeMode && needsPayApproval && !isExternalFallback) || needsBridgeApproval) && !pending && (
          <p className="mt-2.5 text-center text-xs text-fg-subtle">
            Requires a one-time ERC-20 approval for{" "}
            <span className="font-mono">
              {isBridgeMode || isExternalRoute ? "LiFiDiamond" : "InktusSwapRouter"}
            </span>{" "}
            before {isBridgeMode ? "bridging" : "swapping"}.
          </p>
        )}
      </div>

      {/* Compact Click-to-Select Chain Logos Bar directly below Swap/Bridge Card */}
      <div className="space-y-2 rounded-2xl border border-line/80 bg-panel px-3.5 py-3">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {(isBridgeMode ? BRIDGE_SOURCE_OPTIONS : CROSS_CHAIN_OPTIONS).map((ch) => {
              const isInkDirect = ch.id === EXTERNAL_SWAP_CHAIN_ID;
              const isActiveSource = isBridgeMode
                ? ch.id === bridgeFromChainId
                : isInkDirect;

              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => handleSelectChainBar(ch.id)}
                  title={
                    isInkDirect
                      ? "Swap directly on Ink Mainnet"
                      : `Bridge from ${ch.name} to Ink`
                  }
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    isActiveSource
                      ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-white dark:bg-white dark:text-[#161619]"
                      : "border-line bg-panel-2/75 text-fg-muted hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
                  }`}
                >
                  <ChainIcon chainId={ch.id} size={15} />
                  <span>{ch.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <span className="shrink-0 font-mono text-[11px] text-fg-subtle">
            {isBridgeMode ? `${bridgeSourceChain.shortLabel} → Ink` : "Ink Mainnet"}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-2 text-xs">
          {activeTokenLink ? (
            <>
              <span className="truncate text-fg-muted">
                Trading <strong className="text-fg">${activeTokenLink.symbol}</strong> (
                {activeTokenLink.quoteSymbol} pair)
              </span>
              <Link
                href={`/token/${activeTokenLink.token}`}
                className="shrink-0 font-semibold text-ink-600 hover:underline dark:text-ink-300"
              >
                View chart →
              </Link>
            </>
          ) : activeExternalAsset ? (
            <>
              <span className="truncate text-fg-muted">
                Trading <strong className="text-fg">{activeExternalAsset.symbol}</strong> (
                {activeExternalAsset.dexName || activeExternalAsset.sourceTag || "Ink DEX"})
              </span>
              <Link
                href={`/spot?token=${encodeURIComponent(activeExternalAsset.address)}`}
                className="shrink-0 font-semibold text-ink-600 hover:underline dark:text-ink-300"
              >
                Open in Discover →
              </Link>
            </>
          ) : (
            <>
              <span className="truncate text-fg-muted">
                {isBridgeMode && receiveAsset
                  ? `Bridging ${bridgeFromToken.symbol} (${bridgeSourceChain.shortLabel}) → ${receiveAsset.symbol} (Ink)`
                  : payAsset && receiveAsset
                    ? `Swapping ${payAsset.symbol} / ${receiveAsset.symbol} on ${getChain(chainId).name}`
                    : "Ink Mainnet Swap & Bridge"}
              </span>
              <Link
                href="/spot"
                className="shrink-0 font-semibold text-ink-600 hover:underline dark:text-ink-300"
              >
                Discover →
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Token Selector Modal */}
      <TokenSelectModal
        open={selectorSide !== null}
        title={selectorSide === "pay" ? "Select token to pay" : "Select token to receive"}
        selectedId={selectorSide === "pay" ? payAsset?.id : receiveAsset?.id}
        options={selectorOptions}
        walletAddress={address}
        chainId={chainId}
        onImportAsset={(asset) => {
          setImportedAssets((prev) =>
            prev.some((a) => a.id === asset.id) ? prev : [...prev, asset],
          );
        }}
        onSelect={(asset) => {
          if (selectorSide === "pay") handleSelectPay(asset);
          else handleSelectReceive(asset);
        }}
        onClose={() => setSelectorSide(null)}
      />
    </div>
  );
}

function TokenPill({ asset, onClick }: { asset?: SwapAsset; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-2 rounded-full border border-line bg-panel py-1.5 pl-2 pr-3 text-sm font-bold text-fg transition hover:border-ink-500/60 cursor-pointer"
    >
      {asset ? (
        <>
          {asset.kind !== "token" ? (
            <PairLogo logo={asset.logo} symbol={asset.symbol} padded={asset.logoPadded} size={24} />
          ) : (
            <TokenAvatar image={asset.image} symbol={asset.symbol} size={24} />
          )}
          <span className="max-w-[100px] truncate">
            {asset.kind === "token" ? `$${asset.symbol}` : asset.symbol}
          </span>
        </>
      ) : (
        <span className="pl-1.5 text-ink-600 dark:text-ink-300">Select</span>
      )}
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-fg-subtle"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  );
}

function ArrowDownIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </svg>
  );
}

function FlipIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m7 15 5 5 5-5" />
      <path d="m7 9 5-5 5 5" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export default function SwapPage() {
  return (
    <Suspense fallback={<div className="mx-auto my-8 h-[420px] max-w-[468px] animate-pulse rounded-2xl border border-line bg-panel" />}>
      <SwapContent />
    </Suspense>
  );
}
