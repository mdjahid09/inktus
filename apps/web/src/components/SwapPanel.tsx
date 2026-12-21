"use client";

import { useMemo, useState } from "react";
import { useAccount, useBalance, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { formatUnits, parseEther, parseUnits } from "viem";
import { inktusSwapRouterAbi } from "@/contracts/v4/InktusSwapRouterAbi";
import { inktusTokenAbi } from "@/contracts/v4/InktusTokenAbi";
import { mockXStockAbi } from "@/contracts/v4/MockXStockAbi";
import { findQuoteCurrency, type V4ChainConfig } from "@/contracts/v4Config";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { useDebounce } from "@/hooks/useDebounce";
import { useTxToast } from "@/hooks/useTxToast";
import { useV4Quote } from "@/hooks/useV4Quote";
import type { SupportedChainId } from "@/lib/chains";
import { formatQuoteUnits, formatTaxBps, formatTokenAmount } from "@/lib/format";
import { previewHookTax } from "@/lib/v4";

const SLIPPAGES = [50, 100, 300] as const;
const SELL_PRESETS = [25, 50, 75, 100];
const BPS = 10_000n;
const GAS_BUFFER = parseEther("0.0002");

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
  const runTx = useTxToast(chainId);

  const [mode, setMode] = useState<"buy" | "sell">(initialMode);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState<number>(100);
  const [stepLabel, setStepLabel] = useState<string | null>(null);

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
    query: { enabled: !!address && !info.quoteIsNative, refetchInterval: 4_000 },
  });

  const parsed = safeParse(amount, mode === "buy" ? quoteOpt.decimals : 18);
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
    enabled: debounced > 0n,
  });

  const quoteStale = debounced !== (parsed ?? 0n);
  const slip = BigInt(slippage);

  const view = useMemo(() => {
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
  }, [quote.data, debounced, slip, mode, info.taxBps, info.protocolBaseFeeBps, info.totalFeeBps, info.price, quoteOpt.decimals]);

  const activeQuoteBalance = info.quoteIsNative ? ethBalance?.value : quoteErc20Balance;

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
    const v = info.quoteIsNative
      ? activeQuoteBalance > GAS_BUFFER
        ? activeQuoteBalance - GAS_BUFFER
        : 0n
      : activeQuoteBalance;
    setAmount(formatUnits(v, quoteOpt.decimals));
  }

  async function submit() {
    if (!isConnected || !address) return openConnectModal?.();
    if (!parsed || parsed === 0n || !view || quoteStale) return;

    try {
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
  const quoteError = quote.error as { shortMessage?: string } | null;

  let cta =
    mode === "buy"
      ? needsApproval
        ? `Approve ${info.quoteSymbol} & Buy`
        : `Buy $${info.symbol}`
      : needsApproval
        ? `Approve $${info.symbol} & Sell`
        : `Sell $${info.symbol}`;

  let disabled = pending;
  if (!isConnected) {
    cta = "Connect wallet";
    disabled = false;
  } else if (parsed === undefined) {
    cta = "Invalid amount";
    disabled = true;
  } else if (!parsed) {
    cta = "Enter an amount";
    disabled = true;
  } else if (insufficient) {
    cta = `Insufficient ${mode === "buy" ? info.quoteSymbol : info.symbol}`;
    disabled = true;
  } else if (!view || quoteStale) {
    cta = quoteError ? "Quote unavailable" : "Fetching v4 quote…";
    disabled = true;
  } else if (walletChainId !== chainId) {
    cta = `Switch network & ${mode}`;
  }
  if (pending) cta = stepLabel;

  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between text-xs text-fg-subtle">
        <span className="font-semibold text-fg">Direct Uniswap v4 Swap</span>
        <span className="font-mono">
          {info.symbol} / {info.quoteSymbol}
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

      <div className="mt-4">
        <div className="mb-1.5 flex justify-between text-xs sm:text-sm text-fg-muted">
          <span>{mode === "buy" ? "You pay" : "You sell"}</span>
          <span>
            Balance:{" "}
            <span className="font-mono font-semibold text-fg">
              {mode === "buy"
                ? `${activeQuoteBalance !== undefined ? formatQuoteUnits(activeQuoteBalance, quoteOpt.decimals, 4) : "–"} ${info.quoteSymbol}`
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
            {mode === "buy" ? info.quoteSymbol : info.symbol}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {mode === "buy" ? (
            <>
              {quoteOpt.presets.map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`chip ${amount === p ? "chip-active" : ""}`}
                  onClick={() => setAmount(p)}
                >
                  {p} {info.quoteSymbol}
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
            view
              ? mode === "buy"
                ? `${formatTokenAmount(view.out)} ${info.symbol}`
                : `${formatQuoteUnits(view.out, quoteOpt.decimals, 6)} ${info.quoteSymbol}`
              : "–"
          }
          strong
          loading={quoteStale || quote.isFetching}
        />
        <QuoteRow
          label="Minimum received"
          value={
            view
              ? mode === "buy"
                ? `${formatTokenAmount(view.minOut)} ${info.symbol}`
                : `${formatQuoteUnits(view.minOut, quoteOpt.decimals, 6)} ${info.quoteSymbol}`
              : "–"
          }
        />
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
          <b>{mode === "sell" ? `$${info.symbol}` : info.quoteSymbol}</b> for InktusSwapRouter, followed by the v4 swap.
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
