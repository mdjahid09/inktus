"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useSwitchChain } from "wagmi";
import { BRAND } from "@/config/brand";
import { DEFAULT_CHAIN_ID, getChain } from "@/lib/chains";
import { InktusLogo } from "./InktusLogo";
import { useTheme } from "./ThemeProvider";
import { shortAddress } from "@/lib/format";

const NAV = [
  { href: "/", label: "Explore" },
  { href: "/swap", label: "Swap" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/stats", label: "Stats" },
];

export function Header() {
  const pathname = usePathname();
  const { theme, toggleTheme, mounted } = useTheme();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const defaultChain = getChain(DEFAULT_CHAIN_ID);

  return (
    <header className="sticky top-0 z-40 overflow-x-clip border-b border-line bg-panel/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[60px] sm:h-[68px] max-w-7xl 2xl:max-w-[1440px] flex-nowrap items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6">
        {/* Left: [Logo] Inktus + Explore / Swap / Portfolio / Watchlist / Stats */}
        <div className="flex min-w-0 items-center gap-6 lg:gap-9">
          <Link href="/" className="group flex min-w-0 shrink-0 items-center gap-1 sm:gap-1.5 pr-1 sm:pr-0 overflow-visible">
            <InktusLogo size={32} className="max-sm:!h-6 transition-transform duration-200 group-hover:scale-105" />
            <span className="font-display translate-y-[1px] truncate text-[17px] sm:text-[1.5rem] leading-none font-extrabold tracking-[-0.025em] text-fg">
              {BRAND.name}
            </span>
          </Link>

          <nav className="hidden items-center gap-1.5 md:flex">
            {NAV.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-xl px-4 py-2 text-[15px] lg:text-base font-semibold transition ${
                    active
                      ? "bg-ink-500/12 text-ink-600 dark:bg-ink-400/18 dark:text-white"
                      : "text-fg-muted hover:bg-panel-2 hover:text-fg"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right: [X social link] [Theme toggle] [Wrong-network warning if unsupported] [+ Launch a token] [Connect wallet / Address] */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-2.5">
          <a
            href={BRAND.xUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Follow Inktus on X"
            title="Follow @inktusxyz on X"
            className="grid h-7 w-7 sm:h-10 sm:w-10 shrink-0 place-items-center rounded-full border border-line bg-panel-2 text-fg-muted transition hover:border-ink-500/60 hover:text-fg"
          >
            <XSocialIcon />
          </a>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={mounted && theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={mounted && theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="grid h-7 w-7 sm:h-10 sm:w-10 shrink-0 place-items-center rounded-full border border-line bg-panel-2 text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
          >
            {mounted && theme === "light" ? <MoonIcon /> : <SunIcon />}
          </button>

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
                  className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-2"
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
                      className="inline-flex h-8 sm:h-9 shrink-0 items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-full border border-amber-500/40 bg-amber-500/12 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold text-amber-700 transition hover:bg-amber-500/20 disabled:opacity-60 dark:text-amber-300 cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                      <span className="hidden sm:inline">
                        {isSwitching ? "Switching…" : `Switch to ${defaultChain.name}`}
                      </span>
                      <span className="sm:hidden">{isSwitching ? "Switching…" : "Network"}</span>
                    </button>
                  )}

                  {/* Solid violet "+ Launch a token" pill button */}
                  <Link
                    href="/launch"
                    className={`inline-flex h-8 sm:h-10 shrink-0 items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-full bg-[#6D28D9] px-2.5 sm:px-5 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-[#7C3AED]/25 transition hover:bg-[#7C3AED] dark:bg-[#7C3AED] dark:hover:bg-[#9D4EDD] ${
                      pathname.startsWith("/launch") ? "ring-2 ring-ink-400/50 ring-offset-1 ring-offset-panel" : ""
                    }`}
                  >
                    <PlusIcon />
                    <span className="hidden sm:inline">Launch a token</span>
                    <span className="sm:hidden">Launch</span>
                  </Link>

                  {/* High-contrast "Connect wallet" / connected address pill */}
                  {!connected ? (
                    <button
                      onClick={openConnectModal}
                      type="button"
                      className="inline-flex h-8 sm:h-10 shrink-0 items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-full bg-[#12111C] px-2.5 sm:px-5 text-xs sm:text-sm font-semibold text-white transition hover:bg-[#232136] dark:bg-[#F1F1F6] dark:text-[#0B0A12] dark:hover:bg-white cursor-pointer"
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
                      className="inline-flex h-8 sm:h-10 shrink-0 items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-full bg-[#12111C] px-2.5 sm:px-5 font-mono text-[11px] sm:text-sm font-semibold text-white transition hover:bg-[#232136] dark:bg-[#F1F1F6] dark:text-[#0B0A12] dark:hover:bg-white cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 sm:h-2 sm:w-2 shrink-0 rounded-full bg-[#9D4EDD] dark:bg-[#7C3AED]" />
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

      {/* Mobile navigation strip */}
      <nav className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto scroll-px-3 snap-x snap-proximity border-t border-line/70 px-3 py-1.5 md:hidden">
        {NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`shrink-0 snap-start whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold transition ${
                active ? "bg-ink-500/15 text-ink-600 dark:text-white" : "text-fg-muted hover:text-fg"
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

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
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

function SunIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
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
