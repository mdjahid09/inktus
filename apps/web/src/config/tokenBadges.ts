import { isOfficialToken, OFFICIAL_TOKENS } from "@/lib/officialTokens";

export { isOfficialToken, OFFICIAL_TOKENS };

/** Optional set of token contract addresses (lowercase) hidden from Explore and Trending lists. */
export const HIDDEN_TOKENS = new Set<string>([
  // Add lowercase token contract addresses here to hide them from Explore & Trending.
]);

export type TokenBadgeStatus = "official" | null;

function normalizeAddress(address: string | undefined | null): string {
  return address ? address.trim().toLowerCase() : "";
}

/** Resolve badge status strictly by contract address (never by name or symbol). */
export function getTokenBadgeStatus(address: string | undefined | null): TokenBadgeStatus {
  return isOfficialToken(address) ? "official" : null;
}

export function isHiddenToken(address: string | undefined | null): boolean {
  return HIDDEN_TOKENS.has(normalizeAddress(address));
}
