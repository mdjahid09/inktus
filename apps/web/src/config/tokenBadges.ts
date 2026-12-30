import {
  isOfficialToken,
  OFFICIAL_INKTUS_TOKEN_ADDRESS,
  OFFICIAL_TOKENS,
} from "@/lib/officialTokens";

export { isOfficialToken, OFFICIAL_TOKENS };

/** Token contract addresses (lowercase) hidden from Explore, Trending, and Live Activity surfaces. */
export const HIDDEN_TOKENS = new Set<string>([
  "0x8d71dc88f9766552aced6f41bb9b81b84c2c011e",
  "0xa1358dae45bca269dbbb152b1e003d646bab0eac",
]);

const UNPINNED_ALLOWED_TOKENS = new Set<string>([
  OFFICIAL_INKTUS_TOKEN_ADDRESS.toLowerCase(),
]);

export type TokenBadgeStatus = "official" | null;

export interface TokenVisibilityCandidate {
  token?: string | null;
  address?: string | null;
  name?: string | null;
  symbol?: string | null;
}

function normalizeAddress(address: string | undefined | null): string {
  return address ? address.trim().toLowerCase() : "";
}

/** Resolve badge status strictly by contract address (never by name or symbol). */
export function getTokenBadgeStatus(address: string | undefined | null): TokenBadgeStatus {
  return isOfficialToken(address) ? "official" : null;
}

/**
 * Returns true if a token should be hidden from discovery UIs:
 * matches explicit `HIDDEN_TOKENS` addresses OR any non-official impersonator named "Inktus" / "$INKTUS".
 * Official contract addresses in `OFFICIAL_TOKENS` are always allowed.
 */
export function isHiddenToken(input: string | TokenVisibilityCandidate | undefined | null): boolean {
  if (!input) return false;
  if (typeof input === "string") {
    const addr = normalizeAddress(input);
    if (isOfficialToken(addr) || UNPINNED_ALLOWED_TOKENS.has(addr)) return false;
    return HIDDEN_TOKENS.has(addr);
  }
  const addr = normalizeAddress(input.token ?? input.address);
  if (addr && (isOfficialToken(addr) || UNPINNED_ALLOWED_TOKENS.has(addr))) return false;
  if (addr && HIDDEN_TOKENS.has(addr)) return true;

  const normName = (input.name ?? "").trim().replace(/^\$/, "").toLowerCase();
  const normSymbol = (input.symbol ?? "").trim().replace(/^\$/, "").toLowerCase();
  return normName === "inktus" || normSymbol === "inktus" || normName.includes("inktus");
}
