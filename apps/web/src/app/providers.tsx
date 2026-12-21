"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { useState, type ReactNode } from "react";
import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { Toaster } from "sonner";
import { wagmiConfig } from "@/lib/wagmi";
import { DEFAULT_CHAIN_ID, getChain } from "@/lib/chains";
import { ThemeProvider, useTheme } from "@/components/ThemeProvider";
import { WatchlistProvider } from "@/components/WatchlistProvider";

function Web3Providers({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 1_000, refetchOnWindowFocus: false, retry: 2 } },
      }),
  );

  const rkTheme =
    theme === "dark"
      ? darkTheme({
          accentColor: "#9D4EDD",
          accentColorForeground: "#FFFFFF",
          borderRadius: "large",
          overlayBlur: "small",
        })
      : lightTheme({
          accentColor: "#7C3AED",
          accentColorForeground: "#FFFFFF",
          borderRadius: "large",
          overlayBlur: "small",
        });

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider initialChain={getChain(DEFAULT_CHAIN_ID)} modalSize="compact" theme={rkTheme}>
          <WatchlistProvider>
            {children}
            <Toaster theme={theme} position="bottom-right" richColors closeButton />
          </WatchlistProvider>
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <Web3Providers>{children}</Web3Providers>
    </ThemeProvider>
  );
}
