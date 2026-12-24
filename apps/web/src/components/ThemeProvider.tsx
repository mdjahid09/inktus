"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { BRAND } from "@/config/brand";

export type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  mounted: boolean;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  setTheme: () => {},
  toggleTheme: () => {},
  mounted: false,
});

function applyDomTheme(next: Theme) {
  const root = document.documentElement;
  if (next === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let initial: Theme = "dark";
    try {
      const stored = localStorage.getItem(BRAND.themeStorageKey);
      if (stored === "light" || stored === "dark") {
        initial = stored;
      }
    } catch {
      /* ignore storage errors */
    }
    applyDomTheme(initial);
    setThemeState(initial);
    setMounted(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== BRAND.themeStorageKey) return;
      if (e.newValue === "light" || e.newValue === "dark") {
        applyDomTheme(e.newValue);
        setThemeState(e.newValue);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setTheme = useCallback((next: Theme) => {
    applyDomTheme(next);
    setThemeState(next);
    try {
      localStorage.setItem(BRAND.themeStorageKey, next);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      applyDomTheme(next);
      try {
        localStorage.setItem(BRAND.themeStorageKey, next);
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, mounted }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
