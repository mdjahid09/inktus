// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {HookMiner} from "@uniswap/v4-periphery/test/shared/HookMiner.sol";

import {InktusToken} from "../src/InktusToken.sol";
import {InktusTaxHook} from "../src/InktusTaxHook.sol";
import {InktusFactory} from "../src/InktusFactory.sol";
import {InktusSwapRouter} from "../src/InktusSwapRouter.sol";
import {MockQuoteToken, RevertingEthRecipient, ReentrantClaimer} from "./mocks/TestMocks.sol";

contract InktusV4Test is Test {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;

    PoolManager internal manager;
    PoolSwapTest internal swapRouter;
    InktusTaxHook internal hook;
    InktusFactory internal factory;

    // Two ERC-20 quote tokens positioned at extreme addresses to force BOTH currency0/currency1 orderings.
    MockQuoteToken internal highQuote; // 0xFFff... -> token < highQuote (token == currency0, quote == currency1)
    MockQuoteToken internal lowQuote; // 0x0000...1000 -> lowQuote < token (quote == currency0, token == currency1)

    address internal owner = makeAddr("owner");
    address internal platform = makeAddr("platform");
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant TOTAL_SUPPLY = 1_000_000_000 * 1e18;
    // Canonical initialTick = -207240 (multiple of 60): quote/token ≈ 1.0001^-207240 ≈ 1e-9 (1 quote FDV for 1B supply).
    int24 internal constant DEFAULT_INITIAL_TICK = -207240;
    int24 internal constant TICK_SPACING = 60;

    function setUp() public {
        manager = new PoolManager(owner);
        swapRouter = new PoolSwapTest(IPoolManager(address(manager)));

        // Mine exact minimal hook permissions: beforeSwap + afterSwap + beforeSwapReturnDelta + afterSwapReturnDelta.
        uint160 flags = uint160(
            Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        bytes memory constructorArgs = abi.encode(IPoolManager(address(manager)), owner, platform);
        (address expectedHook, bytes32 salt) =
            HookMiner.find(address(this), flags, type(InktusTaxHook).creationCode, constructorArgs);

        hook = new InktusTaxHook{salt: salt}(IPoolManager(address(manager)), owner, platform);
        assertEq(address(hook), expectedHook, "mined hook address mismatch");

        factory = new InktusFactory(
            owner, IPoolManager(address(manager)), hook, platform, 0, 0, TICK_SPACING
        );

        vm.prank(owner);
        hook.setFactory(address(factory));

        // Place mock ERC-20 quote tokens at deterministic high and low addresses to force BOTH currency orderings.
        address highAddr = address(type(uint160).max - 0xFF);
        address lowAddr = address(uint160(0x1000));
        deployCodeTo("TestMocks.sol:MockQuoteToken", abi.encode("Wrapped NVDAx High", "wNVDAxH", uint8(18)), highAddr);
        deployCodeTo("TestMocks.sol:MockQuoteToken", abi.encode("Wrapped NVDAx Low", "wNVDAxL", uint8(18)), lowAddr);
        highQuote = MockQuoteToken(highAddr);
        lowQuote = MockQuoteToken(lowAddr);

        vm.startPrank(owner);
        factory.setAllowedQuoteCurrency(Currency.wrap(address(highQuote)), true);
        factory.setAllowedQuoteCurrency(Currency.wrap(address(lowQuote)), true);
        vm.stopPrank();

        // Fund actors
        vm.deal(creator, 100 ether);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);

        highQuote.mint(creator, 1_000 ether);
        highQuote.mint(alice, 1_000 ether);
        highQuote.mint(bob, 1_000 ether);
        lowQuote.mint(creator, 1_000 ether);
        lowQuote.mint(alice, 1_000 ether);
        lowQuote.mint(bob, 1_000 ether);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    function _defaultParams(Currency quote, uint16 taxBps) internal view returns (InktusFactory.LaunchParams memory) {
        return InktusFactory.LaunchParams({
            name: "Inktus Cat",
            symbol: "ICAT",
            metadataURI: "data:application/json;base64,e30=",
            quoteCurrency: quote,
            initialTick: DEFAULT_INITIAL_TICK,
            taxBps: taxBps,
            taxRecipient: creator,
            initialDevBuyAmount: 0,
            minDevBuyTokensOut: 0,
            devBuyRecipient: creator
        });
    }

    function _launch(address caller, InktusFactory.LaunchParams memory params, uint256 value)
        internal
        returns (address token, PoolId poolId, uint256 devOut, PoolKey memory key)
    {
        vm.prank(caller);
        (token, poolId, devOut) = factory.launchToken{value: value}(params);
        key = factory.getLaunchedPool(poolId).poolKey;
    }

    function _swap(address trader, PoolKey memory key, bool zeroForOne, int256 amountSpecified, uint256 ethValue)
        internal
        returns (BalanceDelta delta)
    {
        PoolSwapTest.TestSettings memory settings =
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false});
        uint160 limit = zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1;
        vm.prank(trader);
        delta = swapRouter.swap{value: ethValue}(
            key,
            SwapParams({zeroForOne: zeroForOne, amountSpecified: amountSpecified, sqrtPriceLimitX96: limit}),
            settings,
            ""
        );
    }

    function _expectedSplit(uint256 baseAmount, uint16 baseFeeBps, uint16 creatorTaxBps)
        internal
        pure
        returns (uint256 totalTax, uint256 creatorShare, uint256 platformShare)
    {
        uint256 totalBps = uint256(baseFeeBps) + uint256(creatorTaxBps);
        if (totalBps == 0) return (0, 0, 0);
        totalTax = FullMath.mulDivRoundingUp(baseAmount, totalBps, 10_000);
        if (creatorTaxBps == 0) {
            platformShare = totalTax;
        } else {
            uint256 platformNum = uint256(baseFeeBps) * 10_000 + uint256(creatorTaxBps) * 2_000;
            platformShare = FullMath.mulDiv(totalTax, platformNum, totalBps * 10_000);
            creatorShare = totalTax - platformShare;
        }
    }

    function _assertHookSolvency(Currency currency, address[] memory recipients) internal view {
        uint256 totalAccrued;
        for (uint256 i; i < recipients.length; ++i) {
            totalAccrued += hook.accruedFees(recipients[i], currency);
        }
        assertEq(
            manager.balanceOf(address(hook), currency.toId()),
            totalAccrued,
            "ERC-6909 claim balance must equal sum of accruedFees"
        );
    }

    // -------------------------------------------------------------------------
    // 1. Hook Permissions & Access Controls
    // -------------------------------------------------------------------------

    function test_HookPermissions_Minimal() public view {
        Hooks.Permissions memory p = hook.getHookPermissions();
        assertTrue(p.beforeSwap);
        assertTrue(p.afterSwap);
        assertTrue(p.beforeSwapReturnDelta);
        assertTrue(p.afterSwapReturnDelta);
        assertFalse(p.beforeInitialize);
        assertFalse(p.afterInitialize);
        assertFalse(p.beforeAddLiquidity);
        assertFalse(p.afterAddLiquidity);
        assertFalse(p.beforeRemoveLiquidity);
        assertFalse(p.afterRemoveLiquidity);
        assertFalse(p.beforeDonate);
        assertFalse(p.afterDonate);
    }

    function test_HookAccessControls() public {
        vm.prank(owner);
        vm.expectRevert(InktusTaxHook.FactoryAlreadySet.selector);
        hook.setFactory(alice);

        PoolKey memory dummyKey = PoolKey({
            currency0: CurrencyLibrary.ADDRESS_ZERO,
            currency1: Currency.wrap(address(highQuote)),
            fee: 0,
            tickSpacing: TICK_SPACING,
            hooks: hook
        });

        vm.prank(alice);
        vm.expectRevert(InktusTaxHook.OnlyFactory.selector);
        hook.registerPool(dummyKey, address(highQuote), CurrencyLibrary.ADDRESS_ZERO, 100, alice);

        vm.prank(alice);
        vm.expectRevert(); // BaseHook.NotPoolManager
        hook.beforeSwap(
            alice,
            dummyKey,
            SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            ""
        );

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        hook.setPlatformFeeRecipient(alice);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        hook.setProtocolBaseFeeBps(50);

        vm.prank(owner);
        vm.expectRevert(InktusTaxHook.InvalidProtocolBaseFeeBps.selector);
        hook.setProtocolBaseFeeBps(101);
    }

    // -------------------------------------------------------------------------
    // 2. InktusToken Zero Transfer Tax & Immutability
    // -------------------------------------------------------------------------

    function test_InktusToken_TaxFreeTransfersAndMetadata() public {
        InktusFactory.LaunchParams memory params = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 300);
        (address token,,, PoolKey memory key) = _launch(creator, params, 0);

        InktusToken t = InktusToken(token);
        assertEq(t.name(), "Inktus Cat");
        assertEq(t.symbol(), "ICAT");
        assertEq(t.metadataURI(), "data:application/json;base64,e30=");
        assertEq(t.totalSupply(), TOTAL_SUPPLY);
        assertEq(t.creator(), creator);
        assertEq(t.factory(), address(factory));
        assertEq(t.balanceOf(address(factory)), 0, "factory retains 0 tokens");

        // Alice buys tokens then transfers half to Bob -> exact zero-tax ERC-20 transfer
        _swap(alice, key, true, -0.5 ether, 0.5 ether);
        uint256 aliceBal = t.balanceOf(alice);
        assertGt(aliceBal, 0);

        uint256 sendAmt = aliceBal / 2;
        vm.prank(alice);
        assertTrue(t.transfer(bob, sendAmt));
        assertEq(t.balanceOf(bob), sendAmt, "ERC-20 transfer must be 100% tax-free");
        assertEq(t.balanceOf(alice), aliceBal - sendAmt);
    }

    // -------------------------------------------------------------------------
    // 3. 1-tx Launch Validation & Native ETH Pool (quote == currency0)
    // -------------------------------------------------------------------------

    function test_Launch_ValidationReverts() public {
        InktusFactory.LaunchParams memory p = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 100);

        // Unallowlisted quote
        p.quoteCurrency = Currency.wrap(makeAddr("unlisted"));
        vm.prank(creator);
        vm.expectRevert(InktusFactory.QuoteCurrencyNotAllowed.selector);
        factory.launchToken(p);

        // Tax > 5%
        p = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 501);
        vm.prank(creator);
        vm.expectRevert(InktusFactory.InvalidTaxBps.selector);
        factory.launchToken(p);

        // Empty name
        p = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 100);
        p.name = "";
        vm.prank(creator);
        vm.expectRevert(InktusFactory.InvalidParams.selector);
        factory.launchToken(p);

        // Misaligned tick
        p = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 100);
        p.initialTick = -207241;
        vm.prank(creator);
        vm.expectRevert(InktusFactory.InvalidInitialTick.selector);
        factory.launchToken(p);

        // Flat launch fee enforcement
        vm.prank(owner);
        factory.setLaunchFee(0.002 ether);
        p = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 100);
        vm.prank(creator);
        vm.expectRevert(InktusFactory.InsufficientEthValue.selector);
        factory.launchToken{value: 0.001 ether}(p);
    }

    function test_NativeETH_AllFourSwapModes_ExactTaxAndSplit() public {
        uint16 taxBps = 500; // 5.00% creator tax + 0.30% protocol base fee = 5.30% total
        uint16 baseBps = hook.protocolBaseFeeBps();
        assertEq(baseBps, 30, "default protocol base fee must be 30 bps");

        (address token, PoolId poolId,, PoolKey memory key) =
            _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, taxBps), 0);

        assertEq(Currency.unwrap(key.currency0), address(0), "ETH must be currency0");
        assertEq(Currency.unwrap(key.currency1), token, "token must be currency1");
        (uint16 effTotal, uint16 effBase, uint16 effCreator) = hook.getEffectiveFeeBps(poolId);
        assertEq(effTotal, 530);
        assertEq(effBase, 30);
        assertEq(effCreator, 500);

        // --- Mode 1: BUY Exact-In (ETH -> Token, beforeSwap fee) ---
        uint256 buyEth = 1 ether;
        uint256 aliceEthBefore = alice.balance;
        _swap(alice, key, true, -int256(buyEth), buyEth);
        assertEq(aliceEthBefore - alice.balance, buyEth, "exact ETH input spent");

        (, uint256 expectedCrea1, uint256 expectedPlat1) = _expectedSplit(buyEth, baseBps, taxBps);
        assertEq(expectedCrea1, 0.04 ether, "creator receives 80% of 5% = 4.00%");
        assertEq(expectedPlat1, 0.013 ether, "platform receives 0.30% base + 20% of 5% = 1.30%");
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), expectedCrea1);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), expectedPlat1);
        assertEq(hook.accruedFees(creator, Currency.wrap(token)), 0, "no tax in launch token");

        // --- Mode 2: SELL Exact-In (Token -> ETH, afterSwap fee) ---
        uint256 aliceTokens = InktusToken(token).balanceOf(alice);
        uint256 sellTokens = aliceTokens / 2;
        vm.prank(alice);
        InktusToken(token).approve(address(swapRouter), type(uint256).max);

        uint256 aliceEthBeforeSell = alice.balance;
        uint256 creaBeforeSell = hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO);
        uint256 platBeforeSell = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        BalanceDelta sellDelta = _swap(alice, key, false, -int256(sellTokens), 0);

        uint256 aliceEthReceived = alice.balance - aliceEthBeforeSell;
        assertEq(aliceEthReceived, uint256(int256(sellDelta.amount0())));
        uint256 sellTax = (hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO) - creaBeforeSell)
            + (hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO) - platBeforeSell);
        assertGt(sellTax, 0, "sell fee must be collected");
        uint256 grossPoolEthOut = aliceEthReceived + sellTax;
        (uint256 expSellTax, uint256 expSellCrea, uint256 expSellPlat) = _expectedSplit(grossPoolEthOut, baseBps, taxBps);
        assertEq(sellTax, expSellTax, "exact afterSwap sell total fee");
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO) - creaBeforeSell, expSellCrea);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO) - platBeforeSell, expSellPlat);

        // --- Mode 3: BUY Exact-Out (ETH -> exact Token out, afterSwap fee) ---
        uint256 desiredTokensOut = 10_000_000 * 1e18;
        uint256 bobEthBefore = bob.balance;
        uint256 creaBeforeBuyOut = hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO);
        uint256 platBeforeBuyOut = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        _swap(bob, key, true, int256(desiredTokensOut), 5 ether);
        assertEq(InktusToken(token).balanceOf(bob), desiredTokensOut, "exact tokens out received");
        uint256 buyOutTax = (hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO) - creaBeforeBuyOut)
            + (hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO) - platBeforeBuyOut);
        assertGt(buyOutTax, 0, "buy exact-out fee must be collected");
        assertGt(bobEthBefore - bob.balance, buyOutTax);

        // --- Mode 4: SELL Exact-Out (Token -> exact ETH out, beforeSwap fee) ---
        uint256 desiredEthOut = 0.05 ether;
        uint256 aliceEthBeforeSellOut = alice.balance;
        uint256 creaBeforeSellOut = hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO);
        uint256 platBeforeSellOut = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        _swap(alice, key, false, int256(desiredEthOut), 0);

        assertEq(alice.balance - aliceEthBeforeSellOut, desiredEthOut, "exact ETH out received");
        (uint256 expectedSellOutTax,,) = _expectedSplit(desiredEthOut, baseBps, taxBps);
        uint256 actualSellOutTax = (hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO) - creaBeforeSellOut)
            + (hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO) - platBeforeSellOut);
        assertEq(actualSellOutTax, expectedSellOutTax, "exact beforeSwap sell exact-out fee");

        // Verify solvency & fee claiming in native ETH
        address[] memory recips = new address[](2);
        recips[0] = creator;
        recips[1] = platform;
        _assertHookSolvency(CurrencyLibrary.ADDRESS_ZERO, recips);

        uint256 creaBalBefore = creator.balance;
        uint256 creaOwed = hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO);
        vm.prank(creator);
        uint256 claimed = hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
        assertEq(claimed, creaOwed);
        assertEq(creator.balance - creaBalBefore, creaOwed);

        uint256 platBalBefore = platform.balance;
        uint256 platOwed = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        vm.prank(platform);
        hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
        assertEq(platform.balance - platBalBefore, platOwed);

        assertEq(manager.balanceOf(address(hook), CurrencyLibrary.ADDRESS_ZERO.toId()), 0);
        assertEq(hook.getPoolConfig(poolId).taxBps, taxBps);
    }

    // -------------------------------------------------------------------------
    // 4. ERC-20 Quote Token — BOTH Currency Orderings (token < quote & quote < token)
    // -------------------------------------------------------------------------

    function test_ERC20Quote_TokenIsCurrency0_AllFourSwapModes() public {
        Currency quote = Currency.wrap(address(highQuote));
        (address token,,, PoolKey memory key) = _launch(creator, _defaultParams(quote, 400), 0); // 4%
        // Explicitly assert token < quote!
        assertEq(Currency.unwrap(key.currency0), token, "token MUST be currency0");
        assertEq(Currency.unwrap(key.currency1), address(highQuote), "highQuote MUST be currency1");

        vm.startPrank(alice);
        highQuote.approve(address(swapRouter), type(uint256).max);
        InktusToken(token).approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();

        // 1. Buy Exact-In (quote=currency1 -> token=currency0 => zeroForOne=false)
        uint256 buyAmt = 10 ether;
        uint256 qBefore = highQuote.balanceOf(alice);
        _swap(alice, key, false, -int256(buyAmt), 0);
        assertEq(qBefore - highQuote.balanceOf(alice), buyAmt);
        (, uint256 expCrea, uint256 expPlat) = _expectedSplit(buyAmt, 30, 400);
        assertEq(hook.accruedFees(creator, quote), expCrea);
        assertEq(hook.accruedFees(platform, quote), expPlat);
        assertEq(hook.accruedFees(creator, Currency.wrap(token)), 0);

        // 2. Sell Exact-In (token=currency0 -> quote=currency1 => zeroForOne=true)
        uint256 sellTok = InktusToken(token).balanceOf(alice) / 2;
        uint256 qBeforeSell = highQuote.balanceOf(alice);
        uint256 accruedBefore = hook.accruedFees(creator, quote) + hook.accruedFees(platform, quote);
        _swap(alice, key, true, -int256(sellTok), 0);
        uint256 qReceived = highQuote.balanceOf(alice) - qBeforeSell;
        uint256 sellTax = (hook.accruedFees(creator, quote) + hook.accruedFees(platform, quote)) - accruedBefore;
        assertEq(sellTax, FullMath.mulDivRoundingUp(qReceived + sellTax, 430, 10_000));

        // 3. Buy Exact-Out (quote=currency1 -> exact token=currency0 => zeroForOne=false, amountSpecified > 0)
        uint256 exactTok = 5_000_000 * 1e18;
        uint256 tokBefore = InktusToken(token).balanceOf(alice);
        uint256 accBefore3 = hook.accruedFees(creator, quote) + hook.accruedFees(platform, quote);
        _swap(alice, key, false, int256(exactTok), 0);
        assertEq(InktusToken(token).balanceOf(alice) - tokBefore, exactTok);
        assertGt((hook.accruedFees(creator, quote) + hook.accruedFees(platform, quote)) - accBefore3, 0);

        // 4. Sell Exact-Out (token=currency0 -> exact quote=currency1 => zeroForOne=true, amountSpecified > 0)
        uint256 exactQuoteOut = 0.5 ether;
        uint256 qBefore4 = highQuote.balanceOf(alice);
        uint256 accBefore4 = hook.accruedFees(creator, quote) + hook.accruedFees(platform, quote);
        _swap(alice, key, true, int256(exactQuoteOut), 0);
        assertEq(highQuote.balanceOf(alice) - qBefore4, exactQuoteOut);
        assertEq(
            (hook.accruedFees(creator, quote) + hook.accruedFees(platform, quote)) - accBefore4,
            FullMath.mulDiv(exactQuoteOut, 430, 10_000)
        );

        // Claim ERC-20 quote fees for creator & platform
        uint256 creaQuoteBefore = highQuote.balanceOf(creator);
        uint256 creaOwed = hook.accruedFees(creator, quote);
        vm.prank(creator);
        hook.claimFees(quote);
        assertEq(highQuote.balanceOf(creator) - creaQuoteBefore, creaOwed);

        uint256 platQuoteBefore = highQuote.balanceOf(platform);
        uint256 platOwed = hook.accruedFees(platform, quote);
        vm.prank(platform);
        hook.claimFees(quote);
        assertEq(highQuote.balanceOf(platform) - platQuoteBefore, platOwed);
        assertEq(manager.balanceOf(address(hook), quote.toId()), 0);
    }

    function test_ERC20Quote_TokenIsCurrency1_BuyAndSell() public {
        Currency quote = Currency.wrap(address(lowQuote));
        (address token,,, PoolKey memory key) = _launch(creator, _defaultParams(quote, 250), 0); // 2.5%
        // Explicitly assert quote < token!
        assertEq(Currency.unwrap(key.currency0), address(lowQuote), "lowQuote MUST be currency0");
        assertEq(Currency.unwrap(key.currency1), token, "token MUST be currency1");

        vm.startPrank(alice);
        lowQuote.approve(address(swapRouter), type(uint256).max);
        InktusToken(token).approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();

        // Buy Exact-In (zeroForOne = true): 0.30% base + 2.50% creator = 2.80% total
        _swap(alice, key, true, -4 ether, 0);
        (, uint256 expCrea, uint256 expPlat) = _expectedSplit(4 ether, 30, 250);
        assertEq(hook.accruedFees(creator, quote), expCrea);
        assertEq(hook.accruedFees(platform, quote), expPlat);

        // Sell Exact-In (zeroForOne = false)
        uint256 bal = InktusToken(token).balanceOf(alice);
        uint256 qBefore = lowQuote.balanceOf(alice);
        _swap(alice, key, false, -int256(bal), 0);
        uint256 qOut = lowQuote.balanceOf(alice) - qBefore;
        assertGt(qOut, 0);
        assertEq(hook.accruedFees(creator, Currency.wrap(token)), 0, "tax strictly in quote currency");

        address[] memory recips = new address[](2);
        recips[0] = creator;
        recips[1] = platform;
        _assertHookSolvency(quote, recips);
    }

    // -------------------------------------------------------------------------
    // 5. 0% Creator Tax Pool (Mandatory Protocol Base Fee) & Owner Base Fee Controls
    // -------------------------------------------------------------------------

    function test_ZeroCreatorTaxPool_CollectsProtocolBaseFeeOnly() public {
        (address token, PoolId poolId,, PoolKey memory key) =
            _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 0), 0);

        (uint16 totalBps, uint16 baseBps, uint16 creatorBps) = hook.getEffectiveFeeBps(poolId);
        assertEq(totalBps, 30);
        assertEq(baseBps, 30);
        assertEq(creatorBps, 0);

        // Buy 1 ETH -> 0.003 ETH (0.30%) goes 100% to platform, 0 to creator
        _swap(alice, key, true, -1 ether, 1 ether);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), 0);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), 0.003 ether);

        // Sell all tokens back -> 0.30% of gross ETH output goes 100% to platform, 0 to creator
        uint256 bought = InktusToken(token).balanceOf(alice);
        vm.prank(alice);
        InktusToken(token).approve(address(swapRouter), bought);
        uint256 aliceBefore = alice.balance;
        uint256 platBeforeSell = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        _swap(alice, key, false, -int256(bought), 0);

        uint256 sellEthOut = alice.balance - aliceBefore;
        uint256 sellBaseFee = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO) - platBeforeSell;
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), 0);
        assertEq(sellBaseFee, FullMath.mulDivRoundingUp(sellEthOut + sellBaseFee, 30, 10_000));

        // Solvency + claim by platform
        address[] memory recips = new address[](2);
        recips[0] = creator;
        recips[1] = platform;
        _assertHookSolvency(CurrencyLibrary.ADDRESS_ZERO, recips);

        uint256 platBalBefore = platform.balance;
        uint256 platOwed = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        vm.prank(platform);
        hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
        assertEq(platform.balance - platBalBefore, platOwed);
        assertEq(manager.balanceOf(address(hook), CurrencyLibrary.ADDRESS_ZERO.toId()), 0);
    }

    function test_ProtocolBaseFee_OwnerUpdateAndZeroPromoMode() public {
        (, PoolId zeroTaxPoolId,, PoolKey memory zeroKey) =
            _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 0), 0);
        (, PoolId taxedPoolId,, PoolKey memory taxedKey) =
            _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 200), 0); // 2% creator tax

        // Owner raises protocol base fee to max cap (100 bps = 1.00%)
        vm.prank(owner);
        hook.setProtocolBaseFeeBps(100);
        assertEq(hook.protocolBaseFeeBps(), 100);

        (uint16 tot0, uint16 base0, uint16 cre0) = hook.getEffectiveFeeBps(zeroTaxPoolId);
        assertEq(tot0, 100);
        assertEq(base0, 100);
        assertEq(cre0, 0);

        (uint16 tot2, uint16 base2, uint16 cre2) = hook.getEffectiveFeeBps(taxedPoolId);
        assertEq(tot2, 300);
        assertEq(base2, 100);
        assertEq(cre2, 200);

        // 1 ETH buy on 0%-creator pool -> 0.01 ETH (1.00%) 100% to platform
        _swap(alice, zeroKey, true, -1 ether, 1 ether);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), 0);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), 0.01 ether);

        // 1 ETH buy on 2%-creator pool -> 1.00% base + 0.40% (20% of 2%) = 1.40% platform; 1.60% creator
        _swap(alice, taxedKey, true, -1 ether, 1 ether);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), 0.016 ether);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), 0.024 ether);

        // Owner lowers protocol base fee to 0 -> 0%-creator pool now charges strictly 0 fees
        vm.prank(owner);
        hook.setProtocolBaseFeeBps(0);
        uint256 platBeforeZero = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        _swap(alice, zeroKey, true, -1 ether, 1 ether);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), platBeforeZero);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), 0.016 ether);
    }

    // -------------------------------------------------------------------------
    // 6. Monotonic Tax Decrease & Recipient Updates
    // -------------------------------------------------------------------------

    function test_TaxDecrease_OnlyDecreaseAndOnlyRecipient() public {
        (, PoolId poolId,, PoolKey memory key) = _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 500), 0);

        // Non-recipient cannot decrease or update recipient
        vm.prank(alice);
        vm.expectRevert(InktusTaxHook.OnlyTaxRecipient.selector);
        hook.decreaseTax(poolId, 100);

        vm.prank(alice);
        vm.expectRevert(InktusTaxHook.OnlyTaxRecipient.selector);
        hook.updateTaxRecipient(poolId, alice);

        // Cannot keep same or increase tax
        vm.startPrank(creator);
        vm.expectRevert(InktusTaxHook.TaxCanOnlyDecrease.selector);
        hook.decreaseTax(poolId, 500);

        vm.expectRevert(InktusTaxHook.TaxCanOnlyDecrease.selector);
        hook.decreaseTax(poolId, 600);

        // Valid decrease: 5% -> 1%
        hook.decreaseTax(poolId, 100);
        assertEq(hook.getPoolConfig(poolId).taxBps, 100);

        // Cannot increase back to 2%
        vm.expectRevert(InktusTaxHook.TaxCanOnlyDecrease.selector);
        hook.decreaseTax(poolId, 200);
        vm.stopPrank();

        // Swap now charges 0.30% base + 1.00% creator = 1.30% total (0.008 ETH creator, 0.005 ETH platform on 1 ETH buy)
        _swap(alice, key, true, -1 ether, 1 ether);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), 0.008 ether);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), 0.005 ether);

        // Update tax recipient to Bob -> old creator still owns past 0.008 ETH, Bob gets future accruals
        vm.prank(creator);
        hook.updateTaxRecipient(poolId, bob);
        assertEq(hook.getPoolConfig(poolId).taxRecipient, bob);

        _swap(alice, key, true, -1 ether, 1 ether);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), 0.008 ether);
        assertEq(hook.accruedFees(bob, CurrencyLibrary.ADDRESS_ZERO), 0.008 ether);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), 0.01 ether);

        // Bob reduces creator tax to 0% -> creator accrual stops, mandatory 0.30% protocol base fee continues
        vm.prank(bob);
        hook.decreaseTax(poolId, 0);
        _swap(alice, key, true, -1 ether, 1 ether);
        assertEq(hook.accruedFees(bob, CurrencyLibrary.ADDRESS_ZERO), 0.008 ether, "no further creator tax at 0%");
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), 0.013 ether, "0.30% base fee still collected");
    }

    // -------------------------------------------------------------------------
    // 7. Malicious ETH-Reverting Recipient & Reentrancy Safety
    // -------------------------------------------------------------------------

    function test_MaliciousRevertingCreator_DoesNotDoSSwaps_AndCanClaimToSafeAddress() public {
        RevertingEthRecipient malicious = new RevertingEthRecipient(hook);
        InktusFactory.LaunchParams memory params = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 300);
        params.taxRecipient = address(malicious);

        (,,, PoolKey memory key) = _launch(creator, params, 0);

        // Swaps succeed effortlessly because hook accrues ERC-6909 claims instead of pushing ETH
        _swap(alice, key, true, -1 ether, 1 ether);
        uint256 owed = hook.accruedFees(address(malicious), CurrencyLibrary.ADDRESS_ZERO);
        assertEq(owed, 0.024 ether);

        // Claiming directly to malicious reverts on ETH receive, but claimFeesTo(ETH, bob) recovers 100% cleanly!
        uint256 bobBefore = bob.balance;
        uint256 recovered = malicious.claimTo(CurrencyLibrary.ADDRESS_ZERO, bob);
        assertEq(recovered, owed);
        assertEq(bob.balance - bobBefore, owed);
        assertEq(hook.accruedFees(address(malicious), CurrencyLibrary.ADDRESS_ZERO), 0);
    }

    function test_Reentrancy_OnClaimFees_Blocked() public {
        ReentrantClaimer attacker = new ReentrantClaimer(hook);
        InktusFactory.LaunchParams memory params = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 500);
        params.taxRecipient = address(attacker);

        (,,, PoolKey memory key) = _launch(creator, params, 0);
        _swap(alice, key, true, -1 ether, 1 ether);
        uint256 owed = hook.accruedFees(address(attacker), CurrencyLibrary.ADDRESS_ZERO);
        assertEq(owed, 0.04 ether);

        attacker.claim(CurrencyLibrary.ADDRESS_ZERO);
        assertEq(attacker.attempts(), 1);
        assertEq(bytes4(attacker.lastRevert()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(address(attacker).balance, owed);
        assertEq(hook.accruedFees(address(attacker), CurrencyLibrary.ADDRESS_ZERO), 0);
    }

    function test_ClaimNothing_Reverts() public {
        vm.prank(alice);
        vm.expectRevert(InktusTaxHook.NothingToClaim.selector);
        hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
    }

    // -------------------------------------------------------------------------
    // 8. Atomic Dev-Buy (ETH & ERC-20) + Flat Launch Fee
    // -------------------------------------------------------------------------

    function test_Launch_WithAtomicEthDevBuyAndLaunchFee() public {
        uint256 flatFee = 0.002 ether;
        uint256 devBuy = 0.5 ether;
        vm.prank(owner);
        factory.setLaunchFee(flatFee);

        InktusFactory.LaunchParams memory params = _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 200); // 2%
        params.initialDevBuyAmount = devBuy;
        params.minDevBuyTokensOut = 1;
        params.devBuyRecipient = bob;

        uint256 platEthBefore = platform.balance;
        (address token,, uint256 devOut,) = _launch(creator, params, flatFee + devBuy);

        assertGt(devOut, 0);
        assertEq(InktusToken(token).balanceOf(bob), devOut, "devBuyRecipient receives bought tokens");
        assertEq(platform.balance - platEthBefore, flatFee, "flat launch fee routed to platform");
        // Tax hook also ran on the atomic dev-buy (0.30% base + 2.00% creator)!
        (, uint256 expCrea, uint256 expPlat) = _expectedSplit(devBuy, 30, 200);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), expCrea);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), expPlat);
        assertEq(address(factory).balance, 0, "factory retains 0 ETH");
    }

    function test_Launch_WithAtomicErc20DevBuy_AndSlippageGuard() public {
        Currency quote = Currency.wrap(address(highQuote));
        InktusFactory.LaunchParams memory params = _defaultParams(quote, 300); // 3%
        params.initialDevBuyAmount = 2 ether;
        params.minDevBuyTokensOut = TOTAL_SUPPLY; // impossibly high slippage bound

        vm.prank(creator);
        highQuote.approve(address(factory), type(uint256).max);

        vm.prank(creator);
        vm.expectRevert(); // SlippageExceeded
        factory.launchToken(params);

        // With realistic minOut, launch + dev-buy succeeds atomically
        params.minDevBuyTokensOut = 1;
        (address token,, uint256 devOut,) = _launch(creator, params, 0);
        assertGt(devOut, 0);
        assertEq(InktusToken(token).balanceOf(creator), devOut);
        assertEq(highQuote.balanceOf(address(factory)), 0);
        (, uint256 expCrea, uint256 expPlat) = _expectedSplit(2 ether, 30, 300);
        assertEq(hook.accruedFees(creator, quote), expCrea);
        assertEq(hook.accruedFees(platform, quote), expPlat);
    }

    // -------------------------------------------------------------------------
    // 9. Permanent LP Lock & Optional LP Fee Collection (defaultLpFee = 3000)
    // -------------------------------------------------------------------------

    function test_PermanentLpLock_AndOptionalLpFeeCollection() public {
        vm.prank(owner);
        factory.setDefaultPoolTier(3000, TICK_SPACING); // 0.30% LP fee

        (address token, PoolId poolId,, PoolKey memory key) =
            _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 100), 0);

        InktusFactory.LaunchedPool memory lp = factory.getLaunchedPool(poolId);
        uint128 lockedLiq = lp.liquidity;
        assertGt(lockedLiq, 0);

        // Generate LP fees via buy + sell
        _swap(alice, key, true, -2 ether, 2 ether);
        uint256 tokBal = InktusToken(token).balanceOf(alice);
        vm.prank(alice);
        InktusToken(token).approve(address(swapRouter), tokBal);
        _swap(alice, key, false, -int256(tokBal / 2), 0);

        // Unauthorized caller cannot collect LP fees
        vm.prank(alice);
        vm.expectRevert(InktusFactory.OnlyTaxRecipientOrOwner.selector);
        factory.collectLpFees(poolId, alice);

        // Creator collects LP fees while locked principal liquidity stays 100% untouched
        uint256 bobEthBefore = bob.balance;
        uint256 bobTokBefore = InktusToken(token).balanceOf(bob);
        vm.prank(creator);
        (uint256 fee0, uint256 fee1) = factory.collectLpFees(poolId, bob);

        assertGt(fee0, 0, "ETH LP fees collected");
        assertGt(fee1, 0, "token LP fees collected");
        assertEq(bob.balance - bobEthBefore, fee0);
        assertEq(InktusToken(token).balanceOf(bob) - bobTokBefore, fee1);

        // Principal liquidity in PoolManager is strictly unchanged (permanently locked)
        (uint128 currentPosLiq,,) =
            IPoolManager(address(manager)).getPositionInfo(poolId, address(factory), lp.tickLower, lp.tickUpper, factory.LP_SALT());
        assertEq(currentPosLiq, lockedLiq, "locked principal liquidity must never decrease");
    }

    // -------------------------------------------------------------------------
    // 10. Edge Cases: Partial Fill, Unregistered Pool, Platform Recipient Update
    // -------------------------------------------------------------------------

    function test_PartialFill_SellExactIn_ChargesOnlyOnActualQuoteOut() public {
        uint16 taxBps = 500; // 5%
        (address token,,, PoolKey memory key) = _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, taxBps), 0);

        // Alice buys with 2 ETH (pushes price down in token/ETH terms, i.e., higher ETH/token)
        _swap(alice, key, true, -2 ether, 2 ether);
        uint256 aliceTokens = InktusToken(token).balanceOf(alice);
        vm.prank(alice);
        InktusToken(token).approve(address(swapRouter), aliceTokens);

        // Record current sqrtPriceX96 and pick a tight sqrtPriceLimitX96 slightly above current price so sell fills partially
        (uint160 currentSqrtPrice,,,) = IPoolManager(address(manager)).getSlot0(key.toId());
        uint160 tightLimit = currentSqrtPrice + (currentSqrtPrice / 20); // ~5% sqrt price move

        uint256 ethBefore = alice.balance;
        uint256 taxBefore = hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO)
            + hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);

        PoolSwapTest.TestSettings memory settings =
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false});
        vm.prank(alice);
        swapRouter.swap(
            key,
            SwapParams({zeroForOne: false, amountSpecified: -int256(aliceTokens), sqrtPriceLimitX96: tightLimit}),
            settings,
            ""
        );

        // Confirm it was indeed a partial fill (Alice still has unswapped tokens!)
        uint256 remainingTokens = InktusToken(token).balanceOf(alice);
        assertGt(remainingTokens, 0, "sell should be partially filled due to tight price limit");

        uint256 ethReceived = alice.balance - ethBefore;
        uint256 taxTaken = (
            hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO)
                + hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO)
        ) - taxBefore;
        assertGt(ethReceived, 0);
        // Fee strictly equals ceil(5.30% of actual gross ETH output) — never overcharged for unswapped tokens
        assertEq(taxTaken, FullMath.mulDivRoundingUp(ethReceived + taxTaken, taxBps + 30, 10_000));
    }

    function test_TinySwapsAndRouter_NoFeeEvasionOrRevert() public {
        InktusSwapRouter inktusRouter = new InktusSwapRouter(IPoolManager(address(manager)));
        (address token,,, PoolKey memory key) = _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 500), 0);

        // 19 wei buy at 5.30% total: with mulDivRoundingUp, 2 wei fee is collected (prevents dust fee evasion)
        vm.prank(alice);
        inktusRouter.swapExactIn{value: 19}(key, true, 19, 0, alice);
        assertEq(
            hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO)
                + hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO),
            2,
            "19-wei swap cannot evade fee"
        );

        // 2 wei buy at 5.30%: 1 wei fee collected, 1 wei swapped — does NOT revert
        vm.prank(alice);
        inktusRouter.swapExactIn{value: 2}(key, true, 2, 0, alice);
        assertEq(
            hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO)
                + hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO),
            3
        );

        // 1 wei buy at 5.30%: clamped cleanly so swap does NOT revert
        vm.prank(alice);
        inktusRouter.swapExactIn{value: 1}(key, true, 1, 0, alice);

        // Also test 0% creator-tax tiny swap (19 wei at 0.30% base fee => 1 wei to platform, no evasion)
        (,,, PoolKey memory zeroKey) = _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 0), 0);
        uint256 platBeforeTiny = hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO);
        vm.prank(alice);
        inktusRouter.swapExactIn{value: 19}(zeroKey, true, 19, 0, alice);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO) - platBeforeTiny, 1);

        // Normal buy + sell through InktusSwapRouter with slippage check
        vm.prank(alice);
        uint256 tokensOut = inktusRouter.swapExactIn{value: 0.1 ether}(key, true, 0.1 ether, 1, alice);
        assertGt(tokensOut, 0);

        vm.startPrank(alice);
        InktusToken(token).approve(address(inktusRouter), tokensOut);
        uint256 ethOut = inktusRouter.swapExactIn(key, false, tokensOut / 2, 1, alice);
        vm.stopPrank();
        assertGt(ethOut, 0);
    }

    function test_UnregisteredPool_HookIsHarmlessNoOp() public {
        // Deploy an external pool bypassing InktusFactory directly on PoolManager using InktusTaxHook
        PoolKey memory externalKey = PoolKey({
            currency0: Currency.wrap(address(lowQuote)),
            currency1: Currency.wrap(address(highQuote)),
            fee: 0,
            tickSpacing: TICK_SPACING,
            hooks: hook
        });
        manager.initialize(externalKey, TickMath.getSqrtPriceAtTick(0));
        assertFalse(hook.getPoolConfig(externalKey.toId()).isRegistered);

        // Even calling swap on unregistered pool charges 0 tax and never reverts inside the hook
        vm.startPrank(alice);
        lowQuote.approve(address(swapRouter), type(uint256).max);
        highQuote.approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();
        _swap(alice, externalKey, true, -1e15, 0);
        assertEq(hook.accruedFees(platform, Currency.wrap(address(lowQuote))), 0);
    }

    function test_PlatformFeeRecipientUpdate_PreservesOldAccrual() public {
        (,,, PoolKey memory key) = _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, 500), 0);
        _swap(alice, key, true, -1 ether, 1 ether); // 0.053 ETH fee -> 0.013 ETH to old platform

        address newPlatform = makeAddr("newPlatform");
        vm.prank(owner);
        hook.setPlatformFeeRecipient(newPlatform);

        _swap(alice, key, true, -1 ether, 1 ether); // 0.053 ETH fee -> 0.013 ETH to newPlatform

        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), 0.013 ether);
        assertEq(hook.accruedFees(newPlatform, CurrencyLibrary.ADDRESS_ZERO), 0.013 ether);

        uint256 oldBefore = platform.balance;
        vm.prank(platform);
        hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
        assertEq(platform.balance - oldBefore, 0.013 ether);

        uint256 newBefore = newPlatform.balance;
        vm.prank(newPlatform);
        hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
        assertEq(newPlatform.balance - newBefore, 0.013 ether);
    }

    // -------------------------------------------------------------------------
    // 11. Fuzz Tests (1,000 runs)
    // -------------------------------------------------------------------------

    function testFuzz_NativeEthBuySellTaxAccounting(uint16 baseFeeBps, uint16 taxBps, uint256 buyEth) public {
        baseFeeBps = uint16(bound(baseFeeBps, 0, 100));
        taxBps = uint16(bound(taxBps, 0, 500));
        buyEth = bound(buyEth, 1e14, 5 ether);

        vm.prank(owner);
        hook.setProtocolBaseFeeBps(baseFeeBps);

        (address token,,, PoolKey memory key) = _launch(creator, _defaultParams(CurrencyLibrary.ADDRESS_ZERO, taxBps), 0);

        _swap(alice, key, true, -int256(buyEth), buyEth);

        (, uint256 expectedCreaBuy, uint256 expectedPlatBuy) = _expectedSplit(buyEth, baseFeeBps, taxBps);
        assertEq(hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO), expectedCreaBuy);
        assertEq(hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO), expectedPlatBuy);

        // Sell half back
        uint256 tokBal = InktusToken(token).balanceOf(alice);
        if (tokBal > 1e6) {
            vm.prank(alice);
            InktusToken(token).approve(address(swapRouter), tokBal);
            _swap(alice, key, false, -int256(tokBal / 2), 0);
        }

        // Strict solvency invariant: ERC-6909 claim balance == creator + platform accruals
        address[] memory recips = new address[](2);
        recips[0] = creator;
        recips[1] = platform;
        _assertHookSolvency(CurrencyLibrary.ADDRESS_ZERO, recips);
        assertEq(hook.accruedFees(creator, Currency.wrap(token)), 0);
        assertEq(hook.accruedFees(platform, Currency.wrap(token)), 0);

        // Both can claim cleanly if > 0
        if (hook.accruedFees(creator, CurrencyLibrary.ADDRESS_ZERO) > 0) {
            vm.prank(creator);
            hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
        }
        if (hook.accruedFees(platform, CurrencyLibrary.ADDRESS_ZERO) > 0) {
            vm.prank(platform);
            hook.claimFees(CurrencyLibrary.ADDRESS_ZERO);
        }
        assertEq(manager.balanceOf(address(hook), CurrencyLibrary.ADDRESS_ZERO.toId()), 0);
    }

    function testFuzz_Erc20BothOrderingsTaxInQuoteOnly(bool useHighQuote, uint16 taxBps, uint256 buyAmt) public {
        taxBps = uint16(bound(taxBps, 0, 500));
        buyAmt = bound(buyAmt, 1e14, 20 ether);

        MockQuoteToken qTok = useHighQuote ? highQuote : lowQuote;
        Currency quote = Currency.wrap(address(qTok));

        (address token,,, PoolKey memory key) = _launch(creator, _defaultParams(quote, taxBps), 0);
        bool quoteIs0 = (key.currency0 == quote);
        assertEq(quoteIs0, !useHighQuote, "currency sorting sanity");

        vm.startPrank(alice);
        qTok.approve(address(swapRouter), type(uint256).max);
        InktusToken(token).approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();

        // Buy exact-in
        _swap(alice, key, quoteIs0, -int256(buyAmt), 0);

        // Sell half exact-in
        uint256 tokBal = InktusToken(token).balanceOf(alice);
        if (tokBal > 1e6) {
            _swap(alice, key, !quoteIs0, -int256(tokBal / 2), 0);
        }

        // Strict invariant: 100% of taxes in quoteCurrency, 0 in token, exact ERC-6909 solvency
        assertEq(hook.accruedFees(creator, Currency.wrap(token)), 0);
        assertEq(hook.accruedFees(platform, Currency.wrap(token)), 0);
        address[] memory recips = new address[](2);
        recips[0] = creator;
        recips[1] = platform;
        _assertHookSolvency(quote, recips);
    }
}
