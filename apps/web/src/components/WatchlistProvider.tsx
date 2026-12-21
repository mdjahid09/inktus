"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { BRAND } from "@/config/brand";
import { useActiveChain } from "@/hooks/useActiveChain";

export interface WatchlistEntry {
  address: string; // lowercased 0x address
  addedAt: number; // unix ms
}

export interface WatchlistToggleOptions {
  silent?: boolean;
  label?: string;
}

interface WatchlistContextValue {
  items: WatchlistEntry[];
  watchlist: string[];
  count: number;
  mounted: boolean;
  isWatched: (address: string) => boolean;
  getAddedAt: (address: string) => number;
  toggleWatchlist: (address: string, options?: WatchlistToggleOptions) => boolean;
  /** Alias for toggleWatchlist */
  toggle: (address: string, options?: WatchlistToggleOptions) => boolean;
  removeFromWatchlist: (address: string, options?: WatchlistToggleOptions) => void;
  clearWatchlist: () => void;
}

const WatchlistContext = createContext<WatchlistContextValue>({
  items: [],
  watchlist: [],
  count: 0,
  mounted: false,
  isWatched: () => false,
  getAddedAt: () => 0,
  toggleWatchlist: () => false,
  toggle: () => false,
  removeFromWatchlist: () => {},
  clearWatchlist: () => {},
});

function storageKeyFor(chainId: number): string {
  return `inktus:watchlist:${chainId}`;
}

function parseEntries(raw: string | null): WatchlistEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: WatchlistEntry[] = [];
    for (const entry of parsed) {
      if (typeof entry === "string" && entry.trim()) {
        const addr = entry.trim().toLowerCase();
        if (!seen.has(addr)) {
          seen.add(addr);
          out.push({ address: addr, addedAt: Date.now() });
        }
      } else if (entry && typeof entry === "object") {
        const rec = entry as { address?: unknown; addedAt?: unknown };
        if (typeof rec.address === "string" && rec.address.trim()) {
          const addr = rec.address.trim().toLowerCase();
          if (!seen.has(addr)) {
            seen.add(addr);
            const ts = typeof rec.addedAt === "number" && Number.isFinite(rec.addedAt) ? rec.addedAt : Date.now();
            out.push({ address: addr, addedAt: ts });
          }
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

function writeEntries(key: string, entries: WatchlistEntry[]) {
  try {
    localStorage.setItem(key, JSON.stringify(entries));
  } catch {
    /* ignore storage quota / private mode errors */
  }
}

export function WatchlistProvider({ children }: { children: ReactNode }) {
  const { chainId } = useActiveChain();
  const key = storageKeyFor(chainId);

  const [mounted, setMounted] = useState(false);
  const [items, setItems] = useState<WatchlistEntry[]>([]);

  // Load chain-namespaced watchlist after mount (prevents SSR hydration mismatch)
  useEffect(() => {
    setMounted(true);
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        setItems(parseEntries(raw));
        return;
      }
      // One-time migration from legacy un-namespaced key onto Ink Sepolia (default testnet)
      if (chainId === 763373) {
        const legacy = localStorage.getItem(BRAND.watchlistStorageKey);
        if (legacy) {
          const migrated = parseEntries(legacy);
          setItems(migrated);
          writeEntries(key, migrated);
          return;
        }
      }
      setItems([]);
    } catch {
      setItems([]);
    }
  }, [key, chainId]);

  // Multi-tab real-time sync via browser storage events
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return;
      setItems(parseEntries(e.newValue));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);

  const entryMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of items) m.set(it.address, it.addedAt);
    return m;
  }, [items]);

  const isWatched = useCallback(
    (address: string) => (mounted ? entryMap.has(address.toLowerCase()) : false),
    [mounted, entryMap],
  );

  const getAddedAt = useCallback(
    (address: string) => (mounted ? entryMap.get(address.toLowerCase()) ?? 0 : 0),
    [mounted, entryMap],
  );

  const toggleWatchlist = useCallback(
    (address: string, options?: WatchlistToggleOptions): boolean => {
      const addr = address.toLowerCase();
      const exists = entryMap.has(addr);
      const added = !exists;
      const next = exists
        ? items.filter((x) => x.address !== addr)
        : [{ address: addr, addedAt: Date.now() }, ...items];
      setItems(next);
      writeEntries(key, next);
      if (!options?.silent) {
        const suffix = options?.label ? ` (${options.label})` : "";
        toast(added ? `Added to Watchlist${suffix}` : `Removed from Watchlist${suffix}`, { duration: 2200 });
      }
      return added;
    },
    [entryMap, items, key],
  );

  const removeFromWatchlist = useCallback(
    (address: string, options?: WatchlistToggleOptions) => {
      const addr = address.toLowerCase();
      if (!entryMap.has(addr)) return;
      const next = items.filter((x) => x.address !== addr);
      setItems(next);
      writeEntries(key, next);
      if (!options?.silent) {
        const suffix = options?.label ? ` (${options.label})` : "";
        toast(`Removed from Watchlist${suffix}`, { duration: 2200 });
      }
    },
    [entryMap, items, key],
  );

  const clearWatchlist = useCallback(() => {
    setItems([]);
    writeEntries(key, []);
    toast("Cleared Watchlist", { duration: 2200 });
  }, [key]);

  const watchlist = useMemo(() => (mounted ? items.map((i) => i.address) : []), [mounted, items]);

  const value = useMemo<WatchlistContextValue>(
    () => ({
      items: mounted ? items : [],
      watchlist,
      count: mounted ? items.length : 0,
      mounted,
      isWatched,
      getAddedAt,
      toggleWatchlist,
      toggle: toggleWatchlist,
      removeFromWatchlist,
      clearWatchlist,
    }),
    [mounted, items, watchlist, isWatched, getAddedAt, toggleWatchlist, removeFromWatchlist, clearWatchlist],
  );

  return <WatchlistContext.Provider value={value}>{children}</WatchlistContext.Provider>;
}

export function useWatchlistContext() {
  return useContext(WatchlistContext);
}
