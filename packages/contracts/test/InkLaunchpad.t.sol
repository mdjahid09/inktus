// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {InkLaunchpad} from "../src/InkLaunchpad.sol";
import {LaunchpadToken} from "../src/LaunchpadToken.sol";
import {VaultMigrator} from "../src/migrators/VaultMigrator.sol";
import {ILiquidityMigrator} from "../src/interfaces/ILiquidityMigrator.sol";
import {ReentrantAttacker, RejectingReceiver, RevertingMigrator} from "./mocks/Mocks.sol";

contract InkLaunchpadTest is Test {
    InkLaunchpad internal launchpad;
    VaultMigrator internal vault;

    address internal owner = makeAddr("owner");
    address internal feeRecipient = makeAddr("feeRecipient");
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant CREATION_FEE = 0.001 ether;
    uint256 internal constant VIRTUAL_ETH = 1.5 ether;
    uint256 internal constant THRESHOLD = 10 ether;
    uint256 internal constant CURVE_SUPPLY = 800_000_000e18;
    uint256 internal constant LIQ_SUPPLY = 200_000_000e18;
    uint256 internal constant TOTAL_SUPPLY = 1_000_000_000e18;

    event TokenCreated(
        address indexed token, address indexed creator, string name, string symbol, string metadataURI, uint256 timestamp
    );
    event Trade(
        address indexed token,
        address indexed trader,
        bool isBuy,
        uint256 ethAmount,
        uint256 tokenAmount,
        uint256 newPrice,
        uint256 timestamp
    );
    event TokenGraduated(address indexed token, uint256 ethLiquidity, uint256 tokenLiquidity);

    function setUp() public {
        vault = new VaultMigrator(owner);
        launchpad = new InkLaunchpad(owner, feeRecipient, vault, CREATION_FEE, VIRTUAL_ETH, THRESHOLD);
        vm.prank(owner);
        vault.setLaunchpad(address(launchpad));

        vm.deal(creator, 100 ether);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    function _create() internal returns (address token) {
        vm.prank(creator);
        token = launchpad.createToken{value: CREATION_FEE}("Ink Cat", "ICAT", "data:application/json;base64,e30=");
    }

    function _curve(address token) internal view returns (InkLaunchpad.Curve memory) {
        return launchpad.getCurve(token);
    }

    /// Independent reference implementation of the buy math.
    function _refBuy(address token, uint256 ethIn) internal view returns (uint256 tokensOut, uint256 fee) {
        InkLaunchpad.Curve memory c = _curve(token);
        fee = ethIn * 100 / 10_000;
        uint256 net = ethIn - fee;
        uint256 k = c.virtualEth * c.virtualToken;
        uint256 newX = c.virtualEth + net;
        uint256 newY = k / newX + (k % newX == 0 ? 0 : 1);
        tokensOut = c.virtualToken - newY;
    }

    function _refSell(address token, uint256 tokensIn) internal view returns (uint256 ethOut, uint256 fee) {
        InkLaunchpad.Curve memory c = _curve(token);
        uint256 k = c.virtualEth * c.virtualToken;
        uint256 newY = c.virtualToken + tokensIn;
        uint256 newX = k / newY + (k % newY == 0 ? 0 : 1);
        uint256 gross = c.virtualEth - newX;
        fee = gross * 100 / 10_000;
        ethOut = gross - fee;
    }

    function _buy(address who, address token, uint256 ethIn) internal returns (uint256) {
        vm.prank(who);
        return launchpad.buy{value: ethIn}(token, 0);
    }

    function _assertCurveInvariants(address token) internal view {
        InkLaunchpad.Curve memory c = _curve(token);
        assertEq(c.realEth, c.virtualEth - VIRTUAL_ETH, "realEth tracks virtual delta");
        uint256 y0 = Math.mulDiv(CURVE_SUPPLY, VIRTUAL_ETH + THRESHOLD, THRESHOLD);
        assertEq(c.realTokens, CURVE_SUPPLY - (y0 - c.virtualToken), "realTokens tracks virtual delta");
        assertGe(c.virtualEth * c.virtualToken, VIRTUAL_ETH * y0, "k never decreases");
    }

    // ------------------------------------------------------------------
    // Creation
    // ------------------------------------------------------------------

    function test_CreateToken_InitialState() public {
        uint256 feeBefore = feeRecipient.balance;

        vm.expectEmit(false, true, false, true, address(launchpad));
        emit TokenCreated(address(0), creator, "Ink Cat", "ICAT", "data:application/json;base64,e30=", block.timestamp);
        address token = _create();

        LaunchpadToken t = LaunchpadToken(token);
        assertEq(t.name(), "Ink Cat");
        assertEq(t.symbol(), "ICAT");
        assertEq(t.metadataURI(), "data:application/json;base64,e30=");
        assertEq(t.totalSupply(), TOTAL_SUPPLY);
        assertEq(t.balanceOf(address(launchpad)), TOTAL_SUPPLY);
        assertEq(t.creator(), creator);
        assertEq(t.launchpad(), address(launchpad));
        assertEq(t.pool(), address(vault));

        InkLaunchpad.Curve memory c = _curve(token);
        assertEq(c.creator, creator);
        assertEq(c.virtualEth, VIRTUAL_ETH);
        assertEq(c.virtualToken, 920_000_000e18, "y0 = 800M * 11.5 / 10");
        assertEq(c.realEth, 0);
        assertEq(c.realTokens, CURVE_SUPPLY);
        assertEq(c.graduationThreshold, THRESHOLD);
        assertFalse(c.graduated);

        assertEq(feeRecipient.balance - feeBefore, CREATION_FEE);
        assertEq(launchpad.allTokensLength(), 1);
        assertEq(launchpad.allTokens(0), token);
        assertEq(launchpad.progressBps(token), 0);
    }

    function test_CreateToken_RevertsOnLowFee() public {
        vm.prank(creator);
        vm.expectRevert(InkLaunchpad.InsufficientCreationFee.selector);
        launchpad.createToken{value: CREATION_FEE - 1}("A", "A", "");
    }

    function test_CreateToken_RevertsOnInvalidParams() public {
        vm.startPrank(creator);
        vm.expectRevert(InkLaunchpad.InvalidParams.selector);
        launchpad.createToken{value: CREATION_FEE}("", "A", "");
        vm.expectRevert(InkLaunchpad.InvalidParams.selector);
        launchpad.createToken{value: CREATION_FEE}("A", "", "");
        vm.expectRevert(InkLaunchpad.InvalidParams.selector);
        launchpad.createToken{value: CREATION_FEE}("A", "SEVENTEEN_CHARSSS", "");
        vm.stopPrank();
    }

    function test_CreateToken_WithDevBuy() public {
        uint256 devBuy = 0.5 ether;
        vm.prank(creator);
        address token = launchpad.createToken{value: CREATION_FEE + devBuy}("Dev", "DEV", "");

        // Reference on a fresh curve
        uint256 fee = devBuy / 100;
        uint256 net = devBuy - fee;
        uint256 y0 = 920_000_000e18;
        uint256 newY = Math.mulDiv(VIRTUAL_ETH, y0, VIRTUAL_ETH + net, Math.Rounding.Ceil);
        assertEq(LaunchpadToken(token).balanceOf(creator), y0 - newY);
        assertEq(_curve(token).realEth, net);
        assertEq(feeRecipient.balance, CREATION_FEE + fee);
        _assertCurveInvariants(token);
    }

    function test_CreateManyTokens_PredictionHolds() public {
        for (uint256 i; i < 5; ++i) {
            address token = _create();
            assertEq(LaunchpadToken(token).pool(), address(vault));
        }
        address[] memory list = launchpad.getTokens(0, 10);
        assertEq(list.length, 5);
        assertEq(list[0], launchpad.allTokens(4), "newest first");
        InkLaunchpad.TokenInfo[] memory infos = launchpad.getTokenInfos(1, 2);
        assertEq(infos.length, 2);
        assertEq(infos[0].token, launchpad.allTokens(3));
        assertEq(infos[0].symbol, "ICAT");
    }

    // ------------------------------------------------------------------
    // Buy / sell math
    // ------------------------------------------------------------------

    function test_Buy_MatchesReferenceAndQuote() public {
        address token = _create();
        uint256 ethIn = 1 ether;
        (uint256 refOut, uint256 refFee) = _refBuy(token, ethIn);
        (uint256 qOut, uint256 qFee, uint256 qRefund) = launchpad.getBuyQuote(token, ethIn);
        assertEq(qOut, refOut);
        assertEq(qFee, refFee);
        assertEq(qRefund, 0);

        uint256 feeBefore = feeRecipient.balance;
        uint256 out = _buy(alice, token, ethIn);
        assertEq(out, refOut);
        assertEq(LaunchpadToken(token).balanceOf(alice), refOut);
        assertEq(feeRecipient.balance - feeBefore, 0.01 ether, "1% fee");
        assertEq(_curve(token).realEth, 0.99 ether);
        assertEq(address(launchpad).balance, 0.99 ether);
        _assertCurveInvariants(token);
    }

    function test_Buy_EmitsTrade() public {
        address token = _create();
        (uint256 refOut,) = _refBuy(token, 1 ether);
        uint256 x = VIRTUAL_ETH + 0.99 ether;
        uint256 y = 920_000_000e18 - refOut;
        vm.expectEmit(true, true, false, true, address(launchpad));
        emit Trade(token, alice, true, 1 ether, refOut, Math.mulDiv(x, 1e18, y), block.timestamp);
        _buy(alice, token, 1 ether);
    }

    function test_Sell_MatchesReferenceAndQuote_NoApprovalNeeded() public {
        address token = _create();
        uint256 bought = _buy(alice, token, 2 ether);
        uint256 sellAmt = bought / 3;

        (uint256 refOut, uint256 refFee) = _refSell(token, sellAmt);
        (uint256 qOut, uint256 qFee) = launchpad.getSellQuote(token, sellAmt);
        assertEq(qOut, refOut);
        assertEq(qFee, refFee);

        uint256 aliceBefore = alice.balance;
        uint256 feeBefore = feeRecipient.balance;
        vm.prank(alice); // note: no approve() call
        uint256 out = launchpad.sell(token, sellAmt, refOut);
        assertEq(out, refOut);
        assertEq(alice.balance - aliceBefore, refOut);
        assertEq(feeRecipient.balance - feeBefore, refFee);
        assertEq(LaunchpadToken(token).balanceOf(alice), bought - sellAmt);
        _assertCurveInvariants(token);
    }

    function test_Price_IncreasesOnBuy_DecreasesOnSell() public {
        address token = _create();
        uint256 p0 = launchpad.currentPrice(token);
        uint256 bought = _buy(alice, token, 1 ether);
        uint256 p1 = launchpad.currentPrice(token);
        assertGt(p1, p0);
        vm.prank(alice);
        launchpad.sell(token, bought / 2, 0);
        uint256 p2 = launchpad.currentPrice(token);
        assertLt(p2, p1);
        assertGt(p2, p0);
        assertEq(launchpad.marketCap(token), Math.mulDiv(p2, TOTAL_SUPPLY, 1e18));
    }

    function test_SellEverything_ReturnsCurveToStart() public {
        address token = _create();
        uint256 a = _buy(alice, token, 3 ether);
        uint256 b = _buy(bob, token, 2 ether);
        vm.prank(alice);
        launchpad.sell(token, a, 0);
        vm.prank(bob);
        launchpad.sell(token, b, 0);
        InkLaunchpad.Curve memory c = _curve(token);
        assertEq(c.realTokens, CURVE_SUPPLY);
        // Rounding favours the pool: dust may remain, never a deficit.
        assertLe(c.realEth, 10);
        assertGe(address(launchpad).balance, c.realEth);
        _assertCurveInvariants(token);
    }

    function test_Revert_ZeroAmounts() public {
        address token = _create();
        vm.prank(alice);
        vm.expectRevert(InkLaunchpad.ZeroAmount.selector);
        launchpad.buy{value: 0}(token, 0);
        vm.prank(alice);
        vm.expectRevert(InkLaunchpad.ZeroAmount.selector);
        launchpad.sell(token, 0, 0);
    }

    function test_Revert_UnknownToken() public {
        vm.prank(alice);
        vm.expectRevert(InkLaunchpad.UnknownToken.selector);
        launchpad.buy{value: 1 ether}(address(0xBEEF), 0);
    }

    function test_Revert_SellMoreThanBalance() public {
        address token = _create();
        uint256 bought = _buy(alice, token, 1 ether);
        vm.prank(alice);
        vm.expectRevert();
        launchpad.sell(token, bought + 1, 0);
    }

    // ------------------------------------------------------------------
    // Slippage
    // ------------------------------------------------------------------

    function test_Buy_SlippageReverts() public {
        address token = _create();
        (uint256 quoted,,) = launchpad.getBuyQuote(token, 1 ether);
        // Someone front-runs
        _buy(bob, token, 2 ether);
        (uint256 actual,,) = launchpad.getBuyQuote(token, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(InkLaunchpad.SlippageExceeded.selector, actual, quoted));
        launchpad.buy{value: 1 ether}(token, quoted);
    }

    function test_Sell_SlippageReverts() public {
        address token = _create();
        uint256 bought = _buy(alice, token, 1 ether);
        _buy(bob, token, 1 ether);
        (uint256 quoted,) = launchpad.getSellQuote(token, bought);
        uint256 bobBal = LaunchpadToken(token).balanceOf(bob);
        vm.prank(bob);
        launchpad.sell(token, bobBal, 0);
        (uint256 actual,) = launchpad.getSellQuote(token, bought);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(InkLaunchpad.SlippageExceeded.selector, actual, quoted));
        launchpad.sell(token, bought, quoted);
    }

    // ------------------------------------------------------------------
    // Fees
    // ------------------------------------------------------------------

    function test_FeeAccounting_AcrossTrades() public {
        address token = _create();
        uint256 expected = CREATION_FEE;
        for (uint256 i = 1; i <= 5; ++i) {
            uint256 ethIn = i * 0.1 ether;
            _buy(alice, token, ethIn);
            expected += ethIn / 100;
        }
        uint256 bal = LaunchpadToken(token).balanceOf(alice);
        (, uint256 sellFee) = launchpad.getSellQuote(token, bal);
        vm.prank(alice);
        launchpad.sell(token, bal, 0);
        expected += sellFee;
        assertEq(feeRecipient.balance, expected);
        // Contract only ever holds curve ETH.
        assertEq(address(launchpad).balance, _curve(token).realEth);
    }

    function test_SetTradeFee_AppliesAndCapped() public {
        address token = _create();
        vm.prank(owner);
        launchpad.setTradeFeeBps(250);
        (, uint256 fee,) = launchpad.getBuyQuote(token, 1 ether);
        assertEq(fee, 0.025 ether);

        vm.prank(owner);
        vm.expectRevert(InkLaunchpad.FeeTooHigh.selector);
        launchpad.setTradeFeeBps(501);
    }

    function test_FeeRecipientRejectingEth_RevertsTrade() public {
        address token = _create();
        RejectingReceiver r = new RejectingReceiver();
        vm.prank(owner);
        launchpad.setFeeRecipient(address(r));
        vm.prank(alice);
        vm.expectRevert(InkLaunchpad.EthTransferFailed.selector);
        launchpad.buy{value: 1 ether}(token, 0);
    }

    // ------------------------------------------------------------------
    // Graduation
    // ------------------------------------------------------------------

    function test_Graduation_OvershootRefundsAndMigrates() public {
        address token = _create();
        uint256 aliceBefore = alice.balance;
        uint256 feeBefore = feeRecipient.balance;

        // ethLiquidity = 10 ETH, tokenLiquidity = 10 * 120M / 11.5
        uint256 expectedTokenLiq = Math.mulDiv(THRESHOLD, 120_000_000e18, VIRTUAL_ETH + THRESHOLD);
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit TokenGraduated(token, THRESHOLD, expectedTokenLiq);
        uint256 out = _buy(alice, token, 20 ether);

        assertEq(out, CURVE_SUPPLY, "buyer gets all remaining curve tokens");
        uint256 fee = Math.mulDiv(THRESHOLD, 100, 9_900, Math.Rounding.Ceil);
        assertEq(feeRecipient.balance - feeBefore, fee);
        assertEq(aliceBefore - alice.balance, THRESHOLD + fee, "excess refunded");

        InkLaunchpad.Curve memory c = _curve(token);
        assertTrue(c.graduated);
        assertTrue(c.migrated);
        assertEq(c.pool, address(vault));
        assertEq(c.realEth, 0);
        assertEq(c.realTokens, 0);
        assertEq(launchpad.progressBps(token), 10_000);

        (uint256 vEth, uint256 vTok, bool released) = vault.positions(token);
        assertEq(vEth, THRESHOLD);
        assertEq(vTok, expectedTokenLiq);
        assertFalse(released);
        assertEq(address(vault).balance, THRESHOLD);
        assertEq(address(launchpad).balance, 0);

        LaunchpadToken t = LaunchpadToken(token);
        assertTrue(t.graduated());
        assertEq(t.balanceOf(address(launchpad)), 0);
        assertEq(t.totalSupply(), CURVE_SUPPLY + expectedTokenLiq, "unused reserve burned");

        // DEX opens at (>=) final curve price
        uint256 finalCurvePrice = Math.mulDiv(c.virtualEth, 1e18, c.virtualToken);
        uint256 dexPrice = Math.mulDiv(vEth, 1e18, vTok);
        assertApproxEqRel(dexPrice, finalCurvePrice, 1e9);
    }

    function test_Graduation_LocksTrading() public {
        address token = _create();
        _buy(alice, token, 20 ether);

        vm.prank(bob);
        vm.expectRevert(InkLaunchpad.AlreadyGraduated.selector);
        launchpad.buy{value: 1 ether}(token, 0);

        vm.prank(alice);
        vm.expectRevert(InkLaunchpad.AlreadyGraduated.selector);
        launchpad.sell(token, 1e18, 0);

        vm.expectRevert(InkLaunchpad.AlreadyGraduated.selector);
        launchpad.getBuyQuote(token, 1 ether);
    }

    function test_Graduation_ViaManySmallBuys() public {
        address token = _create();
        uint256 i;
        while (!_curve(token).graduated) {
            _buy(i % 2 == 0 ? alice : bob, token, 0.75 ether);
            _assertCurveInvariantsIfActive(token);
            ++i;
        }
        LaunchpadToken t = LaunchpadToken(token);
        assertEq(t.balanceOf(alice) + t.balanceOf(bob), CURVE_SUPPLY);
        (uint256 vEth,,) = vault.positions(token);
        assertEq(vEth, THRESHOLD);
    }

    function _assertCurveInvariantsIfActive(address token) internal view {
        if (!_curve(token).graduated) _assertCurveInvariants(token);
    }

    function test_Graduation_ExactAmount() public {
        address token = _create();
        // Gross needed so that net == threshold exactly: net = ethIn - ethIn/100
        uint256 ethIn = Math.mulDiv(THRESHOLD, 10_000, 9_900, Math.Rounding.Ceil);
        (uint256 qOut,, uint256 qRefund) = launchpad.getBuyQuote(token, ethIn);
        assertEq(qOut, CURVE_SUPPLY);
        assertLe(qRefund, 1);
        _buy(alice, token, ethIn);
        assertTrue(_curve(token).graduated);
    }

    function test_Graduation_TestnetThreshold_UsesFullReserve() public {
        vm.prank(owner);
        launchpad.setCurveParams(VIRTUAL_ETH, 0.5 ether);
        address token = _create();
        InkLaunchpad.Curve memory c = _curve(token);
        assertEq(c.virtualToken, 3_200_000_000e18, "y0 = 800M * 2 / 0.5");

        _buy(alice, token, 1 ether);
        (uint256 vEth, uint256 vTok,) = vault.positions(token);
        assertEq(vEth, 0.5 ether);
        assertEq(vTok, LIQ_SUPPLY, "capped at 200M reserve");
        assertEq(LaunchpadToken(token).totalSupply(), TOTAL_SUPPLY, "nothing burned");
    }

    function test_CurveParamsOnlyAffectNewTokens() public {
        address oldToken = _create();
        vm.prank(owner);
        launchpad.setCurveParams(2 ether, 1 ether);
        address newToken = _create();
        assertEq(_curve(oldToken).graduationThreshold, THRESHOLD);
        assertEq(_curve(newToken).graduationThreshold, 1 ether);
        assertEq(_curve(newToken).virtualEth, 2 ether);
    }

    function test_PoolLockedUntilGraduation() public {
        address token = _create();
        _buy(alice, token, 1 ether);
        vm.prank(alice);
        vm.expectRevert(LaunchpadToken.PoolLockedUntilGraduation.selector);
        // forge-lint: disable-next-line(erc20-unchecked-transfer)
        LaunchpadToken(token).transfer(address(vault), 1e18);

        // Normal transfers are fine
        vm.prank(alice);
        assertTrue(LaunchpadToken(token).transfer(bob, 1e18));
        assertEq(LaunchpadToken(token).balanceOf(bob), 1e18);

        _buy(bob, token, 20 ether);
        vm.prank(alice);
        assertTrue(LaunchpadToken(token).transfer(address(vault), 1e18)); // allowed after graduation
    }

    function test_OnlyLaunchpadCanMarkGraduated() public {
        address token = _create();
        vm.expectRevert(LaunchpadToken.OnlyLaunchpad.selector);
        LaunchpadToken(token).markGraduated();
    }

    function test_MigrationFailure_DoesNotBrickBuy_AndCanRetry() public {
        address token = _create();
        RevertingMigrator bad = new RevertingMigrator();
        vm.prank(owner);
        launchpad.setMigrator(bad);

        _buy(alice, token, 20 ether);
        InkLaunchpad.Curve memory c = _curve(token);
        assertTrue(c.graduated);
        assertFalse(c.migrated);
        assertEq(c.realEth, THRESHOLD);
        assertEq(address(launchpad).balance, THRESHOLD);

        vm.startPrank(owner);
        vm.expectRevert(InkLaunchpad.InsufficientLiquidity.selector);
        launchpad.retryMigration(token);
        launchpad.setMigrator(vault);
        launchpad.retryMigration(token);
        vm.stopPrank();

        c = _curve(token);
        assertTrue(c.migrated);
        (uint256 vEth,,) = vault.positions(token);
        assertEq(vEth, THRESHOLD);

        vm.prank(owner);
        vm.expectRevert(InkLaunchpad.AlreadyMigrated.selector);
        launchpad.retryMigration(token);
    }

    function test_VaultRelease() public {
        address token = _create();
        _buy(alice, token, 20 ether);
        address dex = makeAddr("dex");
        vm.prank(owner);
        vault.release(token, dex);
        assertEq(dex.balance, THRESHOLD);
        assertGt(LaunchpadToken(token).balanceOf(dex), 0);
        vm.prank(owner);
        vm.expectRevert(VaultMigrator.AlreadyReleased.selector);
        vault.release(token, dex);
    }

    function test_VaultOnlyLaunchpad() public {
        vm.expectRevert(VaultMigrator.OnlyLaunchpad.selector);
        vault.migrate(address(1), 1);
    }

    // ------------------------------------------------------------------
    // Reentrancy
    // ------------------------------------------------------------------

    function test_Reentrancy_OnSellPayout() public {
        address token = _create();
        ReentrantAttacker attacker = new ReentrantAttacker(launchpad);
        attacker.setToken(token);
        vm.deal(address(attacker), 10 ether);

        attacker.buy{value: 1 ether}(0);
        uint256 bal = LaunchpadToken(token).balanceOf(address(attacker));
        attacker.arm();
        attacker.sell(bal / 2);

        assertEq(attacker.reentryAttempts(), 1);
        assertEq(bytes4(attacker.lastBuyRevert()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(bytes4(attacker.lastSellRevert()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        _assertCurveInvariants(token);
        assertGe(address(launchpad).balance, _curve(token).realEth);
    }

    function test_Reentrancy_OnGraduationRefund() public {
        address token = _create();
        ReentrantAttacker attacker = new ReentrantAttacker(launchpad);
        attacker.setToken(token);
        vm.deal(address(attacker), 30 ether);
        attacker.arm();
        attacker.buy{value: 20 ether}(0); // refund triggers receive()

        assertEq(attacker.reentryAttempts(), 1);
        assertEq(bytes4(attacker.lastBuyRevert()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertTrue(_curve(token).graduated);
    }

    // ------------------------------------------------------------------
    // Access control
    // ------------------------------------------------------------------

    function test_AdminFunctions_OnlyOwner() public {
        bytes memory err = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice);
        vm.startPrank(alice);
        vm.expectRevert(err);
        launchpad.setFeeRecipient(alice);
        vm.expectRevert(err);
        launchpad.setCreationFee(0);
        vm.expectRevert(err);
        launchpad.setTradeFeeBps(0);
        vm.expectRevert(err);
        launchpad.setCurveParams(1, 1);
        vm.expectRevert(err);
        launchpad.setMigrator(ILiquidityMigrator(address(1)));
        vm.expectRevert(err);
        launchpad.retryMigration(address(1));
        vm.stopPrank();
    }

    function test_AdminSetters_Validate() public {
        vm.startPrank(owner);
        vm.expectRevert(InkLaunchpad.ZeroAddress.selector);
        launchpad.setFeeRecipient(address(0));
        vm.expectRevert(InkLaunchpad.ZeroAddress.selector);
        launchpad.setMigrator(ILiquidityMigrator(address(0)));
        vm.expectRevert(InkLaunchpad.InvalidParams.selector);
        launchpad.setCurveParams(0, 1);
        launchpad.setCreationFee(0);
        vm.stopPrank();
        vm.prank(alice);
        launchpad.createToken("Free", "FREE", ""); // zero creation fee works
    }

    // ------------------------------------------------------------------
    // Fuzz
    // ------------------------------------------------------------------

    function testFuzz_BuyMatchesQuoteAndReference(uint256 ethIn) public {
        ethIn = bound(ethIn, 1e9, 10 ether);
        address token = _create();
        (uint256 qOut, uint256 qFee, uint256 qRefund) = launchpad.getBuyQuote(token, ethIn);
        uint256 feeBefore = feeRecipient.balance;
        uint256 aliceBefore = alice.balance;
        uint256 out = _buy(alice, token, ethIn);
        assertEq(out, qOut);
        assertEq(feeRecipient.balance - feeBefore, qFee);
        assertEq(aliceBefore - alice.balance, ethIn - qRefund);
        if (qRefund == 0 && !_curve(token).graduated) {
            // re-derive on a fresh token for the reference check
            address t2 = _create();
            (uint256 refOut,) = _refBuy(t2, ethIn);
            assertEq(out, refOut);
            _assertCurveInvariants(token);
        }
    }

    function testFuzz_RoundTripNeverProfitable(uint256 ethIn, uint256 preBuy) public {
        ethIn = bound(ethIn, 1e12, 9 ether);
        preBuy = bound(preBuy, 0, 0.9 ether);
        address token = _create();
        if (preBuy > 0) _buy(bob, token, preBuy);
        uint256 before = alice.balance;
        uint256 out = _buy(alice, token, ethIn);
        if (_curve(token).graduated) return;
        vm.prank(alice);
        launchpad.sell(token, out, 0);
        assertLt(alice.balance, before, "round trip must lose fees");
        _assertCurveInvariants(token);
    }

    function testFuzz_SellMatchesQuote(uint256 ethIn, uint256 sellBps) public {
        ethIn = bound(ethIn, 1e12, 9 ether);
        sellBps = bound(sellBps, 1, 10_000);
        address token = _create();
        uint256 bought = _buy(alice, token, ethIn);
        uint256 amt = bought * sellBps / 10_000;
        vm.assume(amt > 0);
        (uint256 qOut,) = launchpad.getSellQuote(token, amt);
        vm.assume(qOut > 0);
        (uint256 refOut,) = _refSell(token, amt);
        assertEq(qOut, refOut);
        uint256 before = alice.balance;
        vm.prank(alice);
        uint256 out = launchpad.sell(token, amt, qOut);
        assertEq(out, qOut);
        assertEq(alice.balance - before, qOut);
    }

    function testFuzz_SolvencyAcrossRandomTrades(uint256 seed) public {
        address token = _create();
        address[2] memory traders = [alice, bob];
        for (uint256 i; i < 16; ++i) {
            if (_curve(token).graduated) break;
            seed = uint256(keccak256(abi.encode(seed, i)));
            address who = traders[seed % 2];
            uint256 bal = LaunchpadToken(token).balanceOf(who);
            if (seed % 3 == 0 && bal > 0) {
                uint256 amt = bal * ((seed >> 8) % 10_000 + 1) / 10_000;
                (uint256 q,) = launchpad.getSellQuote(token, amt);
                if (q == 0) continue;
                vm.prank(who);
                launchpad.sell(token, amt, 0);
            } else {
                _buy(who, token, ((seed >> 16) % 2 ether) + 1e12);
            }
            _assertCurveInvariantsIfActive(token);
            assertGe(address(launchpad).balance, _curve(token).realEth, "solvent");
        }
        // Everyone can always exit (if not graduated)
        if (!_curve(token).graduated) {
            for (uint256 j; j < 2; ++j) {
                uint256 bal = LaunchpadToken(token).balanceOf(traders[j]);
                if (bal == 0) continue;
                (uint256 q,) = launchpad.getSellQuote(token, bal);
                if (q == 0) continue;
                vm.prank(traders[j]);
                launchpad.sell(token, bal, 0);
            }
            assertGe(address(launchpad).balance, _curve(token).realEth);
        }
    }

    function testFuzz_CurveSellsExactlyCurveSupplyAtThreshold(uint256 vEth, uint256 threshold) public {
        vEth = bound(vEth, 0.01 ether, 100 ether);
        threshold = bound(threshold, 0.01 ether, 1000 ether);
        vm.prank(owner);
        launchpad.setCurveParams(vEth, threshold);
        address token = _create();
        InkLaunchpad.Curve memory c = _curve(token);
        // Theoretical tokens out for exactly `threshold` net ETH equals CURVE_SUPPLY (within rounding).
        uint256 newY = Math.mulDiv(c.virtualEth, c.virtualToken, c.virtualEth + threshold, Math.Rounding.Ceil);
        assertApproxEqAbs(c.virtualToken - newY, CURVE_SUPPLY, 1e18);
    }
}
