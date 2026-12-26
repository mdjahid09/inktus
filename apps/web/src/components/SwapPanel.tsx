"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useAccount,
  useBalance,
  useReadContract,
  useSendTransaction,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { toast } from "sonner";
import { formatUnits, parseAbi, parseEther, parseUnits, type Address } from "viem";
import { ChainIcon } from "@/components/ChainIcon";
import { inktusSwapRouterAbi } from "@/contracts/v4/InktusSwapRouterAbi";
import { inktusTokenAbi } from "@/contracts/v4/InktusTokenAbi";
import { mockXStockAbi } from "@/contracts/v4/MockXStockAbi";
import { findQuoteCurrency, type V4ChainConfig } from "@/contracts/v4Config";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { useDebounce } from "@/hooks/useDebounce";
import { useTxToast } from "@/hooks/useTxToast";
import { useV4Quote } from "@/hooks/useV4Quote";
import type { SupportedChainId, WagmiChainId } from "@/lib/chains";
import {
  CROSS_CHAIN_OPTIONS,
  EXTERNAL_SWAP_CHAIN_ID,
  ExternalSwapFetchError,
  fetchExternalSwapQuote,
  formatBridgeEta,
  getCrossChainOption,
  type ChainPaymentToken,
  type CrossChainId,
  type ExternalSwapQuote,
} from "@/lib/externalSwap";
import { formatQuoteUnits, formatTaxBps, formatTokenAmount } from "@/lib/format";
import { previewHookTax } from "@/lib/v4";

const SLIPPAGES = [50, 100, 300] as const;
const SELL_PRESETS = [25, 50, 75, 100];
const CROSS_ETH_PRESETS = ["0.01", "0.05", "0.1"];
const CROSS_STABLE_PRESETS = ["25", "100", "250"];
const BPS = 10_000n;
const GAS_BUFFER = parseEther("0.0002");

const erc20Abi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

interface Props {
  info: V4TokenInfo;
  v4: V4ChainConfig;
  chainId: SupportedChainId;
  initialMode?: "buy" | "sell";
  onTraded?: () => void;
}

function safeParse(value: string, decimals = 18): bigint | undefined {
  if (!value) return 0n;
  try {
    return decimals === 18 ? parseEther(value) : parseUnits(value, decimals);
  } catch {
    return undefined;
  }
}

