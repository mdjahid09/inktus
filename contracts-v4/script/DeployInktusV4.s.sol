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

/// @notice Deploys the Inktus Direct Uniswap v4 stack on Ink Sepolia (or any EVM chain).
///         Defaults to Calamari's verified Uniswap v4 PoolManager on Ink Sepolia (763373) and Ink Mainnet (57073),
///         or deploys a self-contained PoolManager if POOL_MANAGER is explicitly unset on another chain.
///
/// Env:
///   PRIVATE_KEY             (required) deployer key (initial owner; transfer to multisig before mainnet)
///   PLATFORM_FEE_RECIPIENT  (optional) defaults to deployer
///   POOL_MANAGER            (optional) overrides network default PoolManager
///   LAUNCH_FEE              (optional, wei) default 0
///   DEFAULT_LP_FEE          (optional, hundredths of a bip) default 0
///   DEFAULT_TICK_SPACING    (optional) default 60
///   DEPLOY_MOCK_XSTOCK      (optional, bool) if true, deploys mock wNVDAx, allowlists it, and mints 10,000 to deployer
///   EXTRA_QUOTE_TOKEN       (optional) additional ERC-20 quote address to allowlist
contract DeployInktusV4 is Script {
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address internal constant INK_SEPOLIA_CALAMARI_PM = 0xE15Fc756f0405c2fCCF65c9AC87819FDc07180b6;
    address internal constant INK_MAINNET_CALAMARI_PM = 0x6E4723A612831AfB9f5B2a5aE22723c37aAB9560;

    function run()
        external
        returns (InktusTaxHook hook, InktusFactory factory, InktusSwapRouter router, MockXStock mockXStock)
    {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        address platformRecipient = vm.envOr("PLATFORM_FEE_RECIPIENT", deployer);
        uint256 launchFee = vm.envOr("LAUNCH_FEE", uint256(0));
        uint24 lpFee = uint24(vm.envOr("DEFAULT_LP_FEE", uint256(0)));
        int24 tickSpacing = int24(int256(vm.envOr("DEFAULT_TICK_SPACING", uint256(60))));
        bool deployMockXStock = vm.envOr("DEPLOY_MOCK_XSTOCK", false);
        address extraQuote = vm.envOr("EXTRA_QUOTE_TOKEN", address(0));

        address defaultPm = block.chainid == 763373
            ? INK_SEPOLIA_CALAMARI_PM
            : (block.chainid == 57073 ? INK_MAINNET_CALAMARI_PM : address(0));
        address poolManager = vm.envOr("POOL_MANAGER", defaultPm);

        vm.startBroadcast(pk);

        if (poolManager == address(0)) {
            poolManager = address(new PoolManager(deployer));
            console2.log("Deployed fresh PoolManager:", poolManager);
        }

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

        if (extraQuote != address(0)) {
            factory.setAllowedQuoteCurrency(Currency.wrap(extraQuote), true);
        }

        vm.stopBroadcast();

        console2.log("Chain ID:               ", block.chainid);
        console2.log("Deployer / owner:       ", deployer);
        console2.log("Platform fee recipient: ", platformRecipient);
        console2.log("PoolManager:            ", poolManager);
        console2.log("InktusTaxHook:          ", address(hook));
        console2.log("InktusFactory:          ", address(factory));
        console2.log("InktusSwapRouter:       ", address(router));
        if (address(mockXStock) != address(0)) {
            console2.log("Mock wNVDAx:            ", address(mockXStock));
        }
        console2.log("Deploy block:           ", block.number);
    }
}
