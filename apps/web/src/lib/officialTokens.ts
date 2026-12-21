/**
 * Address-keyed official token registry.
 *
 * IMPORTANT: Always key entries strictly by lowercase token contract address (`0x...`).
 * Never match by token name or symbol.
 */
export const OFFICIAL_TOKENS = new Set<string>([
  // Add verified official token contract addresses (lowercase) here after launch.
]);

/** Returns true strictly when `address.toLowerCase()` is present in `OFFICIAL_TOKENS`. */
export function isOfficialToken(address: string | undefined | null): boolean {
  if (!address) return false;
  return OFFICIAL_TOKENS.has(address.trim().toLowerCase());
}
