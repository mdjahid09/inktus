/**
 * Address-keyed token verification & flagging registry.
 *
 * IMPORTANT: Always key entries strictly by lowercase token contract address (`0x...`).
 * Never match by token name or symbol.
 */

/** Verified official tokens — display a purple `✓ Official` pill badge. */
export const OFFICIAL_TOKENS = new Set<string>([
  // Add the official $INKTUS token contract address (lowercase) here after launch.
]);

/** Flagged unofficial / community-impersonator tokens — display an amber/red `Unofficial` warning badge. */
export const UNOFFICIAL_TOKENS = new Set<string>([
  // "inktus" ($INKTUS) launched by 0x46d3E3a1A14C404d0078a485a460385bEe204c81 with 5% creator tax
  "0xa1358dae45bca269dbbb152b1e003d646bab0eac",
]);

/** Optional set of token contract addresses (lowercase) hidden from Explore and Trending lists. */
export const HIDDEN_TOKENS = new Set<string>([
  // Add lowercase token contract addresses here to hide them from Explore & Trending.
]);

export type TokenBadgeStatus = "official" | "unofficial" | null;

function normalizeAddress(address: string | undefined | null): string {
  return address ? address.trim().toLowerCase() : "";
}

/** Resolve badge status strictly by contract address (never by name or symbol). */
export function getTokenBadgeStatus(address: string | undefined | null): TokenBadgeStatus {
  const key = normalizeAddress(address);
  if (!key) return null;
  if (OFFICIAL_TOKENS.has(key)) return "official";
  if (UNOFFICIAL_TOKENS.has(key)) return "unofficial";
  return null;
}

export function isOfficialToken(address: string | undefined | null): boolean {
  return OFFICIAL_TOKENS.has(normalizeAddress(address));
}

export function isUnofficialToken(address: string | undefined | null): boolean {
  return UNOFFICIAL_TOKENS.has(normalizeAddress(address));
}

export function isHiddenToken(address: string | undefined | null): boolean {
  return HIDDEN_TOKENS.has(normalizeAddress(address));
}