export function SwapPanel({ info, v4, chainId, initialMode = "buy", onTraded }: Props) {
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();

  const [mode, setMode] = useState<"buy" | "sell">(initialMode);
  const [payChainId, setPayChainId] = useState<CrossChainId>(EXTERNAL_SWAP_CHAIN_ID);
  const [crossTokenAddr, setCrossTokenAddr] = useState<Address | null>(null);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState<number>(100);
  const [stepLabel, setStepLabel] = useState<string | null>(null);

  const supportsCrossChainBuy = chainId === EXTERNAL_SWAP_CHAIN_ID;
  const isCrossChainBuy = supportsCrossChainBuy && mode === "buy" && payChainId !== EXTERNAL_SWAP_CHAIN_ID;
  const activePayChain = useMemo(
    () => getCrossChainOption(payChainId) ?? CROSS_CHAIN_OPTIONS[0],
    [payChainId],
  );
  const activeCrossToken: ChainPaymentToken = useMemo(() => {
    if (crossTokenAddr) {
      const match = activePayChain.tokens.find(
        (t) => t.address.toLowerCase() === crossTokenAddr.toLowerCase(),
      );
      if (match) return match;
    }
    return activePayChain.tokens[0];
  }, [activePayChain, crossTokenAddr]);

  const effectiveExecChainId: WagmiChainId = isCrossChainBuy ? payChainId : chainId;
  const runTx = useTxToast(effectiveExecChainId);

  const quoteOpt = useMemo(() => findQuoteCurrency(v4, info.quoteCurrency), [v4, info.quoteCurrency]);

  const { data: ethBalance, refetch: refetchEth } = useBalance({
    address,
    chainId,
    query: { enabled: !!address, refetchInterval: 4_000 },
  });

  const { data: quoteErc20Balance, refetch: refetchQuoteErc20 } = useReadContract({
    address: !info.quoteIsNative ? info.quoteCurrency : undefined,
    abi: mockXStockAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId,
    query: { enabled: !!address && !info.quoteIsNative, refetchInterval: 4_000 },
  });

  const { data: crossNativeBalance, refetch: refetchCrossNative } = useBalance({
    address,
    chainId: payChainId,
    query: {
      enabled: !!address && isCrossChainBuy && activeCrossToken.isNative,
      refetchInterval: 6_000,
    },
  });

  const { data: crossErc20Balance, refetch: refetchCrossErc20 } = useReadContract({
    address: isCrossChainBuy && !activeCrossToken.isNative ? activeCrossToken.address : undefined,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: payChainId,
    query: {
      enabled: !!address && isCrossChainBuy && !activeCrossToken.isNative,
      refetchInterval: 6_000,
    },
  });

  const { data: crossAllowance, refetch: refetchCrossAllowance } = useReadContract({
    address: isCrossChainBuy && !activeCrossToken.isNative ? activeCrossToken.address : undefined,
    abi: erc20Abi,
    functionName: "allowance",
    args: address ? [address, activePayChain.diamond] : undefined,
    chainId: payChainId,
    query: {
      enabled: !!address && isCrossChainBuy && !activeCrossToken.isNative,
      refetchInterval: 5_000,
    },
  });

  const { data: tokenBalance, refetch: refetchToken } = useReadContract({
    address: info.token,
    abi: inktusTokenAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId,
    query: { enabled: !!address, refetchInterval: 4_000 },
  });

  // Allowance checks for InktusSwapRouter (needed on Sell, and on Buy when quote is ERC-20 like wNVDAx)
  const { data: tokenAllowance, refetch: refetchTokenAllowance } = useReadContract({
    address: info.token,
    abi: inktusTokenAbi,
    functionName: "allowance",
    args: address ? [address, v4.swapRouter] : undefined,
    chainId,
    query: { enabled: !!address, refetchInterval: 4_000 },
  });

  const { data: quoteAllowance, refetch: refetchQuoteAllowance } = useReadContract({
    address: !info.quoteIsNative ? info.quoteCurrency : undefined,
    abi: mockXStockAbi,
    functionName: "allowance",
    args: address ? [address, v4.swapRouter] : undefined,
    chainId,
    query: { enabled: !!address && !info.quoteIsNative && !isCrossChainBuy, refetchInterval: 4_000 },
  });

  const inputDecimals =
    mode === "buy" ? (isCrossChainBuy ? activeCrossToken.decimals : quoteOpt.decimals) : 18;
  const activePaySymbol =
    mode === "buy" ? (isCrossChainBuy ? activeCrossToken.symbol : info.quoteSymbol) : info.symbol;
  const parsed = safeParse(amount, inputDecimals);
  const debounced = useDebounce(parsed ?? 0n, 240);

  // Strict Uniswap v4 swap direction:
  // Buy  (quote -> token): zeroForOne = !tokenIsCurrency0
  // Sell (token -> quote): zeroForOne =  tokenIsCurrency0
  const zeroForOne = mode === "buy" ? !info.tokenIsCurrency0 : info.tokenIsCurrency0;

  const quote = useV4Quote({
    chainId,
    quoter: v4.quoter,
    poolKey: info.poolKey,
    zeroForOne,
    amountIn: debounced,
    enabled: !isCrossChainBuy && debounced > 0n,
  });

  const crossQuote = useQuery<ExternalSwapQuote, ExternalSwapFetchError>({
    queryKey: [
      "swap-panel-bridge-buy",
      payChainId,
      EXTERNAL_SWAP_CHAIN_ID,
      activeCrossToken.address.toLowerCase(),
      info.token.toLowerCase(),
      debounced.toString(),
      slippage,
      address?.toLowerCase() ?? "preview",
    ],
    enabled: isCrossChainBuy && debounced > 0n,
    queryFn: ({ signal }) =>
      fetchExternalSwapQuote(
        {
          chainId: EXTERNAL_SWAP_CHAIN_ID,
          fromChainId: payChainId,
          toChainId: EXTERNAL_SWAP_CHAIN_ID,
          fromToken: activeCrossToken.address,
          toToken: info.token,
          fromAmount: debounced,
          slippageBps: slippage,
          fromAddress: address,
          scope: "dex",
        },
        signal,
      ),
    staleTime: 6_000,
    refetchInterval: 12_000,
    retry: 0,
  });

  const quoteStale = debounced !== (parsed ?? 0n);
  const slip = BigInt(slippage);

  const crossView = useMemo(() => {
    if (!isCrossChainBuy || !crossQuote.data || crossQuote.isError || debounced === 0n) {
      return undefined;
    }
    try {
      const out = BigInt(crossQuote.data.toAmount);
      const minOut = BigInt(crossQuote.data.toAmountMin);
      return {
        out,
        minOut,
        toolName: crossQuote.data.toolName,
        eta: formatBridgeEta(crossQuote.data.executionDurationSec),
      };
    } catch {
      return undefined;
    }
  }, [isCrossChainBuy, crossQuote.data, crossQuote.isError, debounced]);

  const view = useMemo(() => {
    if (isCrossChainBuy) return undefined;
    const out = quote.data?.amountOut;
    if (out === undefined || debounced === 0n) return undefined;
    const minOut = (out * (BPS - slip)) / BPS;

    const priceScale = 10n ** BigInt(Math.max(0, 36 - quoteOpt.decimals));

    if (mode === "buy") {
      const tax = previewHookTax(debounced, info.taxBps, info.protocolBaseFeeBps);
      const netQuote = debounced > tax.totalTax ? debounced - tax.totalTax : 0n;
      const effPrice = out > 0n ? (netQuote * priceScale) / out : 0n;
      const impact =
        info.price > 0n && effPrice > info.price ? Number(((effPrice - info.price) * 10_000n) / info.price) / 100 : 0;
      return { out, minOut, taxAmount: tax.totalTax, impact };
    } else {
      // On Sell, `out` is net quote received after combined hook fee (protocolBaseFeeBps + taxBps).
      const totalFeeBps = info.totalFeeBps;
      const grossQuote =
        totalFeeBps > 0 && totalFeeBps < 10_000 ? (out * BPS) / (BPS - BigInt(totalFeeBps)) : out;
      const taxAmount = grossQuote > out ? grossQuote - out : 0n;
      const effPrice = debounced > 0n ? (grossQuote * priceScale) / debounced : 0n;
      const impact =
        info.price > 0n && effPrice > 0n && info.price > effPrice
          ? Number(((info.price - effPrice) * 10_000n) / info.price) / 100
          : 0;
      return { out, minOut, taxAmount, impact };
    }
  }, [
    isCrossChainBuy,
    quote.data,
    debounced,
    slip,
    mode,
    info.taxBps,
    info.protocolBaseFeeBps,
    info.totalFeeBps,
    info.price,
    quoteOpt.decimals,
  ]);

  const activeQuoteBalance = isCrossChainBuy
    ? activeCrossToken.isNative
      ? crossNativeBalance?.value
      : crossErc20Balance
    : info.quoteIsNative
      ? ethBalance?.value
      : quoteErc20Balance;

  const insufficient =
    parsed !== undefined &&
    parsed > 0n &&
    (mode === "buy"
      ? activeQuoteBalance !== undefined && parsed > activeQuoteBalance
      : tokenBalance !== undefined && parsed > tokenBalance);

  const needsApproval =
    parsed !== undefined &&
    parsed > 0n &&
    (mode === "sell"
      ? (tokenAllowance ?? 0n) < parsed
      : isCrossChainBuy
        ? !activeCrossToken.isNative && (crossAllowance ?? 0n) < parsed
        : !info.quoteIsNative && (quoteAllowance ?? 0n) < parsed);

  function switchMode(m: "buy" | "sell") {
    setMode(m);
    setAmount("");
  }

  function setSellPct(pct: number) {
    if (!tokenBalance) return;
    const v = (tokenBalance * BigInt(pct)) / 100n;
    setAmount(formatUnits(v, 18));
  }

  function setMaxBuy() {
    if (activeQuoteBalance === undefined) return;
    const isNativePay = isCrossChainBuy ? activeCrossToken.isNative : info.quoteIsNative;
    const v = isNativePay
      ? activeQuoteBalance > GAS_BUFFER
        ? activeQuoteBalance - GAS_BUFFER
        : 0n
      : activeQuoteBalance;
    setAmount(formatUnits(v, inputDecimals));
  }

  async function submit() {
    if (!isConnected || !address) return openConnectModal?.();
    if (!parsed || parsed === 0n || quoteStale) return;

    try {
      if (isCrossChainBuy) {
        if (!crossView) return;
        if (walletChainId !== payChainId) {
          setStepLabel(`Switching to ${activePayChain.name}…`);
          await switchChainAsync({ chainId: payChainId });
        }

        const expectedDiamond = activePayChain.diamond;
        if (!activeCrossToken.isNative && (crossAllowance ?? 0n) < parsed) {
          if (
            crossQuote.data &&
            crossQuote.data.approvalAddress.toLowerCase() !== expectedDiamond.toLowerCase()
          ) {
            toast.error("Approval target verification failed. Cancelled.");
            return;
          }
          setStepLabel(`Approving ${activeCrossToken.symbol} on ${activePayChain.shortLabel}…`);
          const app = await runTx(`Approve ${activeCrossToken.symbol}`, () =>
            writeContractAsync({
              address: activeCrossToken.address,
              abi: erc20Abi,
              functionName: "approve",
              args: [expectedDiamond, parsed],
              chainId: payChainId,
            }),
          );
          if (app?.status !== "success") return;
          await refetchCrossAllowance();
        }

        setStepLabel("Refreshing bridge route…");
        let freshQuote: ExternalSwapQuote;
        try {
          freshQuote = await fetchExternalSwapQuote({
            chainId: EXTERNAL_SWAP_CHAIN_ID,
            fromChainId: payChainId,
            toChainId: EXTERNAL_SWAP_CHAIN_ID,
            fromToken: activeCrossToken.address,
            toToken: info.token,
            fromAmount: parsed,
            slippageBps: slippage,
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
          toast.error("Invalid transaction value returned by quote provider.");
          return;
        }

        const valueValid = activeCrossToken.isNative ? txValue >= parsed : true;
        if (
          freshQuote.tx.to.toLowerCase() !== expectedDiamond.toLowerCase() ||
          freshQuote.tx.chainId !== payChainId ||
          freshQuote.approvalAddress.toLowerCase() !== expectedDiamond.toLowerCase() ||
          freshQuote.fromToken.toLowerCase() !== activeCrossToken.address.toLowerCase() ||
          freshQuote.toToken.toLowerCase() !== info.token.toLowerCase() ||
          freshQuote.fromAmount !== parsed.toString() ||
          !freshQuote.tx.data.startsWith("0x") ||
          freshQuote.tx.data.length <= 10 ||
          !valueValid
        ) {
          toast.error("Router verification failed. Order cancelled for safety.");
          return;
        }

        setStepLabel(`Bridging & Buying $${info.symbol}…`);
        const receipt = await runTx(
          `Bridge & Buy $${info.symbol} (${activePayChain.shortLabel} ${activeCrossToken.symbol} → Ink)`,
          () =>
            sendTransactionAsync({
              to: expectedDiamond,
              data: freshQuote.tx.data,
              value: txValue,
              chainId: payChainId,
            }),
        );

        if (receipt?.status === "success") {
          setAmount("");
          void refetchCrossNative();
          void refetchCrossErc20();
          void refetchToken();
          onTraded?.();
        }
        return;
      }

      if (!view) return;
      if (walletChainId !== chainId) {
        setStepLabel("Switching network…");
        await switchChainAsync({ chainId });
      }

      // ERC-20 approval step when selling tokens OR buying with ERC-20 quote (wNVDAx)
      if (mode === "sell" && (tokenAllowance ?? 0n) < parsed) {
        setStepLabel(`Approving $${info.symbol}…`);
        const app = await runTx(`Approve $${info.symbol}`, () =>
          writeContractAsync({
            address: info.token,
            abi: inktusTokenAbi,
            functionName: "approve",
            args: [v4.swapRouter, parsed],
            chainId,
          }),
        );
        if (app?.status !== "success") return;
        await refetchTokenAllowance();
      } else if (mode === "buy" && !info.quoteIsNative && (quoteAllowance ?? 0n) < parsed) {
        setStepLabel(`Approving ${info.quoteSymbol}…`);
        const app = await runTx(`Approve ${info.quoteSymbol}`, () =>
          writeContractAsync({
            address: info.quoteCurrency,
            abi: mockXStockAbi,
            functionName: "approve",
            args: [v4.swapRouter, parsed],
            chainId,
          }),
        );
        if (app?.status !== "success") return;
        await refetchQuoteAllowance();
      }

      setStepLabel(mode === "buy" ? `Buying $${info.symbol}…` : `Selling $${info.symbol}…`);
      const receipt = await runTx(mode === "buy" ? `Buy $${info.symbol}` : `Sell $${info.symbol}`, () =>
        writeContractAsync({
          address: v4.swapRouter,
          abi: inktusSwapRouterAbi,
          functionName: "swapExactIn",
          args: [
            {
              currency0: info.poolKey.currency0,
              currency1: info.poolKey.currency1,
              fee: info.poolKey.fee,
              tickSpacing: info.poolKey.tickSpacing,
              hooks: info.poolKey.hooks,
            },
            zeroForOne,
            parsed,
            view.minOut,
            address,
          ],
          value: mode === "buy" && info.quoteIsNative ? parsed : 0n,
          chainId,
        }),
      );

      if (receipt?.status === "success") {
        setAmount("");
        void refetchEth();
        void refetchQuoteErc20();
        void refetchToken();
        onTraded?.();
      }
    } catch {
      /* handled by toast or wallet reject */
    } finally {
      setStepLabel(null);
    }
  }

  const pending = stepLabel !== null;
  const quoteError = isCrossChainBuy
    ? crossQuote.error
      ? { shortMessage: crossQuote.error.message }
      : null
    : (quote.error as { shortMessage?: string } | null);
  const activeQuoteReady = isCrossChainBuy ? Boolean(crossView) : Boolean(view);
  const activeQuoteFetching = isCrossChainBuy ? crossQuote.isFetching : quote.isFetching;

  let cta = isCrossChainBuy
    ? needsApproval
      ? `Approve ${activeCrossToken.symbol} & Bridge & Buy`
      : `Bridge & Buy $${info.symbol}`
    : mode === "buy"
      ? needsApproval
        ? `Approve ${info.quoteSymbol} & Buy`
        : `Buy $${info.symbol}`
      : needsApproval
        ? `Approve $${info.symbol} & Sell`
        : `Sell $${info.symbol}`;

  let disabled = pending;
  if (!isConnected) {
    cta = "Connect Wallet";
    disabled = false;
  } else if (parsed === undefined) {
    cta = "Invalid amount";
    disabled = true;
  } else if (!parsed) {
    cta = isCrossChainBuy ? `Bridge & Buy $${info.symbol}` : "Enter an amount";
    disabled = true;
  } else if (insufficient) {
    cta = `Insufficient ${activePaySymbol}${isCrossChainBuy ? ` (${activePayChain.shortLabel})` : ""}`;
    disabled = true;
  } else if (!activeQuoteReady || quoteStale) {
    cta = quoteError
      ? isCrossChainBuy
        ? "Bridge route unavailable"
        : "Quote unavailable"
      : isCrossChainBuy
        ? "Finding bridge route…"
        : "Fetching v4 quote…";
    disabled = true;
  } else if (walletChainId !== effectiveExecChainId) {
    cta = isCrossChainBuy ? `Switch to ${activePayChain.name} & Bridge & Buy` : `Switch network & ${mode}`;
  }
  if (pending) cta = stepLabel;

  const buyPresets = isCrossChainBuy
    ? activeCrossToken.isNative
      ? activeCrossToken.symbol === "POL"
        ? ["25", "100", "250"]
        : activeCrossToken.symbol === "BNB"
          ? ["0.05", "0.2", "0.5"]
          : activeCrossToken.symbol === "AVAX"
            ? ["1", "5", "10"]
            : CROSS_ETH_PRESETS
      : CROSS_STABLE_PRESETS
    : quoteOpt.presets;

  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between text-xs text-fg-subtle">
        <span className="font-semibold text-fg">
          {isCrossChainBuy ? `Bridge & Buy via LI.FI` : "Direct Uniswap v4 Swap"}
        </span>
        <span className="font-mono">
          {info.symbol} / {isCrossChainBuy ? `${activeCrossToken.symbol} (${activePayChain.shortLabel})` : info.quoteSymbol}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-panel-2 p-1">
        {(["buy", "sell"] as const).map((m) => (
          <button
            type="button"
            key={m}
            onClick={() => switchMode(m)}
            className={`rounded-lg py-2 text-sm font-bold capitalize transition cursor-pointer ${
              mode === m
                ? m === "buy"
                  ? "bg-emerald-500 text-white shadow-sm"
                  : "bg-rose-500 text-white shadow-sm"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            {m}
          </button>
        ))}
      </div>

      {/* PAY WITH chain selector pills on Buy (Ink Mainnet) */}
      {supportsCrossChainBuy && mode === "buy" && (
        <div className="mt-3 space-y-2 rounded-xl border border-line bg-panel-2/50 p-2.5">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-mono font-semibold uppercase tracking-wider text-fg-subtle">
              Pay with
            </span>
            <span className="font-mono text-fg-muted">
              {isCrossChainBuy ? `${activePayChain.name} → Ink` : "Ink Mainnet"}
            </span>
          </div>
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
                    setCrossTokenAddr(null);
                    setAmount("");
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
          {isCrossChainBuy && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              {activePayChain.tokens.map((tok) => {
                const active = activeCrossToken.address.toLowerCase() === tok.address.toLowerCase();
                return (
                  <button
                    key={`${payChainId}-${tok.address}`}
                    type="button"
                    onClick={() => {
                      setCrossTokenAddr(tok.address);
                      setAmount("");
                    }}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition cursor-pointer ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-[#161619]"
                        : "border-line bg-panel text-fg-muted hover:text-fg"
                    }`}
                  >
                    {tok.symbol}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="mt-4">
        <div className="mb-1.5 flex justify-between text-xs sm:text-sm text-fg-muted">
          <span>{mode === "buy" ? (isCrossChainBuy ? `You pay (${activePayChain.shortLabel})` : "You pay") : "You sell"}</span>
          <span>
            Balance:{" "}
            <span className="font-mono font-semibold text-fg">
              {mode === "buy"
                ? `${activeQuoteBalance !== undefined ? formatQuoteUnits(activeQuoteBalance, inputDecimals, 4) : "–"} ${activePaySymbol}`
                : `${tokenBalance !== undefined ? formatTokenAmount(tokenBalance) : "–"} ${info.symbol}`}
            </span>
          </span>
        </div>
        <div className="relative">
          <input
            inputMode="decimal"
            className="input pr-24 font-mono text-lg font-semibold"
            placeholder="0.0"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          />
          <span className="absolute right-3 top-1/2 max-w-20 -translate-y-1/2 truncate text-sm font-bold text-fg-subtle">
            {activePaySymbol}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {mode === "buy" ? (
            <>
              {buyPresets.map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`chip ${amount === p ? "chip-active" : ""}`}
                  onClick={() => setAmount(p)}
                >
                  {p} {activePaySymbol}
                </button>
              ))}
              <button type="button" className="chip" onClick={setMaxBuy} disabled={activeQuoteBalance === undefined}>
                Max
              </button>
            </>
          ) : (
            SELL_PRESETS.map((p) => (
              <button type="button" key={p} className="chip" onClick={() => setSellPct(p)} disabled={!tokenBalance}>
                {p === 100 ? "Max" : `${p}%`}
              </button>
            ))
          )}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between text-xs sm:text-sm">
        <span className="text-fg-muted">Slippage</span>
        <div className="flex gap-1.5">
          {SLIPPAGES.map((s) => (
            <button
              type="button"
              key={s}
              className={`chip px-2.5 py-1 ${slippage === s ? "chip-active" : ""}`}
              onClick={() => setSlippage(s)}
            >
              {s / 100}%
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 space-y-2 rounded-xl border border-line bg-panel-2 p-3.5 text-xs sm:text-sm">
        <QuoteRow
          label="You receive"
          value={
            isCrossChainBuy
              ? crossView
                ? `${formatTokenAmount(crossView.out)} ${info.symbol}`
                : "–"
              : view
                ? mode === "buy"
                  ? `${formatTokenAmount(view.out)} ${info.symbol}`
                  : `${formatQuoteUnits(view.out, quoteOpt.decimals, 6)} ${info.quoteSymbol}`
                : "–"
          }
          strong
          loading={quoteStale || activeQuoteFetching}
        />
        <QuoteRow
          label="Minimum received"
          value={
            isCrossChainBuy
              ? crossView
                ? `${formatTokenAmount(crossView.minOut)} ${info.symbol}`
                : "–"
              : view
                ? mode === "buy"
                  ? `${formatTokenAmount(view.minOut)} ${info.symbol}`
                  : `${formatQuoteUnits(view.minOut, quoteOpt.decimals, 6)} ${info.quoteSymbol}`
                : "–"
          }
        />
        {isCrossChainBuy ? (
          <>
            <QuoteRow
              label="Route"
              value={
                crossView
                  ? `${activePayChain.shortLabel} → Ink · ${crossView.toolName}`
                  : `${activePayChain.shortLabel} → Ink · LI.FI`
              }
            />
            <QuoteRow
              label="Est. time"
              value={crossView?.eta ?? (activeQuoteFetching ? "Estimating…" : "–")}
            />
          </>
        ) : (
          <>
            <QuoteRow
              label={
                info.totalFeeBps === 0
                  ? "Swap fee (0%)"
                  : info.taxBps === 0
                    ? `Protocol fee (${formatTaxBps(info.protocolBaseFeeBps)})`
                    : `Swap fee (${formatTaxBps(info.totalFeeBps)})`
              }
              value={
                info.totalFeeBps === 0
                  ? "Tax-free"
                  : view
                    ? `${formatQuoteUnits(view.taxAmount, quoteOpt.decimals, 6)} ${info.quoteSymbol}`
                    : info.taxBps === 0
                      ? "100% Inktus"
                      : info.protocolBaseFeeBps > 0
                        ? `${formatTaxBps(info.protocolBaseFeeBps)} base + ${formatTaxBps(info.taxBps)} tax`
                        : "80% creator / 20% Inktus"
              }
            />
            <QuoteRow
              label="Price impact"
              value={view ? `${view.impact.toFixed(2)}%` : "–"}
              tone={view && view.impact > 5 ? "warn" : undefined}
            />
          </>
        )}
        {quoteError && !quoteStale && <p className="pt-1 text-xs text-down">{quoteError.shortMessage ?? "Quote failed"}</p>}
      </div>

      <button
        type="button"
        className={`btn mt-4 w-full py-3 text-base text-white ${
          mode === "buy"
            ? "bg-emerald-500 hover:bg-emerald-600 shadow-md shadow-emerald-500/20"
            : "bg-rose-500 hover:bg-rose-600 shadow-md shadow-rose-500/20"
        }`}
        disabled={disabled}
        onClick={submit}
      >
        {cta}
      </button>

      {needsApproval && (
        <p className="mt-2 text-center text-xs text-fg-subtle">
          First transaction approves{" "}
          <b>{mode === "sell" ? `$${info.symbol}` : activePaySymbol}</b> for{" "}
          {isCrossChainBuy ? `LI.FI on ${activePayChain.name}` : "InktusSwapRouter"}, followed by the{" "}
          {isCrossChainBuy ? "bridge & buy" : "v4 swap"}.
        </p>
      )}
    </div>
  );
}

function QuoteRow({
  label,
  value,
  strong,
  loading,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  loading?: boolean;
  tone?: "warn";
}) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-fg-muted">{label}</span>
      <span
        className={`font-mono text-right ${strong ? "font-bold text-fg" : "text-fg-muted"} ${
          tone === "warn" ? "text-amber-600 dark:text-amber-400" : ""
        } ${loading ? "opacity-60" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}
