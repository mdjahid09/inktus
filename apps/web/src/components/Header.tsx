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
  { href: "/perp", label: "Perp" },
  { href: "/spot", label: "Discover" },
  { href: "/swap", label: "Swap" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/docs", label: "Docs" },
  { href: "/agent", label: "Agent" },
];

export function Header() {
  const pathname = usePathname();
  const { theme, toggleTheme, mounted } = useTheme();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const defaultChain = getChain(DEFAULT_CHAIN_ID);

  return (
    <header className="sticky top-0 z-40 overflow-x-clip border-b border-line bg-surface/80 backdrop-blur-md">
      <div className="mx-auto flex h-[58px] sm:h-[64px] max-w-7xl 2xl:max-w-[1440px] flex-nowrap items-center justify-between gap-2 px-3 sm:px-6 lg:grid lg:grid-cols-[auto_1fr_auto] xl:grid-cols-[1fr_auto_1fr] lg:gap-4">
        {/* Left: [Logo] Inktus */}
        <div className="flex min-w-0 items-center lg:justify-self-start">
          <Link
            href="/"
            className="group inline-flex h-9 min-w-0 shrink-0 items-center gap-2 pr-1 sm:pr-0 overflow-visible"
          >
            <InktusLogo size={30} className="max-sm:!h-6 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <span className="font-display truncate text-[17px] sm:text-[1.4rem] leading-none font-extrabold tracking-[-0.025em] text-fg">
              {BRAND.name}
            </span>
          </Link>
        </div>

        {/* Center: Strictly centered 6 navigation links (Perp | Discover | Swap | Portfolio | Docs | Agent) */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center justify-center lg:flex lg:gap-2 xl:gap-3 2xl:gap-4 lg:justify-self-center"
        >
          {NAV.map((item) => {
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full px-3.5 xl:px-4 text-[15.5px] xl:text-[16px] leading-none font-medium tracking-[-0.01em] transition-colors ${
                  active
                    ? "bg-slate-900/[0.08] font-semibold text-fg dark:bg-white/[0.09] dark:text-white"
                    : "text-fg-muted hover:bg-slate-900/[0.04] hover:text-fg dark:hover:bg-white/[0.04] dark:hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: [Theme toggle] [X] [Wrong-network warning] [Start trading] [Connect wallet] */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2 lg:justify-self-end">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={mounted && theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            title={mounted && theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            className="grid h-8 w-8 sm:h-9 sm:w-9 shrink-0 place-items-center rounded-full border border-line bg-panel text-fg-muted transition hover:border-slate-300 hover:text-fg dark:border-white/[0.1] dark:bg-white/[0.03] dark:hover:border-white/[0.22] dark:hover:text-white cursor-pointer"
          >
            {mounted && theme === "light" ? <MoonIcon /> : <SunIcon />}
          </button>

          <a
            href={BRAND.xUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Follow Inktus on X"
            title="Follow @inktusxyz on X"
            className="grid h-8 w-8 sm:h-9 sm:w-9 shrink-0 place-items-center rounded-full border border-line bg-panel text-fg-muted transition hover:border-slate-300 hover:text-fg dark:border-white/[0.1] dark:bg-white/[0.03] dark:hover:border-white/[0.22] dark:hover:text-white"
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
                  className="flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2"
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
                      className="inline-flex h-8 sm:h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-500/40 bg-amber-500/12 px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold text-amber-700 transition hover:bg-amber-500/20 disabled:opacity-60 dark:text-amber-300 cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400" />
                      <span className="hidden sm:inline">
                        {isSwitching ? "Switching…" : `Switch to ${defaultChain.name}`}
                      </span>
                      <span className="sm:hidden">{isSwitching ? "Switching…" : "Network"}</span>
                    </button>
                  )}

                  {/* Compact crisp primary pill CTA */}
                  <Link
                    href="/perp"
                    className="inline-flex h-8 sm:h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[#0F172A] px-3 sm:px-4 text-xs sm:text-[13px] font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90"
                  >
                    <span className="hidden sm:inline">Start trading</span>
                    <span className="sm:hidden">Trade</span>
                  </Link>

                  {/* Restrained outlined wallet pill */}
                  {!connected ? (
                    <button
                      onClick={openConnectModal}
                      type="button"
                      className="inline-flex h-8 sm:h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-panel px-3 sm:px-4 text-xs sm:text-[13px] font-semibold text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:border-white/[0.14] dark:bg-white/[0.04] dark:text-white dark:hover:border-white/[0.26] dark:hover:bg-white/[0.08] cursor-pointer"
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
                      className="inline-flex h-8 sm:h-9 shrink-0 items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-full border border-line bg-panel px-3 sm:px-4 font-mono text-[11px] sm:text-xs font-semibold text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:border-white/[0.14] dark:bg-white/[0.04] dark:text-white dark:hover:border-white/[0.26] dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400" />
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

      {/* Mobile & compact viewport centered/scrollable navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="no-scrollbar flex flex-nowrap items-center justify-start gap-2 sm:gap-2.5 overflow-x-auto scroll-px-3 snap-x snap-proximity border-t border-line bg-surface/75 px-3 py-2 sm:justify-center lg:hidden"
      >
        {NAV.map((item) => {
          const active = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`inline-flex h-8 shrink-0 snap-start items-center justify-center whitespace-nowrap rounded-full px-3.5 text-[14px] sm:text-[14.5px] leading-none font-medium transition-colors ${
                active
                  ? "bg-slate-900/[0.09] font-semibold text-fg dark:bg-white/[0.1] dark:text-white"
                  : "text-fg-muted hover:text-fg"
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

function SunIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

function WalletIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
      <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
    </svg>
  );
}

function XSocialIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}
