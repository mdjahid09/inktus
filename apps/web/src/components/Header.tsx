"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useSwitchChain } from "wagmi";
import { BRAND } from "@/config/brand";
import { DEFAULT_CHAIN_ID, getChain } from "@/lib/chains";
import { InktusLogo } from "./InktusLogo";
import { shortAddress } from "@/lib/format";

const NAV = [
  { href: "/perp", label: "Perp" },
  { href: "/spot", label: "Spot" },
  { href: "/swap", label: "Swap" },
  { href: "/agent", label: "Agent" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/stats", label: "Stats" },
];

export function Header() {
  const pathname = usePathname();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const defaultChain = getChain(DEFAULT_CHAIN_ID);

  return (
    <header className="sticky top-0 z-40 overflow-x-clip border-b border-[#23143B] bg-[#0D061A]/70 backdrop-blur-md">
      <div className="mx-auto flex h-[60px] sm:h-[68px] max-w-7xl 2xl:max-w-[1440px] flex-nowrap items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6">
        {/* Left: [Logo] Inktus + Perp / Spot / Swap / Agent / Portfolio / Watchlist / Stats */}
        <div className="flex min-w-0 items-center gap-4 xl:gap-6">
          <Link href="/" className="group flex min-w-0 shrink-0 items-center gap-1 sm:gap-1.5 pr-1 sm:pr-0 overflow-visible">
            <InktusLogo size={32} className="max-sm:!h-6 transition-transform duration-200 group-hover:scale-105" />
            <span className="font-display translate-y-[1px] truncate text-[17px] sm:text-[1.5rem] leading-none font-extrabold tracking-[-0.025em] text-white">
              {BRAND.name}
            </span>
          </Link>

          <nav className="hidden items-center gap-1 lg:flex">
            {NAV.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[14px] font-semibold transition-all ${
                    active
                      ? "border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 text-white shadow-[0_0_15px_rgba(143,59,255,0.2)]"
                      : "border border-transparent text-[#9D8BB5] hover:bg-[#150A27]/80 hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right: [X social link] [Wrong-network warning if unsupported] [Start Trading] [Connect wallet / Address] */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2.5">
          <a
            href={BRAND.xUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Follow Inktus on X"
            title="Follow @inktusxyz on X"
            className="grid h-8 w-8 sm:h-10 sm:w-10 shrink-0 place-items-center rounded-full border border-[#2D194E] bg-[#150A27]/80 text-[#9D8BB5] backdrop-blur-sm transition hover:border-[#8F3BFF]/60 hover:text-white hover:shadow-[0_0_15px_rgba(143,59,255,0.22)]"
          >
            <XSocialIcon />
          </a>

          <ConnectButton.Custom>
            {({ account, chain, openAccountModal, openChainModal, openConnectModal, mounted: rkMounted }) => {
              const ready = rkMounted;
              const connected = ready && account && chain;

              return (
                <div
                  {...(!ready && {
                    "aria-hidden": true,
                    style: { opacity: 0, pointerEvents: "none", userSelect: "none" },
                  })}
                  className="flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2.5"
                >
                  {/* Network pill ONLY shown when connected wallet is on an unsupported chain */}
                  {connected && chain.unsupported && (
                    <button
                      type="button"
                      disabled={isSwitching}
                      onClick={() => {
                        try {
                          switchChain({ chainId: defaultChain.id });
                        } catch {
                          openChainModal();
                        }
                      }}
                      className="inline-flex h-8 sm:h-9 shrink-0 items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-full border border-amber-500/45 bg-amber-500/15 px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-60 cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]" />
                      <span className="hidden sm:inline">
                        {isSwitching ? "Switching…" : `Switch to ${defaultChain.name}`}
                      </span>
                      <span className="sm:hidden">{isSwitching ? "Switching…" : "Network"}</span>
                    </button>
                  )}

                  {/* Vibrant electric purple gradient "Start Trading" pill button */}
                  <Link
                    href="/perp"
                    className={`inline-flex h-8 sm:h-10 shrink-0 items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#7B2CBF] to-[#5A189A] px-3 sm:px-5 text-xs sm:text-sm font-semibold text-white shadow-[0_0_20px_rgba(123,44,191,0.4)] transition hover:brightness-110 ${
                      pathname.startsWith("/perp") ? "ring-2 ring-[#8F3BFF]/60 ring-offset-1 ring-offset-[#0D061A]" : ""
                    }`}
                  >
                    <BoltIcon />
                    <span className="hidden sm:inline">Start Trading</span>
                    <span className="sm:hidden">Trade</span>
                  </Link>

                  {/* Sleek dark glassmorphic "Connect wallet" / connected address pill */}
                  {!connected ? (
                    <button
                      onClick={openConnectModal}
                      type="button"
                      className="inline-flex h-8 sm:h-10 shrink-0 items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-full border border-[#8F3BFF]/35 bg-[#150A27]/85 px-2.5 sm:px-5 text-xs sm:text-sm font-semibold text-white shadow-[0_0_16px_rgba(143,59,255,0.18)] backdrop-blur-md transition hover:border-[#8F3BFF]/70 hover:bg-[#1B0B30] hover:shadow-[0_0_20px_rgba(143,59,255,0.3)] cursor-pointer"
                    >
                      <WalletIcon />
                      <span className="hidden sm:inline">Connect wallet</span>
                      <span className="sm:hidden">Connect</span>
                    </button>
                  ) : (
                    <button
                      onClick={openAccountModal}
                      type="button"
                      title={account.displayBalance ? `${account.displayBalance} · ${account.address}` : account.address}
                      className="inline-flex h-8 sm:h-10 shrink-0 items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-full border border-[#8F3BFF]/40 bg-[#150A27]/90 px-2.5 sm:px-5 font-mono text-[11px] sm:text-sm font-semibold text-white shadow-[0_0_16px_rgba(143,59,255,0.2)] backdrop-blur-md transition hover:border-[#8F3BFF]/75 hover:bg-[#1B0B30] cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 sm:h-2 sm:w-2 shrink-0 rounded-full bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.85)]" />
                      <span className="hidden sm:inline">{shortAddress(account.address, 4)}</span>
                      <span className="hidden min-[400px]:inline sm:hidden">{shortAddress(account.address, 3)}</span>
                      <span className="min-[400px]:hidden">{shortAddress(account.address, 2)}</span>
                    </button>
                  )}
                </div>
              );
            }}
          </ConnectButton.Custom>
        </div>
      </div>

      {/* Mobile & compact viewport navigation strip */}
      <nav className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto scroll-px-3 snap-x snap-proximity border-t border-[#23143B] bg-[#0D061A]/50 px-3 py-1.5 lg:hidden">
        {NAV.map((item) => {
          const active = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`shrink-0 snap-start whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold transition-all ${
                active
                  ? "border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 text-white shadow-[0_0_15px_rgba(143,59,255,0.2)]"
                  : "border border-transparent text-[#9D8BB5] hover:text-white"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

function BoltIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

function WalletIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
      <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
    </svg>
  );
}

function XSocialIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}
