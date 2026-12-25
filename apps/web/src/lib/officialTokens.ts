/** Official Inktus token ($INKTUS) on Ink Mainnet (57073). */
export const OFFICIAL_INKTUS_TOKEN_ADDRESS = "0xe1d7d1e022195Bd2A12607845530D16F2Ac3A618";

/**
 * Address-keyed official token registry.
 *
 * IMPORTANT: Always key entries strictly by lowercase token contract address (`0x...`).
 * Never match by token name or symbol.
 */
export const OFFICIAL_TOKENS = new Set<string>([
  OFFICIAL_INKTUS_TOKEN_ADDRESS.toLowerCase(),
]);

/** Returns true strictly when `address.toLowerCase()` is present in `OFFICIAL_TOKENS`. */
export function isOfficialToken(address: string | undefined | null): boolean {
  if (!address) return false;
  return OFFICIAL_TOKENS.has(address.trim().toLowerCase());
}
