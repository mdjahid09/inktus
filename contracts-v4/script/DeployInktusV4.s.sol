// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {HookMiner} from "@uniswap/v4-periphery/test/shared/HookMiner.sol";

import {InktusTaxHook} from "../src/InktusTaxHook.sol";
import {InktusFactory} from "../src/InktusFactory.sol";
import {InktusSwapRouter} from "../src/InktusSwapRouter.sol";
import {MockXStock} from "../src/mocks/MockXStock.sol";

/// @notice Deploys the Inktus Direct Uniswap v4 stack on Ink Mainnet (57073), Ink Sepolia (763373), or any EVM chain.
///         Defaults to Official Uniswap v4 PoolManager on Ink Mainnet (57073), Calamari's verified v4 PoolManager
///         on Ink Sepolia (763373), or deploys a self-contained PoolManager on local/other chains.
///
/// Env:
///   PRIVATE_KEY              (required) deployer key
///   INITIAL_OWNER            (optional) final owner for InktusTaxHook & InktusFactory;
///                                       defaults to 0xd1835875230ccf6144564CAcf45986d61fc4Cd7e on Ink Mainnet, deployer elsewhere
///   PLATFORM_FEE_RECIPIENT   (optional) defaults to INITIAL_OWNER
///   POOL_MANAGER             (optional) overrides network default PoolManager
///   LAUNCH_FEE               (optional, wei) default 0
///   DEFAULT_LP_FEE           (optional, hundredths of a bip) default 0
///   DEFAULT_TICK_SPACING     (optional) default 60
///   DEPLOY_MOCK_XSTOCK       (optional, bool) default false; strictly forbidden on Ink Mainnet (57073)
///   ALLOWLIST_MAINNET_QUOTES (optional, bool) default true on Ink Mainnet (57073); allowlists all 10 verified ERC-20 pairs
///   EXTRA_QUOTE_TOKEN        (optional) single additional ERC-20 quote address to allowlist
///   EXTRA_QUOTE_TOKENS       (optional) comma-separated additional ERC-20 quote addresses to allowlist
contract DeployInktusV4 is Script {
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address internal constant INK_SEPOLIA_CALAMARI_PM = 0xE15Fc756f0405c2fCCF65c9AC87819FDc07180b6;
    address internal constant INK_MAINNET_UNISWAP_V4_PM = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32;
    address internal constant INK_MAINNET_DEFAULT_OWNER = 0xd1835875230ccf6144564CAcf45986d61fc4Cd7e;

    // Verified Ink Mainnet (57073) ERC-20 quote currencies (native ETH is allowlisted in InktusFactory constructor)
    address internal constant INK_MAINNET_USDC = 0x2D270e6886d130D724215A266106e6832161EAEd; // 6 decimals (Circle Native)
    address internal constant INK_MAINNET_USDT0 = 0x0200C29006150606B650577BBE7B6248F58470c1; // 6 decimals
    address internal constant INK_MAINNET_USDG = 0xe343167631d89B6Ffc58B88d6b7fB0228795491D; // 6 decimals
    address internal constant INK_MAINNET_WSPYX = 0xE7E553Cd128F0011777323A0b44a7b96EA1CB540; // 18 decimals (ERC-4626)
    address internal constant INK_MAINNET_WNVDAX = 0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5; // 18 decimals (ERC-4626)
    address internal constant INK_MAINNET_WTSLAX = 0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171; // 18 decimals (ERC-4626)
    address internal constant INK_MAINNET_WAAPLX = 0x943BF64D566c32A2Bcd41AC92FB63C111cC9De8f; // 18 decimals (ERC-4626)
    address internal constant INK_MAINNET_WSPCXX = 0x8e2eeD8b8B5E13Ea7BF38e50d7821d2C57309072; // 18 decimals (ERC-4626)
    address internal constant INK_MAINNET_WPLTRX = 0x4A2df09536F62341C9f946427D16414C04e21342; // 18 decimals (ERC-4626)
    address internal constant INK_MAINNET_WNFLXX = 0x7d87fD6A379714194a797c0bBB8B40c30D250856; // 18 decimals (ERC-4626)

    function run()
        external
        returns (InktusTaxHook hook, InktusFactory factory, InktusSwapRouter router, MockXStock mockXStock)
    {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        bool isInkMainnet = block.chainid == 57073;

        address defaultOwner = isInkMainnet ? INK_MAINNET_DEFAULT_OWNER : deployer;
        address finalOwner = vm.envOr("INITIAL_OWNER", defaultOwner);
        require(finalOwner != address(0), "DeployInktusV4: zero INITIAL_OWNER");

        address platformRecipient = vm.envOr("PLATFORM_FEE_RECIPIENT", finalOwner);
        require(platformRecipient != address(0), "DeployInktusV4: zero PLATFORM_FEE_RECIPIENT");

        uint256 launchFee = vm.envOr("LAUNCH_FEE", uint256(0));
        uint24 lpFee = uint24(vm.envOr("DEFAULT_LP_FEE", uint256(0)));
        int24 tickSpacing = int24(int256(vm.envOr("DEFAULT_TICK_SPACING", uint256(60))));
        bool deployMockXStock = vm.envOr("DEPLOY_MOCK_XSTOCK", false);
        require(!isInkMainnet || !deployMockXStock, "DeployInktusV4: DEPLOY_MOCK_XSTOCK must be false on mainnet");

        bool allowlistMainnetQuotes = vm.envOr("ALLOWLIST_MAINNET_QUOTES", isInkMainnet);
        address extraQuote = vm.envOr("EXTRA_QUOTE_TOKEN", address(0));
        address[] memory extraQuotes = vm.envOr("EXTRA_QUOTE_TOKENS", ",", new address[](0));

        address defaultPm = block.chainid == 763373
            ? INK_SEPOLIA_CALAMARI_PM
            : (isInkMainnet ? INK_MAINNET_UNISWAP_V4_PM : address(0));
        address poolManager = vm.envOr("POOL_MANAGER", defaultPm);

        vm.startBroadcast(pk);

        if (poolManager == address(0)) {
            poolManager = address(new PoolManager(deployer));
            console2.log("Deployed fresh PoolManager:", poolManager);
        }

        // Deploy hook & factory with deployer as temporary owner to wire setFactory + quote allowlist,
        // then transfer ownership of both contracts to `finalOwner`.
        uint160 flags = uint160(
            Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        bytes memory constructorArgs = abi.encode(IPoolManager(poolManager), deployer, platformRecipient);
        (address expectedHook, bytes32 salt) =
            HookMiner.find(CREATE2_DEPLOYER, flags, type(InktusTaxHook).creationCode, constructorArgs);

        hook = new InktusTaxHook{salt: salt}(IPoolManager(poolManager), deployer, platformRecipient);
        require(address(hook) == expectedHook, "DeployInktusV4: hook address mismatch");

        factory = new InktusFactory(
            deployer, IPoolManager(poolManager), hook, platformRecipient, launchFee, lpFee, tickSpacing
        );
        hook.setFactory(address(factory));

        router = new InktusSwapRouter(IPoolManager(poolManager));

        if (deployMockXStock) {
            mockXStock = new MockXStock("Wrapped NVDAx (Mock)", "wNVDAx", 18, deployer, 10_000 * 1e18);
            factory.setAllowedQuoteCurrency(Currency.wrap(address(mockXStock)), true);
        }

        uint256 allowlistedCount = 1; // native ETH is allowlisted in constructor
        if (allowlistMainnetQuotes) {
            address[10] memory mainnetQuotes = _mainnetQuoteTokens();
            for (uint256 i = 0; i < mainnetQuotes.length; i++) {
                address q = mainnetQuotes[i];
                require(q.code.length > 0, "DeployInktusV4: quote token has no code on target chain");
                factory.setAllowedQuoteCurrency(Currency.wrap(q), true);
                allowlistedCount++;
            }
        }

        if (extraQuote != address(0)) {
            factory.setAllowedQuoteCurrency(Currency.wrap(extraQuote), true);
            allowlistedCount++;
        }

        for (uint256 i = 0; i < extraQuotes.length; i++) {
            if (extraQuotes[i] != address(0)) {
                factory.setAllowedQuoteCurrency(Currency.wrap(extraQuotes[i]), true);
                allowlistedCount++;
            }
        }

        if (finalOwner != deployer) {
            hook.transferOwnership(finalOwner);
            factory.transferOwnership(finalOwner);
            require(hook.owner() == finalOwner && factory.owner() == finalOwner, "DeployInktusV4: ownership transfer failed");
        }

        vm.stopBroadcast();

        console2.log("Chain ID:               ", block.chainid);
        console2.log("Deployer EOA:           ", deployer);
        console2.log("Final owner (hook+fac): ", finalOwner);
        console2.log("Platform fee recipient: ", platformRecipient);
        console2.log("PoolManager:            ", poolManager);
        console2.log("InktusTaxHook:          ", address(hook));
        console2.log("InktusFactory:          ", address(factory));
        console2.log("InktusSwapRouter:       ", address(router));
        console2.log("Allowlisted quotes:     ", allowlistedCount);
        if (address(mockXStock) != address(0)) {
            console2.log("Mock wNVDAx:            ", address(mockXStock));
        }
        console2.log("Deploy block:           ", block.number);
    }

    function _mainnetQuoteTokens() internal pure returns (address[10] memory) {
        return [
            INK_MAINNET_USDC,
            INK_MAINNET_USDT0,
            INK_MAINNET_USDG,
            INK_MAINNET_WSPYX,
            INK_MAINNET_WNVDAX,
            INK_MAINNET_WTSLAX,
            INK_MAINNET_WAAPLX,
            INK_MAINNET_WSPCXX,
            INK_MAINNET_WPLTRX,
            INK_MAINNET_WNFLXX
        ];
    }
}
