/* eslint-disable @next/next/no-img-element */
"use client";

import { useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAccount, useBalance, useReadContract, useReadContracts, useSwitchChain, useWriteContract } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { formatEther, isAddress, parseEventLogs, parseUnits, zeroAddress, type Address } from "viem";
import { BRAND } from "@/config/brand";
import { inktusFactoryAbi } from "@/contracts/v4/InktusFactoryAbi";
import { inktusTaxHookAbi } from "@/contracts/v4/InktusTaxHookAbi";
import { mockXStockAbi } from "@/contracts/v4/MockXStockAbi";
import type { LaunchPairCatalogItem } from "@/contracts/v4Config";
import { useActiveChain } from "@/hooks/useActiveChain";
import { useLiveEthPrice } from "@/hooks/useEthPrice";
import { useTxToast } from "@/hooks/useTxToast";
import { InktusLogo } from "@/components/InktusLogo";
import { PairLogo } from "@/components/PairLogo";
import { TokenAvatar } from "@/components/TokenAvatar";
import { MAX_METADATA_BYTES, byteLength, encodeMetadata, imageFileToDataUrl } from "@/lib/metadata";
import { getChain } from "@/lib/chains";
import { compact, formatEthAmount, formatQuoteUnits, formatTaxBps, shortAddress } from "@/lib/format";
import {
  estimateInitialDevBuy,
  MAX_TAX_BPS,
  QUOTE_FDV_PRESETS,
  quoteFdvToInitialTick,
  USD_FDV_PRESETS,
  usdFdvToInitialTick,
} from "@/lib/v4";

const NAME_MAX = 32;
const SYMBOL_MAX = 12;
const DESC_MAX = 1000;

const TAX_PRESETS: { label: string; bps: number }[] = [
  { label: "No tax", bps: 0 },
  { label: "1%", bps: 100 },
  { label: "2%", bps: 200 },
  { label: "3%", bps: 300 },
  { label: "5%", bps: 500 },
];

