// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {SafeCallback} from "@uniswap/v4-periphery/src/base/SafeCallback.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

import {InktusToken} from "./InktusToken.sol";
import {InktusTaxHook} from "./InktusTaxHook.sol";

/// @title InktusFactory
/// @notice 1-transaction direct Uniswap v4 token launcher with permanent single-sided LP lock and
///         optional atomic creator dev-buy.
/// @dev Strictly sorts `currency0 < currency1` and computes the proper single-sided tick range regardless
///      of whether `token` ends up as `currency0` or `currency1`. LP principal is owned directly by this
///      factory inside PoolManager with NO liquidity removal function (permanently locked).
contract InktusFactory is SafeCallback, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 public constant DEFAULT_TOTAL_SUPPLY = 1_000_000_000 * 1e18;
    int24 public constant DEFAULT_TICK_SPACING = 60;
    uint24 public constant MAX_LP_FEE = 10_000; // 1.00% cap on optional pool LP fee
    uint256 public constant MAX_NAME_LENGTH = 64;
    uint256 public constant MAX_SYMBOL_LENGTH = 16;
    uint256 public constant MAX_METADATA_LENGTH = 16_384;
    bytes32 public constant LP_SALT = bytes32(uint256(1));

    // -------------------------------------------------------------------------
    // Types
    // -------------------------------------------------------------------------
    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
        /// @notice Allowlisted quote currency (`CurrencyLibrary.ADDRESS_ZERO` for native ETH, or ERC-20 address).
        Currency quoteCurrency;
        /// @notice Initial launch tick in canonical quote-per-token units (`quote / token ≈ 1.0001^initialTick`).
        ///         Must be a multiple of `defaultTickSpacing` (e.g. `-207240` for ~1e-9 quote/token, i.e. 1 quote FDV
        ///         for 1B supply). Automatically inverted if `quoteCurrency < token`.
        int24 initialTick;
        /// @notice Optional creator swap tax in bps (`0`..`500`, i.e., 0%..5%). 80% creator / 20% platform.
        uint16 taxBps;
        /// @notice Recipient of the 80% creator tax share (defaults to `msg.sender` if zero).
        address taxRecipient;
        /// @notice Optional atomic dev-buy amount in `quoteCurrency` (for native ETH: must equal `msg.value - launchFee`;
        ///         for ERC-20 quote: pulled via `transferFrom(msg.sender)`).
        uint256 initialDevBuyAmount;
        /// @notice Slippage guard for the optional dev-buy (minimum tokens received).
        uint256 minDevBuyTokensOut;
        /// @notice Recipient of dev-buy tokens (defaults to `msg.sender` if zero).
        address devBuyRecipient;
    }

    struct LaunchedPool {
        address token;
        address creator;
        PoolKey poolKey;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        uint64 launchedAt;
    }

    struct UnlockPayload {
        uint8 action; // 1 = seed + optional dev buy, 2 = collect LP fees
        PoolKey key;
        address token;
        Currency quoteCurrency;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        uint256 devBuyAmount;
        uint256 minDevBuyTokensOut;
        address devBuyRecipient;
        address devBuyPayer;
        address feeReceiver;
    }

    // -------------------------------------------------------------------------
    // Storage
    // -------------------------------------------------------------------------
    InktusTaxHook public immutable taxHook;

    uint256 public launchFee;
    address public platformFeeRecipient;
    uint24 public defaultLpFee; // default 0 (traders pay only the transparent hook tax); configurable by owner
    int24 public defaultTickSpacing;

    mapping(Currency currency => bool allowed) public allowedQuoteCurrencies;
    mapping(PoolId poolId => LaunchedPool) internal _pools;
    mapping(address token => PoolId poolId) public tokenToPoolId;
    address[] public allTokens;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------
    event TokenLaunched(
        address indexed token,
        PoolId indexed poolId,
        Currency indexed quoteCurrency,
        address creator,
        string name,
        string symbol,
        string metadataURI,
        uint16 taxBps,
        address taxRecipient,
        int24 tickLower,
        int24 tickUpper,
        uint128 liquidity,
        uint256 devBuyTokensOut,
        uint256 timestamp
    );
    event QuoteCurrencyAllowed(Currency indexed currency, bool allowed);
    event LaunchFeeUpdated(uint256 fee);
    event PlatformFeeRecipientUpdated(address indexed recipient);
    event DefaultPoolTierUpdated(uint24 lpFee, int24 tickSpacing);
    event LpFeesCollected(PoolId indexed poolId, address indexed recipient, uint256 amount0, uint256 amount1);

    // -------------------------------------------------------------------------
    // Errors
    // -------------------------------------------------------------------------
    error ZeroAddress();
    error InvalidParams();
    error QuoteCurrencyNotAllowed();
    error InvalidTaxBps();
    error InvalidInitialTick();
    error InsufficientEthValue();
    error UnexpectedEthValue();
    error ZeroLiquidity();
    error SlippageExceeded(uint256 actualOut, uint256 minOut);
    error EthTransferFailed();
    error PoolNotFound();
    error OnlyTaxRecipientOrOwner();
    error InvalidPoolTier();

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------
    constructor(
        address owner_,
        IPoolManager poolManager_,
        InktusTaxHook taxHook_,
        address platformFeeRecipient_,
        uint256 launchFee_,
        uint24 defaultLpFee_,
        int24 defaultTickSpacing_
    ) SafeCallback(poolManager_) Ownable(owner_) {
        if (address(taxHook_) == address(0) || platformFeeRecipient_ == address(0)) revert ZeroAddress();
        if (defaultLpFee_ > MAX_LP_FEE || defaultTickSpacing_ <= 0 || defaultTickSpacing_ > 16384) {
            revert InvalidPoolTier();
        }
        taxHook = taxHook_;
        platformFeeRecipient = platformFeeRecipient_;
        launchFee = launchFee_;
        defaultLpFee = defaultLpFee_;
        defaultTickSpacing = defaultTickSpacing_;

        // Native ETH is allowlisted by default.
        allowedQuoteCurrencies[CurrencyLibrary.ADDRESS_ZERO] = true;
        emit QuoteCurrencyAllowed(CurrencyLibrary.ADDRESS_ZERO, true);
    }

    // -------------------------------------------------------------------------
    // Admin configuration
    // -------------------------------------------------------------------------

    function setAllowedQuoteCurrency(Currency currency, bool allowed) external onlyOwner {
        allowedQuoteCurrencies[currency] = allowed;
        emit QuoteCurrencyAllowed(currency, allowed);
    }

    function setLaunchFee(uint256 newFee) external onlyOwner {
        launchFee = newFee;
        emit LaunchFeeUpdated(newFee);
    }

    function setPlatformFeeRecipient(address newRecipient) external onlyOwner {
        if (newRecipient == address(0)) revert ZeroAddress();
        platformFeeRecipient = newRecipient;
        emit PlatformFeeRecipientUpdated(newRecipient);
    }

    function setDefaultPoolTier(uint24 newLpFee, int24 newTickSpacing) external onlyOwner {
        if (newLpFee > MAX_LP_FEE || newTickSpacing <= 0 || newTickSpacing > 16384) revert InvalidPoolTier();
        defaultLpFee = newLpFee;
        defaultTickSpacing = newTickSpacing;
        emit DefaultPoolTierUpdated(newLpFee, newTickSpacing);
    }

    // -------------------------------------------------------------------------
    // 1-tx Direct Uniswap v4 Token Launch
    // -------------------------------------------------------------------------

    /// @notice Deploy a tax-free InktusToken, initialize its Uniswap v4 pool with InktusTaxHook,
    ///         permanently lock 100% single-sided token liquidity, and optionally execute an atomic dev-buy.
    function launchToken(LaunchParams calldata params)
        external
        payable
        nonReentrant
        returns (address token, PoolId poolId, uint256 devBuyTokensOut)
    {
        _validateLaunchParams(params);

        // Validate ETH payment & pull ERC-20 dev-buy quote if applicable.
        bool isNativeQuote = params.quoteCurrency.isAddressZero();
        if (isNativeQuote) {
            uint256 requiredEth = launchFee + params.initialDevBuyAmount;
            if (msg.value != requiredEth) revert InsufficientEthValue();
        } else {
            if (msg.value != launchFee) revert UnexpectedEthValue();
            if (params.initialDevBuyAmount > 0) {
                IERC20(Currency.unwrap(params.quoteCurrency)).safeTransferFrom(
                    msg.sender, address(this), params.initialDevBuyAmount
                );
            }
        }

        // Route flat launch fee (if non-zero) to platformFeeRecipient.
        if (launchFee > 0) {
            _sendEth(platformFeeRecipient, launchFee);
        }

        address taxRecipient = params.taxRecipient == address(0) ? msg.sender : params.taxRecipient;
        address devBuyRecipient = params.devBuyRecipient == address(0) ? msg.sender : params.devBuyRecipient;

        // 1. Deploy InktusToken (fixed 1B supply minted to this factory).
        token = address(
            new InktusToken(params.name, params.symbol, params.metadataURI, msg.sender, DEFAULT_TOTAL_SUPPLY)
        );

        // 2. Strictly sort currencies (`currency0 < currency1`) and compute single-sided tick range.
        Currency tokenCurrency = Currency.wrap(token);
        bool tokenIsCurrency0 = Currency.unwrap(tokenCurrency) < Currency.unwrap(params.quoteCurrency);

        PoolKey memory key = PoolKey({
            currency0: tokenIsCurrency0 ? tokenCurrency : params.quoteCurrency,
            currency1: tokenIsCurrency0 ? params.quoteCurrency : tokenCurrency,
            fee: defaultLpFee,
            tickSpacing: defaultTickSpacing,
            hooks: IHooks(address(taxHook))
        });
        poolId = key.toId();

        (int24 startTick, int24 tickLower, int24 tickUpper, uint128 liquidity) =
            _computeSingleSidedRange(tokenIsCurrency0, params.initialTick, defaultTickSpacing, DEFAULT_TOTAL_SUPPLY);
        if (liquidity == 0) revert ZeroLiquidity();

        // 3. Register pool config on InktusTaxHook BEFORE initializing pool.
        taxHook.registerPool(key, token, params.quoteCurrency, params.taxBps, taxRecipient);

        // 4. Initialize Uniswap v4 pool at exact boundary tick so single-sided add requires 0 quote currency.
        uint160 initialSqrtPriceX96 = TickMath.getSqrtPriceAtTick(startTick);
        poolManager.initialize(key, initialSqrtPriceX96);

        // 5. Permanently lock liquidity + optionally perform atomic dev-buy inside a single PoolManager unlock.
        bytes memory result = poolManager.unlock(
            abi.encode(
                UnlockPayload({
                    action: 1,
                    key: key,
                    token: token,
                    quoteCurrency: params.quoteCurrency,
                    tickLower: tickLower,
                    tickUpper: tickUpper,
                    liquidity: liquidity,
                    devBuyAmount: params.initialDevBuyAmount,
                    minDevBuyTokensOut: params.minDevBuyTokensOut,
                    devBuyRecipient: devBuyRecipient,
                    devBuyPayer: msg.sender,
                    feeReceiver: address(0)
                })
            )
        );
        devBuyTokensOut = abi.decode(result, (uint256));

        // 6. Sweep any negligible single-sided rounding dust tokens out of factory so balance is 0.
        uint256 dust = IERC20(token).balanceOf(address(this));
        if (dust > 0) {
            IERC20(token).safeTransfer(DEAD, dust);
        }

        // 7. Record launched pool metadata.
        _pools[poolId] = LaunchedPool({
            token: token,
            creator: msg.sender,
            poolKey: key,
            tickLower: tickLower,
            tickUpper: tickUpper,
            liquidity: liquidity,
            launchedAt: uint64(block.timestamp)
        });
        tokenToPoolId[token] = poolId;
        allTokens.push(token);

        emit TokenLaunched(
            token,
            poolId,
            params.quoteCurrency,
            msg.sender,
            params.name,
            params.symbol,
            params.metadataURI,
            params.taxBps,
            taxRecipient,
            tickLower,
            tickUpper,
            liquidity,
            devBuyTokensOut,
            block.timestamp
        );
    }

    // -------------------------------------------------------------------------
    // Optional LP fee collection (principal is permanently locked; liquidityDelta == 0 only)
    // -------------------------------------------------------------------------

    /// @notice Collect accrued Uniswap v4 LP fees (when pool `fee > 0`) without touching locked principal.
    ///         Callable by the pool's current taxRecipient or the factory owner.
    function collectLpFees(PoolId poolId, address recipient)
        external
        nonReentrant
        returns (uint256 amount0, uint256 amount1)
    {
        if (recipient == address(0)) revert ZeroAddress();
        LaunchedPool storage lp = _pools[poolId];
        if (lp.token == address(0)) revert PoolNotFound();

        InktusTaxHook.PoolTaxConfig memory cfg = taxHook.getPoolConfig(poolId);
        if (msg.sender != cfg.taxRecipient && msg.sender != owner()) revert OnlyTaxRecipientOrOwner();

        bytes memory res = poolManager.unlock(
            abi.encode(
                UnlockPayload({
                    action: 2,
                    key: lp.poolKey,
                    token: lp.token,
                    quoteCurrency: cfg.quoteCurrency,
                    tickLower: lp.tickLower,
                    tickUpper: lp.tickUpper,
                    liquidity: 0,
                    devBuyAmount: 0,
                    minDevBuyTokensOut: 0,
                    devBuyRecipient: address(0),
                    devBuyPayer: address(0),
                    feeReceiver: recipient
                })
            )
        );
        (amount0, amount1) = abi.decode(res, (uint256, uint256));
        emit LpFeesCollected(poolId, recipient, amount0, amount1);
    }

    // -------------------------------------------------------------------------
    // SafeCallback (PoolManager unlock execution)
    // -------------------------------------------------------------------------

    function _unlockCallback(bytes calldata rawData) internal override returns (bytes memory) {
        UnlockPayload memory p = abi.decode(rawData, (UnlockPayload));

        if (p.action == 1) {
            return _executeSeedAndDevBuy(p);
        } else {
            return _executeCollectLpFees(p);
        }
    }

    function _executeSeedAndDevBuy(UnlockPayload memory p) internal returns (bytes memory) {
        // 1. Add permanent single-sided token liquidity.
        (BalanceDelta addDelta,) = poolManager.modifyLiquidity(
            p.key,
            ModifyLiquidityParams({
                tickLower: p.tickLower,
                tickUpper: p.tickUpper,
                liquidityDelta: int256(uint256(p.liquidity)),
                salt: LP_SALT
            }),
            ""
        );

        // Settle the owed token amount (strictly 0 quote currency is owed since startTick is at boundary).
        _settleOrTake(p.key.currency0, addDelta.amount0(), address(this));
        _settleOrTake(p.key.currency1, addDelta.amount1(), address(this));

        // 2. Optional atomic dev-buy (executes through InktusTaxHook so swap tax applies cleanly).
        uint256 devBuyTokensOut = 0;
        if (p.devBuyAmount > 0) {
            bool quoteIsCurrency0 = (p.key.currency0 == p.quoteCurrency);
            bool zeroForOne = quoteIsCurrency0; // buying token with quote

            BalanceDelta swapDelta = poolManager.swap(
                p.key,
                SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -int256(p.devBuyAmount), // exact-in quote
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                ""
            );

            int128 tokenDelta = quoteIsCurrency0 ? swapDelta.amount1() : swapDelta.amount0();
            if (tokenDelta <= 0) revert SlippageExceeded(0, p.minDevBuyTokensOut);
            devBuyTokensOut = uint256(uint128(tokenDelta));
            if (devBuyTokensOut < p.minDevBuyTokensOut) {
                revert SlippageExceeded(devBuyTokensOut, p.minDevBuyTokensOut);
            }

            // Settle quote input from factory (ETH / pulled ERC-20) and send bought tokens directly to devBuyRecipient.
            int128 quoteDelta = quoteIsCurrency0 ? swapDelta.amount0() : swapDelta.amount1();
            uint256 quoteSpent = quoteDelta < 0 ? uint256(uint128(-quoteDelta)) : 0;

            if (quoteIsCurrency0) {
                _settleOrTake(p.key.currency0, swapDelta.amount0(), address(this));
                _settleOrTake(p.key.currency1, swapDelta.amount1(), p.devBuyRecipient);
            } else {
                _settleOrTake(p.key.currency0, swapDelta.amount0(), p.devBuyRecipient);
                _settleOrTake(p.key.currency1, swapDelta.amount1(), address(this));
            }

            // Refund any unspent dev-buy quote (e.g. if swap hit price limit).
            if (p.devBuyAmount > quoteSpent) {
                uint256 refund = p.devBuyAmount - quoteSpent;
                if (p.quoteCurrency.isAddressZero()) {
                    _sendEth(p.devBuyPayer, refund);
                } else {
                    IERC20(Currency.unwrap(p.quoteCurrency)).safeTransfer(p.devBuyPayer, refund);
                }
            }
        }

        return abi.encode(devBuyTokensOut);
    }

    function _executeCollectLpFees(UnlockPayload memory p) internal returns (bytes memory) {
        // liquidityDelta == 0 collects accrued fees ONLY; locked principal can NEVER be withdrawn.
        (BalanceDelta delta,) = poolManager.modifyLiquidity(
            p.key,
            ModifyLiquidityParams({
                tickLower: p.tickLower,
                tickUpper: p.tickUpper,
                liquidityDelta: 0,
                salt: LP_SALT
            }),
            ""
        );

        uint256 amount0 = delta.amount0() > 0 ? uint256(uint128(delta.amount0())) : 0;
        uint256 amount1 = delta.amount1() > 0 ? uint256(uint128(delta.amount1())) : 0;

        if (amount0 > 0) poolManager.take(p.key.currency0, p.feeReceiver, amount0);
        if (amount1 > 0) poolManager.take(p.key.currency1, p.feeReceiver, amount1);

        return abi.encode(amount0, amount1);
    }

    function _settleOrTake(Currency currency, int128 delta, address takeRecipient) internal {
        if (delta < 0) {
            uint256 amountOwed = uint256(uint128(-delta));
            if (currency.isAddressZero()) {
                poolManager.settle{value: amountOwed}();
            } else {
                poolManager.sync(currency);
                IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), amountOwed);
                poolManager.settle();
            }
        } else if (delta > 0) {
            poolManager.take(currency, takeRecipient, uint256(uint128(delta)));
        }
    }

    // -------------------------------------------------------------------------
    // Internal helpers & math
    // -------------------------------------------------------------------------

    function _validateLaunchParams(LaunchParams calldata params) internal view {
        uint256 nameLen = bytes(params.name).length;
        uint256 symLen = bytes(params.symbol).length;
        if (nameLen == 0 || nameLen > MAX_NAME_LENGTH || symLen == 0 || symLen > MAX_SYMBOL_LENGTH) {
            revert InvalidParams();
        }
        if (bytes(params.metadataURI).length > MAX_METADATA_LENGTH) revert InvalidParams();
        if (!allowedQuoteCurrencies[params.quoteCurrency]) revert QuoteCurrencyNotAllowed();
        if (params.taxBps > taxHook.MAX_TAX_BPS()) revert InvalidTaxBps();
        if (params.initialDevBuyAmount > uint256(uint128(type(int128).max))) revert InvalidParams();

        int24 ts = defaultTickSpacing;
        int24 maxTick = _maxUsableTick(ts);
        if (params.initialTick % ts != 0 || params.initialTick <= -maxTick || params.initialTick >= maxTick) {
            revert InvalidInitialTick();
        }
    }

    /// @dev Computes `(startTick, tickLower, tickUpper, liquidity)` for 100% single-sided token liquidity
    ///      strictly respecting currency ordering (`currency0 < currency1`).
    function _computeSingleSidedRange(
        bool tokenIsCurrency0,
        int24 canonicalInitialTick,
        int24 tickSpacing,
        uint256 tokenAmount
    ) internal pure returns (int24 startTick, int24 tickLower, int24 tickUpper, uint128 liquidity) {
        int24 maxTick = _maxUsableTick(tickSpacing);
        int24 minTick = -maxTick;

        if (tokenIsCurrency0) {
            // Pool price = quote / token. Buys push price UP from startTick toward maxTick.
            // Position lies strictly at [startTick, maxTick] => requires ONLY currency0 (token).
            startTick = canonicalInitialTick;
            tickLower = startTick;
            tickUpper = maxTick;
            uint160 sqrtLower = TickMath.getSqrtPriceAtTick(tickLower);
            uint160 sqrtUpper = TickMath.getSqrtPriceAtTick(tickUpper);
            liquidity = LiquidityAmounts.getLiquidityForAmount0(sqrtLower, sqrtUpper, tokenAmount);
        } else {
            // Pool price = token / quote. Buys push price DOWN from startTick toward minTick.
            // Position lies strictly at [minTick, startTick] => requires ONLY currency1 (token).
            startTick = -canonicalInitialTick;
            tickLower = minTick;
            tickUpper = startTick;
            uint160 sqrtLower = TickMath.getSqrtPriceAtTick(tickLower);
            uint160 sqrtUpper = TickMath.getSqrtPriceAtTick(tickUpper);
            liquidity = LiquidityAmounts.getLiquidityForAmount1(sqrtLower, sqrtUpper, tokenAmount);
        }
    }

    function _maxUsableTick(int24 tickSpacing) internal pure returns (int24) {
        return (TickMath.MAX_TICK / tickSpacing) * tickSpacing;
    }

    function _sendEth(address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthTransferFailed();
    }

    // -------------------------------------------------------------------------
    // Discovery / View helpers
    // -------------------------------------------------------------------------

    function allTokensLength() external view returns (uint256) {
        return allTokens.length;
    }

    function getLaunchedPool(PoolId poolId) external view returns (LaunchedPool memory) {
        return _pools[poolId];
    }

    function getPoolByToken(address token) external view returns (LaunchedPool memory) {
        return _pools[tokenToPoolId[token]];
    }
}
