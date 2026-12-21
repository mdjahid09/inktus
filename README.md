# Ink Launchpad

A token launchpad for **Ink** (an OP Stack L2). Tokens trade on a virtual constant-product bonding curve until enough ETH is raised. Then they graduate and their liquidity moves to a DEX through a pluggable migrator.

```
packages/contracts/   Foundry · Solidity 0.8.24 · OpenZeppelin v5   (38 tests incl. fuzz)
apps/web/             Next.js 15 (App Router) · Tailwind v4 · wagmi v2 · viem · RainbowKit
```

| Network | Chain ID | RPC | Explorer |
|---|---|---|---|
| Ink Sepolia (default) | `763373` | https://rpc-gel-sepolia.inkonchain.com | https://explorer-sepolia.inkonchain.com |
| Ink Mainnet | `57073` | https://rpc-gel.inkonchain.com | https://explorer.inkonchain.com |

## Curve parameters

- Fixed supply of 1B tokens: 800M are sold on the curve and up to 200M are reserved for DEX liquidity.
- The virtual ETH reserve is 1.5 ETH. The virtual token reserve is `800M · (1.5 + T) / T`, so selling exactly 800M tokens raises exactly `T` ETH.
- A 1% trade fee and a 0.001 ETH creation fee go to `FEE_RECIPIENT`.
- Graduation threshold `T`: **0.5 ETH** on Sepolia by default, **10 ETH** on mainnet.
- At graduation, trading locks. The buy that crosses `T` is capped and the excess ETH is refunded. The raised ETH and the reserve tokens go to `ILiquidityMigrator`. The DEX opens at the final curve price, and any reserve tokens not needed for that are burned.
- Selling doesn't need an `approve`, because the launchpad is an implicit spender of every `LaunchpadToken`.
- Before graduation, transfers *into* the future pool are blocked, so nobody can seed the pool early.

---

## 0. Prerequisites

- **Foundry**: on macOS/Linux run `curl -L https://foundry.paradigm.xyz | bash && foundryup`. On Windows, download `foundry_stable_win32_amd64.zip` from the Foundry GitHub releases and put it on `PATH`.
- **Node.js 18.18+** and npm.
- `make`: optional. Windows equivalents are shown below.

```bash
npm install                      # repo root: installs OpenZeppelin (for Foundry) + web deps
cd packages/contracts
forge test -vvv                  # or: make test
```

## 1. Fund a wallet on Ink Sepolia

```bash
cast wallet new                  # creates a fresh deployer key; save the private key
```

1. Get testnet ETH from the official Ink faucet at https://inkonchain.com/faucet. Paste your address and pick **Ink Sepolia**.
2. Another option: get Ethereum Sepolia ETH from any Sepolia faucet, then bridge it to Ink Sepolia at https://superbridge.app/ink-sepolia.
3. Check the balance:

```bash
cast balance <YOUR_ADDRESS> --ether --rpc-url https://rpc-gel-sepolia.inkonchain.com
```

## 2. Deploy and verify on Blockscout

```bash
cd packages/contracts
cp .env.example .env             # set PRIVATE_KEY=0x... and FEE_RECIPIENT=0x...
make deploy-sepolia
```

`deploy-sepolia` runs the following. Use it directly on Windows, after setting `PRIVATE_KEY` and `FEE_RECIPIENT` as environment variables or in `.env`:

```bash
forge script script/DeployInkLaunchpad.s.sol:DeployInkLaunchpad \
  --rpc-url https://rpc-gel-sepolia.inkonchain.com --broadcast \
  --verify --verifier blockscout --verifier-url https://explorer-sepolia.inkonchain.com/api/
```

The script deploys `VaultMigrator` and then `InkLaunchpad`, and connects them. Its output includes the **InkLaunchpad address** and the **deploy block**.

Optional `.env` overrides, all in wei: `CREATION_FEE`, `VIRTUAL_ETH_RESERVE`, `GRADUATION_THRESHOLD`.

To re-verify a contract later:

```bash
make verify-sepolia ADDRESS=0x... CONTRACT=src/InkLaunchpad.sol:InkLaunchpad
```

For mainnet, use `make deploy-mainnet`. That deploy also starts with the `VaultMigrator`. Once it's done, deploy `UniswapV2Migrator(launchpad, factory, WETH, pairInitCodeHash)` for the Uniswap-V2-style DEX you want on Ink. Then call `setMigrator(address)` from the owner account.

> [!WARNING]
> `UniswapV2Migrator` compiles but has **no tests**, and it hasn't been tried against a live DEX. Test it with that DEX's real factory, WETH and pair init code hash (on a fork or on testnet) before using it on mainnet.

To export ABIs to the web app after changing the contracts:

```bash
make export-abi                  # or: forge build && node script/export-abi.mjs
```

This writes `apps/web/src/contracts/*.json` and typed `*Abi.ts` files.

## 3. Configure the web app

Create `apps/web/.env.local`:

```bash
NEXT_PUBLIC_LAUNCHPAD_ADDRESS_763373=0xYourInkLaunchpadAddress
NEXT_PUBLIC_DEPLOY_BLOCK_763373=12345678        # from the deploy output (speeds up log scans)
NEXT_PUBLIC_DEFAULT_CHAIN_ID=763373
NEXT_PUBLIC_WC_PROJECT_ID=your_reown_project_id # https://cloud.reown.com (needed for WalletConnect)
# NEXT_PUBLIC_LAUNCHPAD_ADDRESS_57073=0x...     # mainnet, once deployed
# NEXT_PUBLIC_DEPLOY_BLOCK_57073=...
```

## 4. Run locally

```bash
npm run dev --workspace @ink-launchpad/web     # http://localhost:3000
# production:
npm run build --workspace @ink-launchpad/web && npm run start --workspace @ink-launchpad/web
```

Pages:
- `/`: discovery grid with live price, market cap and curve progress, plus search and sorting by Newest, Trending (24h volume) or Near Graduation.
- `/launch`: create a token with name, ticker, description, image URL or upload, socials and an optional initial buy. Metadata is stored onchain as a `data:` URI.
- `/token/[address]`: candle chart and recent trades built from `Trade` logs, and a buy/sell panel with live quotes, 0.5/1/3% slippage and ETH presets.

## Local chain (optional)

```bash
cd packages/contracts
make anvil            # terminal 1: 1s blocks like Ink
make deploy-local     # terminal 2
```

> [!NOTE]
> The web app only knows Ink Sepolia and Ink Mainnet. To use anvil from the UI, add a local chain to `apps/web/src/lib/chains.ts`.

## Security notes

- Every state-changing entry point uses `ReentrancyGuard` and checks-effects-interactions. All rounding favours the pool, so `k` never decreases. The contract's solvency is fuzz-tested.
- If migration fails, the graduating buy still goes through. Funds stay in the launchpad and the owner can call `retryMigration`.
- Admin rights are limited to fees (trade fee capped at 5%), the fee recipient, the migrator, and curve parameters for *new* tokens only.
- The contracts haven't been audited. Get an audit before putting significant value on mainnet.