export default function LaunchPage() {
  const router = useRouter();
  const { address, chainId: walletChainId, isConnected } = useAccount();
  const { chainId, v4 } = useActiveChain();
  const liveEthUsd = useLiveEthPrice();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const runTx = useTxToast(chainId);

  const launchPairs = useMemo(() => v4?.launchPairs ?? [], [v4]);
  const corePairs = useMemo(() => launchPairs.filter((p) => p.category === "core"), [launchPairs]);
  const xstockPairs = useMemo(() => launchPairs.filter((p) => p.category === "xstock"), [launchPairs]);

  // Dynamically check InktusFactory.allowedQuoteCurrencies(address) for every pair with a deployed address
  const pairsWithAddress = useMemo(
    () => launchPairs.filter((p): p is LaunchPairCatalogItem & { address: Address } => !!p.address),
    [launchPairs],
  );

  const { data: allowlistResults } = useReadContracts({
    contracts: v4
      ? pairsWithAddress.map((p) => ({
          address: v4.factory,
          abi: inktusFactoryAbi,
          functionName: "allowedQuoteCurrencies" as const,
          args: [p.address] as const,
          chainId,
        }))
      : [],
    query: { enabled: !!v4 && pairsWithAddress.length > 0, staleTime: 30_000 },
  });

  const allowedById = useMemo(() => {
    const map = new Map<string, boolean>();
    pairsWithAddress.forEach((p, idx) => {
      const res = allowlistResults?.[idx];
      if (res?.status === "success" && typeof res.result === "boolean") {
        map.set(p.id, res.result);
      } else {
        // Optimistically allow configured chain pairs while initial read resolves
        map.set(p.id, true);
      }
    });
    return map;
  }, [pairsWithAddress, allowlistResults]);

  // Accordion open states (01–04 expanded by default; 05 collapsed by default)
  const [openBasic, setOpenBasic] = useState(true);
  const [openTax, setOpenTax] = useState(true);
  const [openPair, setOpenPair] = useState(true);
  const [openBuy, setOpenBuy] = useState(true);
  const [openLinks, setOpenLinks] = useState(false);

  // 01. Basic Information
  const [imageMode, setImageMode] = useState<"upload" | "url">("upload");
  const [image, setImage] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");

  // 02. Creator Tax (0–500 bps unified swap tax)
  const [taxBps, setTaxBps] = useState<number>(0);
  const [taxInputText, setTaxInputText] = useState<string>("0");
  const [showCustomRecipient, setShowCustomRecipient] = useState(false);
  const [taxRecipientInput, setTaxRecipientInput] = useState("");

  // 04. Pair + Starting FDV (USD presets for priced pairs, quote-denominated fallback for mocks)
  const [selectedPairId, setSelectedPairId] = useState<string>("ETH");
  const [selectedFdvUsd, setSelectedFdvUsd] = useState<number>(3_000);
  const [selectedFdvQuote, setSelectedFdvQuote] = useState<number>(10);

  // 04. Creator Token Purchase (Optional)
  const [initialBuy, setInitialBuy] = useState("");

  // 05. Links (Optional)
  const [website, setWebsite] = useState("");
  const [twitter, setTwitter] = useState("");
  const [telegram, setTelegram] = useState("");

  const [stepLabel, setStepLabel] = useState<string | null>(null);

  const selectedPair = useMemo(
    () => launchPairs.find((p) => p.id === selectedPairId) ?? launchPairs[0],
    [launchPairs, selectedPairId],
  );
  const isSelectedPairLive = !!selectedPair?.address && allowedById.get(selectedPair.id) === true;

  // Balances, Allowance & Launch Fee
  const { data: ethBalance } = useBalance({
    address,
    chainId,
    query: { enabled: !!address, refetchInterval: 6_000 },
  });

  const { data: erc20QuoteBalance, refetch: refetchQuoteBal } = useReadContract({
    address: selectedPair && !selectedPair.isNative ? selectedPair.address : undefined,
    abi: mockXStockAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId,
    query: { enabled: !!address && !!selectedPair?.address && !selectedPair.isNative, refetchInterval: 6_000 },
  });

  const { data: erc20Allowance, refetch: refetchAllowance } = useReadContract({
    address: selectedPair && !selectedPair.isNative ? selectedPair.address : undefined,
    abi: mockXStockAbi,
    functionName: "allowance",
    args: address && v4 ? [address, v4.factory] : undefined,
    chainId,
    query: { enabled: !!address && !!v4 && !!selectedPair?.address && !selectedPair.isNative, refetchInterval: 6_000 },
  });

  const { data: launchFee } = useReadContract({
    address: v4?.factory,
    abi: inktusFactoryAbi,
    functionName: "launchFee",
    chainId,
    query: { enabled: !!v4 },
  });

  const { data: protocolBaseFeeRaw } = useReadContract({
    address: v4?.taxHook,
    abi: inktusTaxHookAbi,
    functionName: "protocolBaseFeeBps",
    chainId,
    query: { enabled: !!v4, retry: 0 },
  });
  const protocolBaseFeeBps =
    typeof protocolBaseFeeRaw === "number" || typeof protocolBaseFeeRaw === "bigint"
      ? Number(protocolBaseFeeRaw)
      : 0;

  // Tax input sync helpers
  function applyTaxBps(nextBps: number) {
    const clamped = Math.max(0, Math.min(MAX_TAX_BPS, Math.round(nextBps)));
    setTaxBps(clamped);
    const pct = clamped / 100;
    setTaxInputText(Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0+$/, "").replace(/\.$/, ""));
  }

  function onTaxNumberChange(raw: string) {
    const clean = raw.replace(/[^0-9.]/g, "");
    setTaxInputText(clean);
    if (!clean) {
      setTaxBps(0);
      return;
    }
    const parsedPct = Number(clean);
    if (!Number.isFinite(parsedPct)) return;
    const clampedPct = Math.min(5, Math.max(0, parsedPct));
    setTaxBps(Math.round(clampedPct * 100));
  }

  function onTaxNumberBlur() {
    applyTaxBps(taxBps);
  }

  const creatorSharePct = (taxBps * 0.8) / 100;
  const platformSharePct = (taxBps * 0.2) / 100;

  const trimmedTaxRecipient = taxRecipientInput.trim();
  const resolvedTaxRecipient: Address | undefined = useMemo(() => {
    if (!showCustomRecipient || !trimmedTaxRecipient) return zeroAddress;
    return isAddress(trimmedTaxRecipient) ? (trimmedTaxRecipient as Address) : undefined;
  }, [showCustomRecipient, trimmedTaxRecipient]);

  // Metadata URI
  const metadataURI = useMemo(
    () => encodeMetadata({ description, image, website, twitter, telegram }),
    [description, image, website, twitter, telegram],
  );
  const metaBytes = byteLength(metadataURI);

  // Dev Buy parsing & exact single-sided v4 estimate
  const buyUnits = useMemo(() => {
    if (!initialBuy.trim()) return 0n;
    try {
      return parseUnits(initialBuy.trim(), selectedPair?.decimals ?? 18);
    } catch {
      return undefined;
    }
  }, [initialBuy, selectedPair?.decimals]);

  // Resolve live quote USD price & compute exact Uniswap v4 initialTick (multiple of tickSpacing = 60)
  const startingFdv = useMemo(() => {
    const decimals = selectedPair?.decimals ?? 18;
    const quoteSymbol = selectedPair?.symbol ?? "ETH";
    const isStable = selectedPair?.id === "USDC" || selectedPair?.id === "USDT0" || selectedPair?.id === "USDG";
    const isEth = !!selectedPair?.isNative;

    if (isEth || isStable) {
      const quoteUsd = isStable ? 1 : (liveEthUsd ?? BRAND.fallbackEthUsd);
      const isEstimated = isEth && liveEthUsd === null;
      const preset = USD_FDV_PRESETS.find((p) => p.fdvUsd === selectedFdvUsd) ?? USD_FDV_PRESETS[1];
      const { initialTick, exactFdvQuote } = usdFdvToInitialTick(preset.fdvUsd, quoteUsd, decimals);
      const quoteFormatted =
        exactFdvQuote >= 100
          ? exactFdvQuote.toLocaleString("en-US", { maximumFractionDigits: 0 })
          : exactFdvQuote >= 1
            ? exactFdvQuote.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            : exactFdvQuote.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

      const estSuffix = isEstimated ? " est." : "";
      return {
        mode: "usd" as const,
        initialTick,
        fdvLabel: preset.label,
        quoteFormatted: `${quoteFormatted} ${quoteSymbol}`,
        isEstimated,
        subtitleLine: `~${preset.label} FDV (≈ ${quoteFormatted} ${quoteSymbol}${estSuffix}) · tick ${initialTick}`,
        summaryValue: `~${preset.label} (≈ ${quoteFormatted} ${quoteSymbol}${estSuffix})`,
        previewLine: `~${preset.label} FDV (≈ ${quoteFormatted} ${quoteSymbol}) · LP Locked`,
      };
    }

    // Quote-denominated fallback when no live USD price feed is available (e.g. testnet mock wNVDAx)
    const initialTick = quoteFdvToInitialTick(selectedFdvQuote, decimals);
    return {
      mode: "quote" as const,
      initialTick,
      fdvLabel: `${selectedFdvQuote} ${quoteSymbol}`,
      quoteFormatted: `${selectedFdvQuote} ${quoteSymbol}`,
      isEstimated: false,
      subtitleLine: `~${selectedFdvQuote} ${quoteSymbol} FDV (quote-denominated) · tick ${initialTick}`,
      summaryValue: `~${selectedFdvQuote} ${quoteSymbol} FDV`,
      previewLine: `~${selectedFdvQuote} ${quoteSymbol} FDV · LP Locked`,
    };
  }, [selectedPair, liveEthUsd, selectedFdvUsd, selectedFdvQuote]);

  const initialTick = startingFdv.initialTick;

  const devBuyEstimate = useMemo(
    () =>
      estimateInitialDevBuy({
        quoteAmountWei: buyUnits ?? 0n,
        quoteDecimals: selectedPair?.decimals ?? 18,
        initialTick,
        taxBps,
        protocolBaseFeeBps,
      }),
    [buyUnits, selectedPair?.decimals, initialTick, taxBps, protocolBaseFeeBps],
  );

  const activeQuoteBalance = selectedPair?.isNative ? ethBalance?.value : erc20QuoteBalance;
  const feeWei = launchFee ?? 0n;
  const requiredEthValue = feeWei + (selectedPair?.isNative ? (buyUnits ?? 0n) : 0n);

  const needsErc20Approval =
    !!selectedPair &&
    !selectedPair.isNative &&
    buyUnits !== undefined &&
    buyUnits > 0n &&
    (erc20Allowance ?? 0n) < buyUnits;

  const insufficientEth = ethBalance !== undefined && requiredEthValue > ethBalance.value;
  const insufficientErc20 =
    !!selectedPair &&
    !selectedPair.isNative &&
    buyUnits !== undefined &&
    buyUnits > 0n &&
    erc20QuoteBalance !== undefined &&
    buyUnits > erc20QuoteBalance;

  const addedLinksCount = [website, twitter, telegram].filter((x) => x.trim().length > 0).length;

  const errors = useMemo(() => {
    const e: string[] = [];
    if (!name.trim()) e.push("Token name is required");
    if (name.length > NAME_MAX || byteLength(name) > 64) e.push(`Token name must be ≤ ${NAME_MAX} characters`);
    if (!symbol.trim()) e.push("Token symbol is required");
    if (symbol.length > SYMBOL_MAX || byteLength(symbol) > 16) e.push(`Token symbol must be ≤ ${SYMBOL_MAX} characters`);
    if (description.length > DESC_MAX) e.push(`Description must be ≤ ${DESC_MAX} characters`);
    if (metaBytes > MAX_METADATA_BYTES) {
      e.push(`Metadata too large (${metaBytes} / ${MAX_METADATA_BYTES} bytes) — use a smaller image or URL`);
    }
    if (!selectedPair || !isSelectedPairLive) e.push("Selected quote pair is not live on this network yet");
    if (taxBps > MAX_TAX_BPS) e.push("Creator tax cannot exceed 5%");
    if (showCustomRecipient && trimmedTaxRecipient && !resolvedTaxRecipient) {
      e.push("Invalid custom tax recipient address");
    }
    if (buyUnits === undefined) e.push("Invalid creator purchase amount");
    if (insufficientEth) e.push("Insufficient ETH balance");
    if (insufficientErc20 && selectedPair) e.push(`Insufficient ${selectedPair.symbol} balance`);
    return e;
  }, [
    name,
    symbol,
    description,
    metaBytes,
    selectedPair,
    isSelectedPairLive,
    taxBps,
    showCustomRecipient,
    trimmedTaxRecipient,
    resolvedTaxRecipient,
    buyUnits,
    insufficientEth,
    insufficientErc20,
  ]);

  // Image upload & drag-drop handlers
  async function processImageFile(file?: File) {
    setUploadError("");
    if (!file) return;
    if (!file.type.startsWith("image/")) return setUploadError("Please choose a PNG, JPG, GIF, or WebP image.");
    try {
      setImage(await imageFileToDataUrl(file, 128, 0.8));
    } catch {
      setUploadError("Could not process image file.");
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    void processImageFile(file);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isConnected) return openConnectModal?.();
    if (!v4 || !selectedPair?.address || !isSelectedPairLive || errors.length || buyUnits === undefined || !resolvedTaxRecipient) {
      return;
    }
    const quoteAddress = selectedPair.address;

    try {
      if (walletChainId !== chainId) {
        setStepLabel("Switching network…");
        await switchChainAsync({ chainId });
      }

      if (!selectedPair.isNative && buyUnits > 0n && (erc20Allowance ?? 0n) < buyUnits) {
        setStepLabel(`Approving ${selectedPair.symbol}…`);
        const approveReceipt = await runTx(`Approve ${selectedPair.symbol}`, () =>
          writeContractAsync({
            address: quoteAddress,
            abi: mockXStockAbi,
            functionName: "approve",
            args: [v4.factory, buyUnits],
            chainId,
          }),
        );
        if (approveReceipt?.status !== "success") return;
        await refetchAllowance();
      }

      setStepLabel("Launching on Inktus…");
      const receipt = await runTx(`Launch $${symbol.trim().toUpperCase()}`, () =>
        writeContractAsync({
          address: v4.factory,
          abi: inktusFactoryAbi,
          functionName: "launchToken",
          args: [
            {
              name: name.trim(),
              symbol: symbol.trim().toUpperCase(),
              metadataURI,
              quoteCurrency: quoteAddress,
              initialTick,
              taxBps,
              taxRecipient: resolvedTaxRecipient,
              initialDevBuyAmount: buyUnits,
              minDevBuyTokensOut: 0n,
              devBuyRecipient: zeroAddress,
            },
          ],
          value: requiredEthValue,
          chainId,
        }),
      );

      if (receipt?.status === "success") {
        void refetchQuoteBal();
        const [launched] = parseEventLogs({
          abi: inktusFactoryAbi,
          eventName: "TokenLaunched",
          logs: receipt.logs,
        });
        if (launched?.args.token) {
          router.push(`/token/${launched.args.token}`);
        } else {
          router.push("/");
        }
      }
    } catch {
      // handled by tx toast / user wallet cancellation
    } finally {
      setStepLabel(null);
    }
  }

  const submitting = stepLabel !== null;
  const formattedQuoteBal =
    activeQuoteBalance !== undefined && selectedPair
      ? formatQuoteUnits(activeQuoteBalance, selectedPair.decimals, 4)
      : undefined;

  const formattedBuyAmount =
    buyUnits !== undefined && buyUnits > 0n && selectedPair
      ? formatQuoteUnits(buyUnits, selectedPair.decimals, selectedPair.decimals === 18 ? 6 : 4)
      : null;

  const taxSliderPercent = (taxBps / MAX_TAX_BPS) * 100;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Page Title */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-fg">
            <InktusLogo size={32} />
            <span>Launch a token on {BRAND.name}</span>
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            1B fixed supply · Direct Uniswap v4 pool · Permanently locked single-sided liquidity in one transaction.
          </p>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        {/* Left: 5 Collapsible Accordion Sections + Summary + CTA */}
        <form onSubmit={onSubmit} className="space-y-4">
          {/* 01. BASIC INFORMATION */}
          <AccordionSection
            number="01"
            title="BASIC INFORMATION"
            open={openBasic}
            onToggle={() => setOpenBasic((v) => !v)}
            badge={name.trim() && symbol.trim() ? `$${symbol.trim().toUpperCase()}` : "Required"}
            badgeTone={name.trim() && symbol.trim() ? "accent" : "neutral"}
          >
            <div className="space-y-5">
              {/* Cover Image + Name/Symbol Row */}
              <div className="grid gap-5 sm:grid-cols-[156px_1fr]">
                {/* Square Cover Image Zone */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Cover Image</span>
                  </div>

                  {/* Mode toggle: On-chain upload | URL */}
                  <div className="grid grid-cols-2 rounded-lg border border-line bg-panel-2 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setImageMode("upload");
                        setUploadError("");
                      }}
                      className={`rounded-md py-1 transition cursor-pointer ${
                        imageMode === "upload"
                          ? "bg-ink-500 text-white shadow-xs dark:bg-ink-400"
                          : "text-fg-muted hover:text-fg"
                      }`}
                    >
                      On-chain
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImageMode("url");
                        setUploadError("");
                      }}
                      className={`rounded-md py-1 transition cursor-pointer ${
                        imageMode === "url"
                          ? "bg-ink-500 text-white shadow-xs dark:bg-ink-400"
                          : "text-fg-muted hover:text-fg"
                      }`}
                    >
                      URL
                    </button>
                  </div>

                  {imageMode === "upload" ? (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragActive(true);
                      }}
                      onDragLeave={() => setDragActive(false)}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      className={`group relative flex aspect-square w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed text-center transition ${
                        dragActive
                          ? "border-ink-500 bg-ink-500/12 dark:border-ink-400 dark:bg-ink-400/18"
                          : "border-line bg-panel-2/70 hover:border-ink-500/70 hover:bg-panel-2"
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void processImageFile(e.target.files?.[0])}
                      />
                      {image ? (
                        <>
                          <img src={image} alt="Cover preview" className="h-full w-full object-cover" />
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/55 opacity-0 transition group-hover:opacity-100">
                            <span className="rounded-lg bg-white/90 px-2.5 py-1 text-xs font-bold text-[#0F0F17]">
                              Replace
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setImage("");
                              }}
                              className="rounded-lg bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-black cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-col items-center gap-1.5 px-3">
                          <div className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-panel text-ink-500 dark:text-ink-400">
                            <UploadIcon />
                          </div>
                          <span className="text-xs font-semibold text-fg">Drop image</span>
                          <span className="text-[11px] leading-tight text-fg-subtle">or click · WebP 128px</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border border-line bg-panel-2/70">
                        {image ? (
                          <img src={image} alt="Cover preview" className="h-full w-full object-cover" />
                        ) : (
                          <TokenAvatar symbol={symbol || "?"} size={72} />
                        )}
                      </div>
                      <input
                        className="input h-9 px-2.5 text-xs"
                        placeholder="https://… or ipfs://…"
                        value={image}
                        onChange={(e) => setImage(e.target.value)}
                      />
                    </div>
                  )}
                  {uploadError && <p className="text-[11px] font-medium text-down">{uploadError}</p>}
                </div>

                {/* Token Name, Symbol & Description */}
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label className="text-xs font-semibold uppercase tracking-wide text-fg-muted" htmlFor="token-name">
                          Token Name
                        </label>
                        <span className="font-mono text-[11px] text-fg-subtle">
                          {name.length}/{NAME_MAX}
                        </span>
                      </div>
                      <input
                        id="token-name"
                        className="input"
                        maxLength={NAME_MAX}
                        placeholder="Ink Cat"
                        value={name}
                        onChange={(e) => setName(e.target.value.slice(0, NAME_MAX))}
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label className="text-xs font-semibold uppercase tracking-wide text-fg-muted" htmlFor="token-symbol">
                          Token Symbol
                        </label>
                        <span className="font-mono text-[11px] text-fg-subtle">
                          {symbol.length}/{SYMBOL_MAX}
                        </span>
                      </div>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-ink-600 dark:text-ink-300">
                          $
                        </span>
                        <input
                          id="token-symbol"
                          className="input pl-8 uppercase font-mono font-semibold"
                          maxLength={SYMBOL_MAX}
                          placeholder="ICAT"
                          value={symbol}
                          onChange={(e) => setSymbol(e.target.value.replace(/\s/g, "").slice(0, SYMBOL_MAX))}
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-xs font-semibold uppercase tracking-wide text-fg-muted" htmlFor="token-desc">
                        Token Description
                      </label>
                      <span className="font-mono text-[11px] text-fg-subtle">
                        {description.length}/{DESC_MAX}
                      </span>
                    </div>
                    <textarea
                      id="token-desc"
                      rows={4}
                      maxLength={DESC_MAX}
                      className="input resize-none"
                      placeholder="Describe your token, thesis, or community…"
                      value={description}
                      onChange={(e) => setDescription(e.target.value.slice(0, DESC_MAX))}
                    />
                  </div>
                </div>
              </div>
            </div>
          </AccordionSection>

          {/* 02. LINKS (OPTIONAL) — Collapsed by default */}
          <AccordionSection
            number="02"
            title="LINKS (OPTIONAL)"
            open={openLinks}
            onToggle={() => setOpenLinks((v) => !v)}
            badge={addedLinksCount > 0 ? `${addedLinksCount} added` : "Optional"}
            badgeTone={addedLinksCount > 0 ? "accent" : "neutral"}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="label text-xs" htmlFor="link-web">
                  Website
                </label>
                <input
                  id="link-web"
                  className="input text-sm"
                  placeholder="https://"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              <div>
                <label className="label text-xs" htmlFor="link-x">
                  X / Twitter
                </label>
                <input
                  id="link-x"
                  className="input text-sm"
                  placeholder="https://x.com/…"
                  value={twitter}
                  onChange={(e) => setTwitter(e.target.value)}
                />
              </div>
              <div>
                <label className="label text-xs" htmlFor="link-tg">
                  Telegram
                </label>
                <input
                  id="link-tg"
                  className="input text-sm"
                  placeholder="https://t.me/…"
                  value={telegram}
                  onChange={(e) => setTelegram(e.target.value)}
                />
              </div>
            </div>
          </AccordionSection>

          {/* 03. CREATOR TAX */}
          <AccordionSection
            number="03"
            title="CREATOR TAX"
            open={openTax}
            onToggle={() => setOpenTax((v) => !v)}
            badge={taxBps === 0 ? "No tax" : formatTaxBps(taxBps)}
            badgeTone={taxBps > 0 ? "accent" : "neutral"}
          >
            <div className="space-y-4">
              {/* Preset Pills */}
              <div className="flex flex-wrap items-center gap-2">
                {TAX_PRESETS.map((preset) => {
                  const active = taxBps === preset.bps;
                  return (
                    <button
                      key={preset.bps}
                      type="button"
                      onClick={() => applyTaxBps(preset.bps)}
                      className={`rounded-full border px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                        active
                          ? "border-ink-500 bg-ink-500 text-white shadow-xs dark:border-ink-400 dark:bg-ink-400"
                          : "border-line bg-panel-2 text-fg-muted hover:border-ink-500/60 hover:text-fg"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Smooth Slider + Synced Numeric Input */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex-1 space-y-1.5">
                  <input
                    type="range"
                    aria-label="Creator swap tax percentage"
                    min={0}
                    max={MAX_TAX_BPS}
                    step={10}
                    value={taxBps}
                    onChange={(e) => applyTaxBps(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${taxSliderPercent}%, var(--border-line) ${taxSliderPercent}%, var(--border-line) 100%)`,
                    }}
                    className="ink-slider w-full cursor-pointer"
                  />
                  <div className="flex justify-between font-mono text-[11px] text-fg-subtle">
                    <span>0%</span>
                    <span>1%</span>
                    <span>2%</span>
                    <span>3%</span>
                    <span>4%</span>
                    <span>5% max</span>
                  </div>
                </div>

                <div className="relative w-full sm:w-28 shrink-0">
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Custom tax percent"
                    value={taxInputText}
                    onChange={(e) => onTaxNumberChange(e.target.value)}
                    onBlur={onTaxNumberBlur}
                    className="input h-10 pr-8 text-right font-mono font-bold"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-fg-subtle">
                    %
                  </span>
                </div>
              </div>

              {/* Split Note */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/75 px-3.5 py-2.5 text-xs">
                <span className="text-fg-muted">
                  <strong className="font-semibold text-fg">80% creator / 20% Inktus</strong> on creator tax
                  {protocolBaseFeeBps > 0 ? (
                    <>
                      {" "}
                      (plus <strong className="font-semibold text-fg">{formatTaxBps(protocolBaseFeeBps)}</strong> base
                      protocol fee to Inktus)
                    </>
                  ) : null}
                  . Paid in the quote currency. Can only be decreased later.
                </span>
                {taxBps > 0 && (
                  <span className="font-mono font-semibold text-ink-600 dark:text-ink-300">
                    {creatorSharePct.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}% you ·{" "}
                    {(platformSharePct + protocolBaseFeeBps / 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%
                    Inktus
                  </span>
                )}
              </div>

              {/* Expandable Custom Tax Recipient */}
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowCustomRecipient((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-600 transition hover:underline dark:text-ink-300 cursor-pointer"
                >
                  <ChevronIcon open={showCustomRecipient} size={13} />
                  <span>Custom tax recipient</span>
                  <span className="font-normal text-fg-subtle">
                    ({showCustomRecipient && trimmedTaxRecipient ? shortAddress(trimmedTaxRecipient, 4) : "defaults to your wallet"})
                  </span>
                </button>

                {showCustomRecipient && (
                  <div className="mt-2.5">
                    <input
                      id="tax-recipient"
                      className="input font-mono text-xs sm:text-sm"
                      placeholder={address ? `${address} (connected wallet)` : "0x…"}
                      value={taxRecipientInput}
                      onChange={(e) => setTaxRecipientInput(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </div>
          </AccordionSection>

          {/* 04. PAIR */}
          <AccordionSection
            number="04"
            title="PAIR"
            open={openPair}
            onToggle={() => setOpenPair((v) => !v)}
            badge={selectedPair?.symbol ?? "ETH"}
            badgeTone="accent"
          >
            <div className="space-y-5">
              {/* Group 1: ETH and stablecoins */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                  ETH and stablecoins
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {corePairs.map((pair) => (
                    <PairCard
                      key={pair.id}
                      pair={pair}
                      selected={selectedPair?.id === pair.id}
                      live={!!pair.address && allowedById.get(pair.id) === true}
                      onSelect={() => {
                        setSelectedPairId(pair.id);
                        setInitialBuy("");
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Group 2: Tokenized stocks (xStocks) */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                  Tokenized stocks (xStocks)
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                  {xstockPairs.map((pair) => (
                    <PairCard
                      key={pair.id}
                      pair={pair}
                      selected={selectedPair?.id === pair.id}
                      live={!!pair.address && allowedById.get(pair.id) === true}
                      onSelect={() => {
                        setSelectedPairId(pair.id);
                        setInitialBuy("");
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Selected Pair Info Card + Compact Starting FDV Pills */}
              {selectedPair && (
                <div className="rounded-2xl border border-ink-500/25 bg-ink-500/[0.05] p-4 dark:border-ink-400/25 dark:bg-ink-400/[0.07] space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <PairLogo
                        logo={selectedPair.logo}
                        symbol={selectedPair.symbol}
                        padded={selectedPair.logoPadded}
                        size={42}
                        className="shadow-xs"
                      />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-fg">{selectedPair.symbol}</span>
                          <span className="text-xs text-fg-muted">{selectedPair.subtitle}</span>
                          <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-[10px] font-semibold text-fg-subtle">
                            {selectedPair.isNative ? "Native" : "ERC-20"} · {selectedPair.decimals}d
                          </span>
                          {selectedPair.networkNote && (
                            <span className="rounded-full border border-ink-500/30 bg-ink-500/12 px-2 py-0.5 text-[10px] font-semibold text-ink-600 dark:text-ink-300">
                              {selectedPair.networkNote}
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm leading-relaxed text-fg-muted">
                          {selectedPair.description}
                        </p>
                      </div>
                    </div>

                    {formattedQuoteBal !== undefined && (
                      <div className="rounded-xl border border-line bg-panel px-3 py-1.5 text-right">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">
                          Your balance
                        </div>
                        <div className="font-mono text-xs font-bold text-fg">
                          {formattedQuoteBal} {selectedPair.symbol}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Starting FDV Selector inside Pair Info Card */}
                  <div className="flex flex-col gap-2.5 border-t border-line/80 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-fg">Starting FDV</span>
                        {startingFdv.mode === "usd" && liveEthUsd !== null && selectedPair.isNative && (
                          <span className="font-mono text-[10px] text-fg-subtle">
                            ETH ${liveEthUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                          </span>
                        )}
                        {startingFdv.mode === "quote" && (
                          <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[10px] font-medium text-fg-subtle">
                            Quote-denominated
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-fg-subtle">
                        {startingFdv.subtitleLine}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {startingFdv.mode === "usd"
                        ? USD_FDV_PRESETS.map((preset) => {
                            const active = selectedFdvUsd === preset.fdvUsd;
                            return (
                              <button
                                key={preset.fdvUsd}
                                type="button"
                                onClick={() => setSelectedFdvUsd(preset.fdvUsd)}
                                className={`rounded-full border px-3 py-1 font-mono text-xs font-bold transition cursor-pointer ${
                                  active
                                    ? "border-ink-500 bg-ink-500 text-white shadow-xs dark:border-ink-400 dark:bg-ink-400"
                                    : "border-line bg-panel text-fg-muted hover:border-ink-500/60 hover:text-fg"
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })
                        : QUOTE_FDV_PRESETS.map((preset) => {
                            const active = selectedFdvQuote === preset.fdvQuote;
                            return (
                              <button
                                key={preset.fdvQuote}
                                type="button"
                                onClick={() => setSelectedFdvQuote(preset.fdvQuote)}
                                className={`rounded-full border px-3 py-1 font-mono text-xs font-bold transition cursor-pointer ${
                                  active
                                    ? "border-ink-500 bg-ink-500 text-white shadow-xs dark:border-ink-400 dark:bg-ink-400"
                                    : "border-line bg-panel text-fg-muted hover:border-ink-500/60 hover:text-fg"
                                }`}
                              >
                                {preset.label} {selectedPair.symbol}
                              </button>
                            );
                          })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </AccordionSection>

          {/* 05. CREATOR TOKEN PURCHASE (OPTIONAL) */}
          <AccordionSection
            number="05"
            title="CREATOR TOKEN PURCHASE (OPTIONAL)"
            open={openBuy}
            onToggle={() => setOpenBuy((v) => !v)}
            badge={formattedBuyAmount && selectedPair ? `${formattedBuyAmount} ${selectedPair.symbol}` : "Skip"}
            badgeTone={formattedBuyAmount ? "accent" : "neutral"}
          >
            <div className="space-y-3.5">
              <div className="flex items-center justify-between text-xs text-fg-muted">
                <span>Initial buy amount ({selectedPair?.symbol ?? "ETH"})</span>
                {formattedQuoteBal !== undefined && selectedPair && (
                  <span className="font-mono">
                    Balance: <strong className="text-fg">{formattedQuoteBal} {selectedPair.symbol}</strong>
                  </span>
                )}
              </div>

              <div className="relative">
                <input
                  id="creator-buy"
                  inputMode="decimal"
                  className="input pr-24 font-mono text-base font-semibold"
                  placeholder="0.0"
                  value={initialBuy}
                  onChange={(e) => setInitialBuy(e.target.value.replace(/[^0-9.]/g, ""))}
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs sm:text-sm font-bold text-fg-subtle">
                  {selectedPair?.symbol ?? "ETH"}
                </span>
              </div>

              {/* Preset Pills: Skip + quote presets */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setInitialBuy("")}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    !initialBuy
                      ? "border-ink-500 bg-ink-500 text-white dark:border-ink-400 dark:bg-ink-400"
                      : "border-line bg-panel-2 text-fg-muted hover:border-ink-500/60 hover:text-fg"
                  }`}
                >
                  Skip
                </button>
                {(selectedPair?.presets ?? []).map((p) => {
                  const active = initialBuy === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setInitialBuy(p)}
                      className={`rounded-full border px-3.5 py-1.5 font-mono text-xs font-semibold transition cursor-pointer ${
                        active
                          ? "border-ink-500 bg-ink-500 text-white dark:border-ink-400 dark:bg-ink-400"
                          : "border-line bg-panel-2 text-fg-muted hover:border-ink-500/60 hover:text-fg"
                      }`}
                    >
                      {p} {selectedPair?.symbol}
                    </button>
                  );
                })}
              </div>

              {/* Live Estimated Tokens & % of Supply */}
              {buyUnits !== undefined && buyUnits > 0n && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-500/25 bg-ink-500/10 px-3.5 py-2.5 text-xs sm:text-sm dark:border-ink-400/25 dark:bg-ink-400/12">
                  <div>
                    <span className="text-fg-muted">Estimated receive: </span>
                    <span className="font-mono font-bold text-fg">
                      ≈ {compact(devBuyEstimate.tokensOut)} ${(symbol || "TOKEN").toUpperCase()}
                    </span>
                  </div>
                  <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono text-xs font-bold text-ink-600 dark:text-ink-300 border border-line">
                    {devBuyEstimate.supplyPct < 0.01
                      ? "< 0.01%"
                      : `${devBuyEstimate.supplyPct.toFixed(2)}%`}{" "}
                    of 1B supply
                  </span>
                </div>
              )}

              {needsErc20Approval && selectedPair && (
                <p className="text-xs font-medium text-ink-600 dark:text-ink-300">
                  Your wallet will approve <strong>{selectedPair.symbol}</strong> for InktusFactory first, then launch atomically.
                </p>
              )}

              <p className="text-xs text-fg-subtle">
                A creator buy in the launch transaction helps prevent sniping ahead of you.
              </p>
            </div>
          </AccordionSection>

          {/* Validation Errors */}
          {errors.length > 0 && (name || symbol || initialBuy || trimmedTaxRecipient) && (
            <ul className="space-y-1 rounded-2xl border border-down/30 bg-down/10 p-3.5 text-xs text-down">
              {errors.map((er) => (
                <li key={er}>• {er}</li>
              ))}
            </ul>
          )}

          {/* Bottom Summary & Primary CTA */}
          <div className="card space-y-4 p-5">
            <div className="space-y-2.5 text-sm">
              {protocolBaseFeeBps > 0 && (
                <SummaryRow
                  label="Protocol base fee"
                  value={`${formatTaxBps(protocolBaseFeeBps)} (100% Inktus)`}
                />
              )}
              <SummaryRow
                label={protocolBaseFeeBps > 0 ? "Creator tax" : "Tax"}
                value={taxBps === 0 ? "No tax (0%)" : `${formatTaxBps(taxBps)} (80% creator / 20% Inktus)`}
              />
              <SummaryRow
                label="Pair"
                value={`${(symbol || "TOKEN").toUpperCase()} / ${selectedPair?.symbol ?? "ETH"}`}
              />
              <SummaryRow label="Starting FDV" value={startingFdv.summaryValue} />
              <SummaryRow
                label="Creation fee"
                value={launchFee !== undefined ? (feeWei === 0n ? "Free (0 ETH)" : `${formatEther(feeWei)} ETH`) : "…"}
              />
              <SummaryRow
                label="Creator purchase"
                value={
                  formattedBuyAmount && selectedPair
                    ? `${formattedBuyAmount} ${selectedPair.symbol} (≈ ${
                        devBuyEstimate.supplyPct < 0.01 ? "< 0.01%" : `${devBuyEstimate.supplyPct.toFixed(2)}%`
                      })`
                    : "Skip"
                }
              />
              <div className="border-t border-line pt-2.5">
                {selectedPair?.isNative ? (
                  <SummaryRow label="Total" value={`${formatEthAmount(requiredEthValue, 6)} ETH`} strong />
                ) : (
                  <SummaryRow
                    label="Total"
                    value={
                      formattedBuyAmount && selectedPair
                        ? `${feeWei === 0n ? "0 ETH" : `${formatEthAmount(feeWei, 6)} ETH`} + ${formattedBuyAmount} ${
                            selectedPair.symbol
                          }`
                        : feeWei === 0n
                          ? "0 ETH"
                          : `${formatEthAmount(feeWei, 6)} ETH`
                    }
                    strong
                  />
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !v4 || (isConnected && errors.length > 0)}
              className="w-full rounded-xl bg-[#6D28D9] py-3.5 text-base font-bold text-white shadow-md shadow-[#7C3AED]/25 transition hover:bg-[#7C3AED] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#7C3AED] dark:hover:bg-[#9D4EDD] cursor-pointer"
            >
              {!isConnected
                ? "Connect wallet to launch"
                : submitting
                  ? stepLabel
                  : walletChainId !== chainId
                    ? `Switch to ${getChain(chainId).name} & launch`
                    : needsErc20Approval && selectedPair
                      ? `Approve ${selectedPair.symbol} & Launch`
                      : "Launch on Inktus"}
            </button>
          </div>
        </form>

        {/* Right: Sticky Live Preview Card */}
        <aside className="space-y-4 lg:sticky lg:top-24">
          <div className="ink-fluid-shell">
            <div className="rounded-[22px] bg-panel p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">Live Preview</span>
                <div className="flex items-center gap-1.5">
                  {selectedPair && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 py-0.5 pl-1 pr-2.5 font-mono text-[11px] font-bold text-fg">
                      <PairLogo
                        logo={selectedPair.logo}
                        symbol={selectedPair.symbol}
                        padded={selectedPair.logoPadded}
                        size={16}
                      />
                      {selectedPair.symbol}
                    </span>
                  )}
                  {taxBps > 0 && (
                    <span className="rounded-full border border-ink-500/30 bg-ink-500/12 px-2.5 py-0.5 text-[11px] font-bold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200">
                      Tax {formatTaxBps(taxBps)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3.5">
                <TokenAvatar image={image || undefined} symbol={symbol || "?"} size={64} />
                <div className="min-w-0">
                  <div className="truncate text-lg font-bold text-fg">{name || "Token name"}</div>
                  <div className="font-mono text-sm font-bold text-ink-600 dark:text-ink-300">
                    ${(symbol || "TICKER").toUpperCase()}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-fg-subtle">
                    {startingFdv.previewLine}
                  </div>
                </div>
              </div>

              {description.trim() && (
                <p className="line-clamp-4 text-sm leading-relaxed text-fg-muted">{description}</p>
              )}

              {/* Live Preview Stats Grid */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-panel-2/70 p-3 text-xs">
                <div>
                  <div className="text-[11px] text-fg-subtle">Supply</div>
                  <div className="font-mono font-bold text-fg">1,000,000,000</div>
                </div>
                <div>
                  <div className="text-[11px] text-fg-subtle">Swap Tax</div>
                  <div className="font-mono font-bold text-fg">{taxBps === 0 ? "0% (None)" : formatTaxBps(taxBps)}</div>
                </div>
                <div>
                  <div className="text-[11px] text-fg-subtle">Creator Buy</div>
                  <div className="font-mono font-bold text-fg">
                    {formattedBuyAmount && selectedPair
                      ? `${formattedBuyAmount} ${selectedPair.symbol}`
                      : "None"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-fg-subtle">Est. Share</div>
                  <div className="font-mono font-bold text-ink-600 dark:text-ink-300">
                    {buyUnits && buyUnits > 0n
                      ? devBuyEstimate.supplyPct < 0.01
                        ? "< 0.01%"
                        : `${devBuyEstimate.supplyPct.toFixed(2)}%`
                      : "0%"}
                  </div>
                </div>
              </div>

              {addedLinksCount > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {website.trim() && <span className="rounded-md border border-line bg-panel-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted">Website</span>}
                  {twitter.trim() && <span className="rounded-md border border-line bg-panel-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted">X / Twitter</span>}
                  {telegram.trim() && <span className="rounded-md border border-line bg-panel-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted">Telegram</span>}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-line/70 pt-3 text-xs text-fg-subtle">
                <span>Metadata: {metaBytes.toLocaleString()} / {MAX_METADATA_BYTES.toLocaleString()} B</span>
                {taxBps > 0 && (
                  <span className="font-mono">
                    Fee → {shortAddress(showCustomRecipient && trimmedTaxRecipient && resolvedTaxRecipient ? resolvedTaxRecipient : address ?? "Creator")}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="card space-y-2 p-5 text-xs sm:text-sm text-fg-muted">
            <div className="font-bold text-fg">Direct Uniswap v4 Architecture</div>
            <p>1. Zero-transfer-tax ERC-20 deployed with a fixed 1B supply straight into a Uniswap v4 pool.</p>
            <p>2. 100% single-sided token LP is permanently locked in InktusFactory — no migration needed.</p>
            <p>3. Optional hook swap tax (0%–5%) is paid in the quote asset (80% creator / 20% Inktus) and can only be reduced.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Reusable UI primitives                                                     */
/* -------------------------------------------------------------------------- */

function AccordionSection({
  number,
  title,
  open,
  onToggle,
  badge,
  badgeTone = "neutral",
  children,
}: {
  number: string;
  title: string;
  open: boolean;
  onToggle: () => void;
  badge?: string;
  badgeTone?: "neutral" | "accent";
  children: ReactNode;
}) {
  return (
    <section className="card overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-panel-2/60 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-6 min-w-7 place-items-center rounded-md border border-ink-500/25 bg-ink-500/10 px-1.5 font-mono text-xs font-bold text-ink-600 dark:border-ink-400/30 dark:bg-ink-400/15 dark:text-ink-300">
            {number}
          </span>
          <span className="truncate font-display text-sm sm:text-[15px] font-extrabold tracking-wider text-fg">
            {title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {badge && (
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${
                badgeTone === "accent"
                  ? "border border-ink-500/30 bg-ink-500/12 text-ink-600 dark:border-ink-400/30 dark:bg-ink-400/18 dark:text-ink-200"
                  : "border border-line bg-panel-2 text-fg-muted"
              }`}
            >
              {badge}
            </span>
          )}
          <ChevronIcon open={open} size={16} />
        </div>
      </button>

      {open && <div className="border-t border-line/80 px-5 py-5">{children}</div>}
    </section>
  );
}

