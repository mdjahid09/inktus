// Synced from contracts-v4/deployments/ink-sepolia.json
export const inkSepoliaV4Deployment = {
  "network": "ink-sepolia",
  "chainId": 763373,
  "rpcUrl": "https://rpc-gel-sepolia.inkonchain.com",
  "fallbackRpcUrl": "https://rpc-qnd-sepolia.inkonchain.com",
  "explorerUrl": "https://explorer-sepolia.inkonchain.com",
  "deployBlock": 68792154,
  "deployer": "0xE9a4432e0fa82F78e4bCa857278f2B33Ac1DA226",
  "owner": "0xE9a4432e0fa82F78e4bCa857278f2B33Ac1DA226",
  "ownershipNote": "Testnet EOA deployer owns InktusTaxHook, InktusFactory, and MockXStock. Transfer ownership to a Safe multisig before mainnet.",
  "platformFeeRecipient": "0xE9a4432e0fa82F78e4bCa857278f2B33Ac1DA226",
  "defaults": {
    "launchFeeWei": "0",
    "defaultLpFee": 0,
    "defaultTickSpacing": 60,
    "maxTaxBps": 500,
    "platformShareBps": 2000
  },
  "external": {
    "source": "Calamari Uniswap v4 (docs.calamari.trade)",
    "poolManager": "0xE15Fc756f0405c2fCCF65c9AC87819FDc07180b6",
    "positionManager": "0x85840757CCb4C4f6b05374E2A69E1133EAE76D03",
    "universalRouter": "0xed5082A8f5778641CFE044C2c0e1c2663f08a628",
    "quoter": "0x3f69eac097eE7fF8977BC79Bb4638b1B33964B1a",
    "stateView": "0xD2787Bcef5A3028b2846581513FD6F0249A95f5d",
    "permit2": "0x000000000022D473030F116dDEE9F6B43aC78BA3",
    "weth9": "0x4200000000000000000000000000000000000006",
    "create2Deployer": "0x4e59b44847b379578588920cA78FbF26c0B4956C"
  },
  "contracts": {
    "InktusTaxHook": {
      "address": "0xB102a41463c09B53Cc26842FEc3ef1142e3200cC",
      "verified": true,
      "txHash": "0x67aaae51a32341f247c84a47d7884ac6d8ee23a93e3637540389a318a309eb5a",
      "abi": "contracts-v4/deployments/abi/InktusTaxHook.json"
    },
    "InktusFactory": {
      "address": "0xC47c93f83F1999D1CC468903F08Af9ce0Ec08334",
      "verified": true,
      "txHash": "0x37b94b662a045ed4a33107aa338999eac0a4b64c8aad8ff429d7c4431a4f6847",
      "abi": "contracts-v4/deployments/abi/InktusFactory.json"
    },
    "InktusSwapRouter": {
      "address": "0xc9FD381Aa7a0c8cb76Cc3ea7821Cf75199e662D0",
      "verified": true,
      "txHash": "0xb12a5db1e43488a3c0bc8742d38266c65449b21e3831ca19807b64591606e697",
      "abi": "contracts-v4/deployments/abi/InktusSwapRouter.json"
    },
    "MockXStock": {
      "symbol": "wNVDAx",
      "address": "0xe0e7a496423f3EDa0978052b5dc760f2E8c7E858",
      "verified": true,
      "txHash": "0x44795b2b52a1b15d1417ee964bdbae28b97473663cd7f4f3eeff7f4cffb98359",
      "abi": "contracts-v4/deployments/abi/MockXStock.json"
    },
    "InktusToken": {
      "abi": "contracts-v4/deployments/abi/InktusToken.json"
    }
  },
  "allowedQuoteCurrencies": [
    {
      "symbol": "ETH",
      "address": "0x0000000000000000000000000000000000000000"
    },
    {
      "symbol": "wNVDAx",
      "address": "0xe0e7a496423f3EDa0978052b5dc760f2E8c7E858"
    }
  ],
  "smokeTest": {
    "block": 68793245,
    "ethPair": {
      "token": "0x3f3d127975dB4A0c388c8134B89367C7f8aA304a",
      "symbol": "ISMKE",
      "taxBps": 300,
      "launchTx": "0x140bddf7a3c0b293fb58e98b8c34120e8cba3160bac3f22fb38012eb065a698b",
      "buyTx": "0xeb35b1797a52af4f047e4d457221c219bb7d23e556dcd99d419cdf99fc7b72bd",
      "sellTx": "0x7dd5ca8da3f801e7bd0dab794f7c915703dbba2dbfb93d4281aa826fc58ec8bb",
      "claimFeesTx": "0x586e330ddba0268ec98888db7b772cda9a3ac07b124044356a761cc6f332f0ba",
      "claimedWei": "89128191140490"
    },
    "wNVDAxPair": {
      "token": "0x0eA6DaAe59037d1054DE027D40EEd8Fad044243E",
      "symbol": "ISMKN",
      "taxBps": 500,
      "launchTx": "0x9e944319d832e1e27ca26a7f27739559cc6aa8a0fbc0605478310c274af8175d",
      "buyTx": "0xbad9ef5d4870da8f230449b02c0bb42c8ddb17ee835484bc08b727ccbf31c3f3",
      "claimFeesTx": "0xf7456ab3cda64a649adc33426186fc1ae1cf6f6faa81f7fbe374fa4e71fba722",
      "claimedWei": "500000000000000000"
    }
  }
} as const;
