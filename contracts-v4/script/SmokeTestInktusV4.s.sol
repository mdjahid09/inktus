// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";

import {InktusTaxHook} from "../src/InktusTaxHook.sol";
import {InktusFactory} from "../src/InktusFactory.sol";
import {InktusSwapRouter} from "../src/InktusSwapRouter.sol";

/// @notice Live Ink Sepolia smoke test for Inktus Direct Uniswap v4:
///   1) ETH-paired launch (taxBps = 300 / 3%), small Buy (0.002 ETH), small Sell (50%), claimFees(ETH).
///   2) Mock wNVDAx-paired launch (taxBps = 500 / 5%), small Buy (10 wNVDAx), claimFees(wNVDAx).
contract SmokeTestInktusV4 is Script {
    address internal constant HOOK = 0xB102a41463c09B53Cc26842FEc3ef1142e3200cC;
    address internal constant FACTORY = 0xC47c93f83F1999D1CC468903F08Af9ce0Ec08334;
    address internal constant ROUTER = 0xc9FD381Aa7a0c8cb76Cc3ea7821Cf75199e662D0;
    address internal constant MOCK_WNVDAX = 0xe0e7a496423f3EDa0978052b5dc760f2E8c7E858;

    int24 internal constant INITIAL_TICK = -207240;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address trader = vm.addr(pk);

        InktusTaxHook hook = InktusTaxHook(HOOK);
        InktusFactory factory = InktusFactory(FACTORY);
        InktusSwapRouter router = InktusSwapRouter(ROUTER);

        vm.startBroadcast(pk);

        // =====================================================================
        // 1) ETH Pair Smoke Test (taxBps = 300 / 3%)
        // =====================================================================
        (address ethToken, PoolId ethPoolId,) = factory.launchToken(
            InktusFactory.LaunchParams({
                name: "Inktus Smoke ETH",
                symbol: "ISMKE",
                metadataURI: "data:application/json;base64,eyJkZXNjcmlwdGlvbiI6Iklua3R1cyB2NCBsaXZlIEVUSCBzbW9rZSB0ZXN0In0=",
                quoteCurrency: CurrencyLibrary.ADDRESS_ZERO,
                initialTick: INITIAL_TICK,
                taxBps: 300,
                taxRecipient: trader,
                initialDevBuyAmount: 0,
                minDevBuyTokensOut: 0,
                devBuyRecipient: trader
            })
        );
        PoolKey memory ethKey = factory.getLaunchedPool(ethPoolId).poolKey;

        // Small Buy: 0.002 ETH (quote = currency0 => zeroForOne = true)
        uint256 ethTokensBought = router.swapExactIn{value: 0.002 ether}(ethKey, true, 0.002 ether, 1, trader);

        // Small Sell: 50% of bought tokens (token = currency1 => zeroForOne = false)
        uint256 sellAmt = ethTokensBought / 2;
        IERC20(ethToken).approve(ROUTER, sellAmt);
        uint256 ethBack = router.swapExactIn(ethKey, false, sellAmt, 1, trader);

        // Claim accrued ETH fees
        uint256 ethClaimed = hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);

        // =====================================================================
        // 2) Mock wNVDAx Pair Smoke Test (taxBps = 500 / 5%)
        // =====================================================================
        Currency wnvdaCurrency = Currency.wrap(MOCK_WNVDAX);
        (address xToken, PoolId xPoolId,) = factory.launchToken(
            InktusFactory.LaunchParams({
                name: "Inktus Smoke NVDA",
                symbol: "ISMKN",
                metadataURI: "data:application/json;base64,eyJkZXNjcmlwdGlvbiI6Iklua3R1cyB2NCBsaXZlIHdOVkRBeCBzbW9rZSB0ZXN0In0=",
                quoteCurrency: wnvdaCurrency,
                initialTick: INITIAL_TICK,
                taxBps: 500,
                taxRecipient: trader,
                initialDevBuyAmount: 0,
                minDevBuyTokensOut: 0,
                devBuyRecipient: trader
            })
        );
        PoolKey memory xKey = factory.getLaunchedPool(xPoolId).poolKey;
        bool xQuoteIs0 = (xKey.currency0 == wnvdaCurrency);

        // Small Buy: 10 wNVDAx
        IERC20(MOCK_WNVDAX).approve(ROUTER, 10 ether);
        uint256 xTokensBought = router.swapExactIn(xKey, xQuoteIs0, 10 ether, 1, trader);

        // Claim accrued wNVDAx fees
        uint256 xFeesClaimed = hook.claimFees(wnvdaCurrency);

        vm.stopBroadcast();

        console2.log("=== ETH SMOKE TEST ===");
        console2.log("ETH Test Token:   ", ethToken);
        console2.log("ETH Tokens Bought:", ethTokensBought);
        console2.log("ETH Back On Sell: ", ethBack);
        console2.log("ETH Fees Claimed: ", ethClaimed);

        console2.log("=== wNVDAx SMOKE TEST ===");
        console2.log("wNVDAx Test Token:", xToken);
        console2.log("wNVDAx quoteIs0:  ", xQuoteIs0);
        console2.log("wNVDAx Tok Bought:", xTokensBought);
        console2.log("wNVDAx Claimed:   ", xFeesClaimed);
    }
}