function PairCard({
  pair,
  selected,
  live,
  onSelect,
}: {
  pair: LaunchPairCatalogItem;
  selected: boolean;
  live: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      disabled={!live}
      onClick={onSelect}
      className={`group relative flex flex-col justify-between gap-2.5 rounded-xl border p-3 text-left transition ${
        !live
          ? "cursor-not-allowed border-line/80 bg-panel-2/40 opacity-60"
          : selected
            ? "cursor-pointer border-ink-500 bg-ink-500/10 ring-1 ring-ink-500/35 dark:border-ink-400 dark:bg-ink-400/15 dark:ring-ink-400/35"
            : "cursor-pointer border-line bg-panel hover:border-ink-500/60 hover:bg-panel-2/60"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <PairLogo
          logo={pair.logo}
          symbol={pair.symbol}
          padded={pair.logoPadded}
          size={36}
          className={selected ? "ring-2 ring-ink-500/50 dark:ring-ink-400/60" : ""}
        />

        {!live ? (
          <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[10px] font-semibold text-fg-subtle">
            Coming soon
          </span>
        ) : selected ? (
          <span className="grid h-5 w-5 place-items-center rounded-full bg-ink-500 text-[11px] font-bold text-white dark:bg-ink-400">
            ✓
          </span>
        ) : (
          <span className="rounded-full border border-ink-500/25 bg-ink-500/10 px-2 py-0.5 text-[10px] font-semibold text-ink-600 dark:border-ink-400/30 dark:bg-ink-400/15 dark:text-ink-300">
            Live
          </span>
        )}
      </div>

      <div className="min-w-0">
        <div className="truncate text-sm font-bold text-fg">{pair.symbol}</div>
        <div className="truncate text-[11px] text-fg-muted">{pair.subtitle}</div>
      </div>
    </button>
  );
}

function SummaryRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className={strong ? "font-bold text-fg" : "text-fg-muted"}>{label}</span>
      <span className={`font-mono text-right ${strong ? "text-base font-extrabold text-fg" : "text-fg"}`}>{value}</span>
    </div>
  );
}

function ChevronIcon({ open, size = 16 }: { open: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 text-fg-subtle transition-transform duration-200 ${open ? "rotate-180" : ""}`}
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}
