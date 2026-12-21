"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useBalance, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { parseUnits } from "viem";
import { inktusSwapRouterAbi } from "@/contracts/v4/InktusSwapRouterAbi";
import { mockXStockAbi } from "@/contracts/v4/MockXStockAbi";
import { findQuoteCurrency, type V4ChainConfig } from "@/contracts/v4Config";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { useDebounce } from "@/hooks/useDebounce";
import { useTxToast } from "@/hooks/useTxToast";
import { useV4Quote } from "@/hooks/useV4Quote";
import type { SupportedChainId } from "@/lib/chains";
import { decodeMetadata } from "@/lib/metadata";
import { formatPrice, formatQuoteUnits, formatTaxBps, formatTokenAmount } from "@/lib/format";
import { previewHookTax } from "@/lib/v4";
import { TokenAvatar } from "./TokenAvatar";

const SLIPPAGES = [50, 100, 300] as const;
const BPS = 10_000n;

interface Props {
  info: V4TokenInfo;
  v4: V4ChainConfig;
  chainId: SupportedChainId;
  onClose: () => void;
  onSuccess?: () => void;
}

export function QuickBuyModal({ info, v4, chainId, onClose, onSuccess }: Props) {
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const runTx = useTxToast(chainId);

  const quoteOpt = useMemo(() => findQuoteCurrency(v4, info.quoteCurrency), [v4, info.quoteCurrency]);
  const [amount, setAmount] = useState(quoteOpt.presets[1] ?? quoteOpt.presets[0] ?? "0.01");
  const [slippage, setSlippage] = useState<number>(100);
  const [stepLabel, setStepLabel] = useState<string | null>(null);

  const meta = useMemo(() => decodeMetadata(info.metadataURI) ?? {}, [info.metadataURI]);

  const { data: ethBalance } = useBalance({
    address,
    chainId,
    query: { enabled: !!address && info.quoteIsNative, refetchInterval: 4_000 },
  });

  const { data: erc20Balance } = useReadContract({
    address: !info.quoteIsNative ? info.quoteCurrency : undefined,
    abi: mockXStockAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId,
    query: { enabled: !!address && !info.quoteIsNative, refetchInterval: 4_000 },
  });

  const { data: erc20Allowance, refetch: refetchAllowance } = useReadContract({
    address: !info.quoteIsNative ? info.quoteCurrency : undefined,
    abi: mockXStockAbi,
    functionName: "allowance",
    args: address ? [address, v4.swapRouter] : undefined,
    chainId,
    query: { enabled: !!address && !info.quoteIsNative, refetchInterval: 4_000 },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const parsed = useMemo(() => {
    if (!amount) return 0n;
    try {
      return parseUnits(amount, quoteOpt.decimals);
    } catch {
      return undefined;
    }
  }, [amount, quoteOpt.decimals]);

  const debounced = useDebounce(parsed ?? 0n, 220);

  // Buy (quote -> token): zeroForOne = !tokenIsCurrency0
  const zeroForOne = !info.tokenIsCurrency0;

  const quote = useV4Quote({
    chainId,
    quoter: v4.quoter,
    poolKey: info.poolKey,
    zeroForOne,
    amountIn: debounced,
    enabled: debounced > 0n,
  });

  const quoteStale = debounced !== (parsed ?? 0n);
  const tokensOut = quote.data?.amountOut;
  const minOut = tokensOut !== undefined ? (tokensOut * (BPS - BigInt(slippage))) / BPS : 0n;
  const taxPreview = useMemo(
    () => previewHookTax(debounced, info.taxBps, info.protocolBaseFeeBps),
    [debounced, info.taxBps, info.protocolBaseFeeBps],
  );

  const quoteBalance = info.quoteIsNative ? ethBalance?.value : erc20Balance;
  const insufficient = parsed !== undefined && quoteBalance !== undefined ? parsed > quoteBalance : false;
  const needsApproval = !info.quoteIsNative && parsed !== undefined && parsed > 0n && (erc20Allowance ?? 0n) < parsed;

  async function executeBuy() {
    if (!isConnected || !address) return openConnectModal?.();
    if (!parsed || parsed === 0n || tokensOut === undefined || quoteStale) return;
    try {
      if (walletChainId !== chainId) {
        setStepLabel("Switching network…");
        await switchChainAsync({ chainId });
      }

      if (!info.quoteIsNative && (erc20Allowance ?? 0n) < parsed) {
        setStepLabel(`Approving ${info.quoteSymbol}…`);
        const appReceipt = await runTx(`Approve ${info.quoteSymbol}`, () =>
          writeContractAsync({
            address: info.quoteCurrency,
            abi: mockXStockAbi,
            functionName: "approve",
            args: [v4.swapRouter, parsed],
            chainId,
          }),
        );
        if (appReceipt?.status !== "success") return;
        await refetchAllowance();
      }

      setStepLabel("Swapping on v4…");
      const receipt = await runTx(`Buy $${info.symbol}`, () =>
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
            minOut,
            address,
          ],
          value: info.quoteIsNative ? parsed : 0n,
          chainId,
        }),
      );

      if (receipt?.status === "success") {
        onSuccess?.();
        onClose();
      }
    } catch {
      /* handled by toast or wallet cancel */
    } finally {
      setStepLabel(null);
    }
  }

  const pending = stepLabel !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Quick buy ${info.symbol}`}
    >
      <div className="ink-fluid-shell w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="rounded-[22px] bg-panel p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <TokenAvatar image={meta.image} symbol={info.symbol} size={44} />
              <div>
                <h3 className="text-base sm:text-lg font-bold text-fg">
                  Quick Buy <span className="text-ink-600 dark:text-ink-300">${info.symbol}</span>
                </h3>
                <p className="font-mono text-xs sm:text-sm text-fg-muted">
                  {formatPrice(info.price)} {info.quoteSymbol} / token
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel-2 text-fg-muted hover:text-fg cursor-pointer"
            >
              ✕
            </button>
          </div>

          <div className="mt-4">
            <div className="mb-1.5 flex justify-between text-xs sm:text-sm text-fg-muted">
              <span>Amount ({info.quoteSymbol})</span>
              <span>
                Balance:{" "}
                {quoteBalance !== undefined ? `${formatQuoteUnits(quoteBalance, quoteOpt.decimals, 4)} ${info.quoteSymbol}` : "–"}
              </span>
            </div>
            <div className="relative">
              <input
                inputMode="decimal"
                className="input pr-20 font-mono text-base sm:text-lg font-semibold"
                placeholder={quoteOpt.presets[0] ?? "0.01"}
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs sm:text-sm font-bold text-fg-subtle">
                {info.quoteSymbol}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {quoteOpt.presets.map((p) => (
                <button
                  type="button"
                  key={p}
                  onClick={() => setAmount(p)}
                  className={`chip ${amount === p ? "chip-active" : ""}`}
                >
                  {p} {info.quoteSymbol}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between text-xs sm:text-sm">
            <span className="text-fg-muted">Slippage tolerance</span>
            <div className="flex gap-1.5">
              {SLIPPAGES.map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => setSlippage(s)}
                  className={`chip px-2.5 py-1 ${slippage === s ? "chip-active" : ""}`}
                >
                  {s / 100}%
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 space-y-2 rounded-xl border border-line bg-panel-2 p-3.5 text-xs sm:text-sm">
            <div className="flex justify-between">
              <span className="text-fg-muted">Estimated receive</span>
              <span className="font-mono font-semibold text-fg">
                {tokensOut !== undefined && !quoteStale
                  ? `${formatTokenAmount(tokensOut)} $${info.symbol}`
                  : quote.isFetching
                    ? "Quoting…"
                    : "–"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-fg-muted">
                {info.totalFeeBps === 0
                  ? "Swap fee (0%)"
                  : info.taxBps === 0
                    ? `Protocol fee (${formatTaxBps(info.protocolBaseFeeBps)})`
                    : `Swap fee (${formatTaxBps(info.totalFeeBps)})`}
              </span>
              <span className="font-mono text-fg-muted">
                {info.totalFeeBps > 0
                  ? `${formatQuoteUnits(taxPreview.totalTax, quoteOpt.decimals, 5)} ${info.quoteSymbol}${
                      info.taxBps === 0
                        ? " (Inktus)"
                        : info.protocolBaseFeeBps > 0
                          ? ` (${formatTaxBps(info.protocolBaseFeeBps)} + ${formatTaxBps(info.taxBps)})`
                          : " (80/20)"
                    }`
                  : "Tax-free"}
              </span>
            </div>
            {quote.error && !quoteStale && (
              <p className="pt-1 text-xs text-down">Quote unavailable for this size.</p>
            )}
          </div>

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={executeBuy}
              disabled={
                pending ||
                (isConnected && (!parsed || parsed === 0n || insufficient || tokensOut === undefined || quoteStale))
              }
              className="btn-primary flex-1 py-2.5"
            >
              {!isConnected
                ? "Connect Wallet"
                : insufficient
                  ? `Insufficient ${info.quoteSymbol}`
                  : pending
                    ? stepLabel
                    : needsApproval
                      ? `Approve ${info.quoteSymbol} & Buy`
                      : `Buy $${info.symbol}`}
            </button>
            <Link href={`/token/${info.token}`} onClick={onClose} className="btn-ghost px-3.5">
              Chart →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
