import { zeroAddress, type Address } from "viem";

/**
 * Live Ink Mainnet (57073) Direct Uniswap v4 deployment.
 * Synced from `contracts-v4/deployments/ink-mainnet.json`.
 */
export const inkMainnetV4Deployment = {
  network: "ink-mainnet",
  chainId: 57073 as const,
  rpcUrl: "https://rpc-gel.inkonchain.com",
  fallbackRpcUrl: "https://rpc-qnd.inkonchain.com",
  explorerUrl: "https://explorer.inkonchain.com",
  deployBlock: 64346429,
  deployer: "0x9Be6199b0fAe7e1F235C5c411ee51f4ba125Ed58" as Address,
  owner: "0xd1835875230ccf6144564CAcf45986d61fc4Cd7e" as Address,
  platformFeeRecipient: "0xd1835875230ccf6144564CAcf45986d61fc4Cd7e" as Address,
  defaults: {
    launchFeeWei: "0",
    defaultLpFee: 0,
    defaultTickSpacing: 60,
    maxTaxBps: 500,
    platformShareBps: 2000,
  },
  external: {
    source: "Official Uniswap v4 (Ink Mainnet 57073)",
    poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32" as Address,
    positionManager: "0x1b35d13a2E2528f192637F14B05f0Dc0e7dEB566" as Address,
    universalRouter: "0x661E93cca42AfacB172121EF892830cA3b70F08d" as Address,
    quoter: "0x8928074CA1b241D8Ec02815881c1Af11E8bC5219" as Address,
    stateView: "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990" as Address,
    permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address,
    weth9: "0x4200000000000000000000000000000000000006" as Address,
    create2Deployer: "0x4e59b44847b379578588920cA78FbF26c0B4956C" as Address,
  },
  contracts: {
    InktusTaxHook: {
      address: "0xeA5e1722216a9f1c7e7F8Bf3eA38b0EE3dABc0cC" as Address,
      verified: true,
      txHash: "0xbce974601379a525f4b85fe348114cab6e4c339daeaf46656aa925cd07c736ae" as string,
      abi: "contracts-v4/deployments/abi/InktusTaxHook.json",
    },
    InktusFactory: {
      address: "0x1F02BA9e7611da960240e006CFAc4CbF9bDcd9E1" as Address,
      verified: true,
      txHash: "0xc1f59a54a37881497ec465f791c46a1f69902b9e6b4e136763bf3f58f4550824" as string,
      abi: "contracts-v4/deployments/abi/InktusFactory.json",
    },
    InktusSwapRouter: {
      address: "0x0AC13Be81EA94d197AA8Ba0886dbE5186115fF72" as Address,
      verified: true,
      txHash: "0x4b518d1821af637bccf82e904dc5d887459142b59d6261bfe50170785cc0feaa" as string,
      abi: "contracts-v4/deployments/abi/InktusSwapRouter.json",
    },
    InktusToken: {
      abi: "contracts-v4/deployments/abi/InktusToken.json",
    },
  },
  quoteTokens: {
    ETH: zeroAddress as Address,
    USDC: "0x2D270e6886d130D724215A266106e6832161EAEd" as Address,
    USDT0: "0x0200C29006150606B650577BBE7B6248F58470c1" as Address,
    USDG: "0xe343167631d89B6Ffc58B88d6b7fB0228795491D" as Address,
    wSPYx: "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540" as Address,
    wNVDAx: "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5" as Address,
    wTSLAx: "0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171" as Address,
    wAAPLx: "0x943BF64D566c32A2Bcd41AC92FB63C111cC9De8f" as Address,
    wSPCXx: "0x8e2eeD8b8B5E13Ea7BF38e50d7821d2C57309072" as Address,
    wPLTRx: "0x4A2df09536F62341C9f946427D16414C04e21342" as Address,
    wNFLXx: "0x7d87fD6A379714194a797c0bBB8B40c30D250856" as Address,
  },
} as const;

export const isInkMainnetDeployed =
  inkMainnetV4Deployment.contracts.InktusFactory.address !== zeroAddress &&
  inkMainnetV4Deployment.contracts.InktusTaxHook.address !== zeroAddress &&
  inkMainnetV4Deployment.contracts.InktusSwapRouter.address !== zeroAddress;
