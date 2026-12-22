/**
 * Address-keyed official token registry.
 *
 * IMPORTANT: Always key entries strictly by lowercase token contract address (`0x...`).
 * Never match by token name or symbol.
 */
export const OFFICIAL_TOKENS = new Set<string>([
  // Official $INKTUS on Ink Mainnet (57073): 0x8d71dC88f9766552AcED6f41bB9b81b84c2c011E
  "0x8d71dc88f9766552aced6f41bb9b81b84c2c011e",
]);

/** Returns true strictly when `address.toLowerCase()` is present in `OFFICIAL_TOKENS`. */
export function isOfficialToken(address: string | undefined | null): boolean {
  if (!address) return false;
  return OFFICIAL_TOKENS.has(address.trim().toLowerCase());
}
