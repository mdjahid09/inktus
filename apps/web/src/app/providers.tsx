"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { useState, type ReactNode } from "react";
import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { Toaster } from "sonner";
import { wagmiConfig } from "@/lib/wagmi";
import { ThemeProvider, useTheme } from "@/components/ThemeProvider";
import { LiveMarketProvider } from "@/components/LiveMarketProvider";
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
    theme === "light"
      ? lightTheme({
          accentColor: "#0F172A",
          accentColorForeground: "#FFFFFF",
          borderRadius: "large",
          overlayBlur: "small",
        })
      : darkTheme({
          accentColor: "#8B5CF6",
          accentColorForeground: "#FFFFFF",
          borderRadius: "large",
          overlayBlur: "small",
        });

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider modalSize="compact" theme={rkTheme}>
          <WatchlistProvider>
            <LiveMarketProvider>
              {children}
              <Toaster theme={theme} position="bottom-right" richColors closeButton />
            </LiveMarketProvider>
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
