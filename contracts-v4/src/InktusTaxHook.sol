// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {BaseHook} from "@openzeppelin/uniswap-hooks/src/base/BaseHook.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {SafeCast} from "@uniswap/v4-core/src/libraries/SafeCast.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @title InktusTaxHook
/// @notice Shared Uniswap v4 hook that collects a mandatory protocol base swap fee (default 0.30%, owner-configurable
///         up to 1.00%, 100% to `platformFeeRecipient`) plus an optional creator swap tax (0%..5%, split 80% to the
///         pool's `taxRecipient` and 20% to `platformFeeRecipient`), strictly in the pool's quote currency on both
///         buys and sells.
/// @dev Fees are accrued as ERC-6909 claims inside PoolManager via `poolManager.mint`, avoiding external
///      transfers during swaps (zero reentrancy surface, immune to reverting ETH receivers). Recipients pull
///      their accrued fees at any time via `claimFees` or `claimFeesTo`.
contract InktusTaxHook is BaseHook, IUnlockCallback, Ownable, ReentrancyGuard {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using SafeCast for uint256;

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------
    uint16 public constant MAX_TAX_BPS = 500; // 5.00% hard cap on optional creator tax
    uint16 public constant PLATFORM_SHARE_BPS = 2_000; // 20% of creator tax goes to platform
    uint16 public constant DEFAULT_PROTOCOL_BASE_FEE_BPS = 30; // 0.30% default mandatory base swap fee
    uint16 public constant MAX_PROTOCOL_BASE_FEE_BPS = 100; // 1.00% hard cap on protocol base swap fee
    uint16 public constant BPS_DENOMINATOR = 10_000;

    // -------------------------------------------------------------------------
    // Types
    // -------------------------------------------------------------------------
    struct PoolTaxConfig {
        address token;
        Currency quoteCurrency;
        uint16 taxBps;
        address taxRecipient;
        bool isRegistered;
    }

    // -------------------------------------------------------------------------
    // Storage
    // -------------------------------------------------------------------------
    address public factory;
    // Packed in a single 32-byte storage slot (20 + 2 bytes) => zero extra SLOAD during swaps.
    address public platformFeeRecipient;
    uint16 public protocolBaseFeeBps;

    mapping(PoolId poolId => PoolTaxConfig) public poolConfigs;
    mapping(address recipient => mapping(Currency currency => uint256 amount)) public accruedFees;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------
    event FactorySet(address indexed factory);
    event PlatformFeeRecipientUpdated(address indexed oldRecipient, address indexed newRecipient);
    event ProtocolBaseFeeUpdated(uint16 oldFeeBps, uint16 newFeeBps);
    event PoolRegistered(
        PoolId indexed poolId,
        address indexed token,
        Currency indexed quoteCurrency,
        uint16 taxBps,
        address taxRecipient
    );
    event TaxCollected(
        PoolId indexed poolId,
        Currency indexed quoteCurrency,
        uint256 totalTax,
        uint256 creatorShare,
        uint256 platformShare
    );
    event TaxDecreased(PoolId indexed poolId, uint16 oldTaxBps, uint16 newTaxBps);
    event TaxRecipientUpdated(PoolId indexed poolId, address indexed oldRecipient, address indexed newRecipient);
    event FeesClaimed(address indexed account, address indexed to, Currency indexed currency, uint256 amount);

    // -------------------------------------------------------------------------
    // Errors
    // -------------------------------------------------------------------------
    error ZeroAddress();
    error OnlyFactory();
    error FactoryAlreadySet();
    error PoolAlreadyRegistered();
    error PoolNotRegistered();
    error InvalidTaxBps();
    error InvalidProtocolBaseFeeBps();
    error TaxCanOnlyDecrease();
    error OnlyTaxRecipient();
    error InvalidPoolCurrencies();
    error InvalidSwapAmount();
    error TaxOverflow();
    error NothingToClaim();

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------
    constructor(IPoolManager poolManager_, address owner_, address platformFeeRecipient_)
        BaseHook(poolManager_)
        Ownable(owner_)
    {
        if (platformFeeRecipient_ == address(0)) revert ZeroAddress();
        platformFeeRecipient = platformFeeRecipient_;
        protocolBaseFeeBps = DEFAULT_PROTOCOL_BASE_FEE_BPS;
    }

    // -------------------------------------------------------------------------
    // Hook permissions (strictly minimal)
    // -------------------------------------------------------------------------
    function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: false,
            afterInitialize: false,
            beforeAddLiquidity: false,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: false,
            afterRemoveLiquidity: false,
            beforeSwap: true,
            afterSwap: true,
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: true,
            afterSwapReturnDelta: true,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    // -------------------------------------------------------------------------
    // Admin / Factory registration
    // -------------------------------------------------------------------------

    /// @notice One-time wiring linking this hook to InktusFactory.
    function setFactory(address factory_) external onlyOwner {
        if (factory != address(0)) revert FactoryAlreadySet();
        if (factory_ == address(0)) revert ZeroAddress();
        factory = factory_;
        emit FactorySet(factory_);
    }

    /// @notice Update recipient for future platform fee accruals. Existing accruals remain claimable by old recipient.
    function setPlatformFeeRecipient(address newRecipient) external onlyOwner {
        if (newRecipient == address(0)) revert ZeroAddress();
        address old = platformFeeRecipient;
        platformFeeRecipient = newRecipient;
        emit PlatformFeeRecipientUpdated(old, newRecipient);
    }

    /// @notice Update the mandatory protocol base swap fee (0..100 bps, i.e., 0%..1.00%), accrued 100% to
    ///         `platformFeeRecipient` on every swap of every registered Inktus pool.
    function setProtocolBaseFeeBps(uint16 newFeeBps) external onlyOwner {
        if (newFeeBps > MAX_PROTOCOL_BASE_FEE_BPS) revert InvalidProtocolBaseFeeBps();
        uint16 old = protocolBaseFeeBps;
        protocolBaseFeeBps = newFeeBps;
        emit ProtocolBaseFeeUpdated(old, newFeeBps);
    }

    /// @notice Register a newly launched pool's tax configuration. Callable once per PoolId by InktusFactory only.
    function registerPool(
        PoolKey calldata key,
        address token,
        Currency quoteCurrency,
        uint16 taxBps,
        address taxRecipient
    ) external {
        if (msg.sender != factory) revert OnlyFactory();
        if (token == address(0) || taxRecipient == address(0)) revert ZeroAddress();
        if (taxBps > MAX_TAX_BPS) revert InvalidTaxBps();
        if (address(key.hooks) != address(this)) revert InvalidPool();

        Currency tokenCurrency = Currency.wrap(token);
        bool validPair = (key.currency0 == tokenCurrency && key.currency1 == quoteCurrency)
            || (key.currency0 == quoteCurrency && key.currency1 == tokenCurrency);
        if (!validPair) revert InvalidPoolCurrencies();

        PoolId poolId = key.toId();
        if (poolConfigs[poolId].isRegistered) revert PoolAlreadyRegistered();

        poolConfigs[poolId] = PoolTaxConfig({
            token: token,
            quoteCurrency: quoteCurrency,
            taxBps: taxBps,
            taxRecipient: taxRecipient,
            isRegistered: true
        });

        emit PoolRegistered(poolId, token, quoteCurrency, taxBps, taxRecipient);
    }

    // -------------------------------------------------------------------------
    // Creator controls (monotonic decrease only)
    // -------------------------------------------------------------------------

    /// @notice Permanently decrease the optional creator swap tax for a pool. Tax can never be increased.
    function decreaseTax(PoolId poolId, uint16 newTaxBps) external {
        PoolTaxConfig storage cfg = poolConfigs[poolId];
        if (!cfg.isRegistered) revert PoolNotRegistered();
        if (msg.sender != cfg.taxRecipient) revert OnlyTaxRecipient();
        if (newTaxBps >= cfg.taxBps) revert TaxCanOnlyDecrease();

        uint16 oldTaxBps = cfg.taxBps;
        cfg.taxBps = newTaxBps;
        emit TaxDecreased(poolId, oldTaxBps, newTaxBps);
    }

    /// @notice Update the creator tax recipient for future swaps. Previous recipient can still claim past accruals.
    function updateTaxRecipient(PoolId poolId, address newRecipient) external {
        if (newRecipient == address(0)) revert ZeroAddress();
        PoolTaxConfig storage cfg = poolConfigs[poolId];
        if (!cfg.isRegistered) revert PoolNotRegistered();
        if (msg.sender != cfg.taxRecipient) revert OnlyTaxRecipient();

        address oldRecipient = cfg.taxRecipient;
        cfg.taxRecipient = newRecipient;
        emit TaxRecipientUpdated(poolId, oldRecipient, newRecipient);
    }

    // -------------------------------------------------------------------------
    // Fee claims (pull pattern via PoolManager unlock + ERC-6909 burn + take)
    // -------------------------------------------------------------------------

    /// @notice Claim all accrued fees in `currency` to `msg.sender`.
    function claimFees(Currency currency) external nonReentrant returns (uint256 amount) {
        amount = _claim(msg.sender, msg.sender, currency);
    }

    /// @notice Claim all accrued fees in `currency` to a custom `to` address (protects smart-contract recipients).
    function claimFeesTo(Currency currency, address to) external nonReentrant returns (uint256 amount) {
        if (to == address(0)) revert ZeroAddress();
        amount = _claim(msg.sender, to, currency);
    }

    function _claim(address account, address to, Currency currency) internal returns (uint256 amount) {
        amount = accruedFees[account][currency];
        if (amount == 0) revert NothingToClaim();

        accruedFees[account][currency] = 0;
        poolManager.unlock(abi.encode(currency, to, amount));

        emit FeesClaimed(account, to, currency, amount);
    }

    /// @inheritdoc IUnlockCallback
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        (Currency currency, address to, uint256 amount) = abi.decode(data, (Currency, address, uint256));
        poolManager.burn(address(this), currency.toId(), amount);
        poolManager.take(currency, to, amount);
        return "";
    }

    // -------------------------------------------------------------------------
    // Uniswap v4 Hook Callbacks
    // -------------------------------------------------------------------------

    /// @dev Charges combined swap fee (protocolBaseFeeBps + cfg.taxBps) in `beforeSwap` whenever the quote currency
    ///      is the specified currency:
    ///      - Buy Exact-In  (quote -> token, amountSpecified < 0): takes fee from quote input before pool executes.
    ///      - Sell Exact-Out (token -> quote, amountSpecified > 0): adds fee onto pool quote output so trader gets exact out.
    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId poolId = key.toId();
        PoolTaxConfig storage cfg = poolConfigs[poolId];
        if (!cfg.isRegistered) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        uint16 baseFeeBps = protocolBaseFeeBps;
        uint16 creatorTaxBps = cfg.taxBps;
        uint256 totalBps = uint256(baseFeeBps) + uint256(creatorTaxBps);
        if (totalBps == 0) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        bool quoteIsCurrency0 = (key.currency0 == cfg.quoteCurrency);
        bool specifiedIsCurrency0 = (params.amountSpecified < 0) == params.zeroForOne;

        // Only collect in beforeSwap when quoteCurrency is the specified currency.
        if (specifiedIsCurrency0 != quoteIsCurrency0) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        if (params.amountSpecified == type(int256).min) revert InvalidSwapAmount();
        bool isExactIn = params.amountSpecified < 0;
        uint256 baseAmount = isExactIn ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);

        // Round UP to prevent tiny-swap fee evasion while clamping 1-wei exact-in so tiny swaps never revert.
        uint256 totalTax = FullMath.mulDivRoundingUp(baseAmount, totalBps, BPS_DENOMINATOR);
        if (isExactIn && totalTax >= baseAmount) {
            totalTax = baseAmount > 1 ? baseAmount - 1 : 0;
        }
        if (totalTax == 0) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }
        if (totalTax > uint128(type(int128).max)) revert TaxOverflow();
        if (!isExactIn && baseAmount > uint256(type(int256).max) - totalTax) revert TaxOverflow();

        _collectAndSplit(poolId, cfg, totalTax, baseFeeBps, creatorTaxBps);

        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(totalTax.toInt128(), 0), 0);
    }

    /// @dev Charges combined swap fee (protocolBaseFeeBps + cfg.taxBps) in `afterSwap` whenever the quote currency
    ///      is the unspecified currency:
    ///      - Sell Exact-In (token -> quote, amountSpecified < 0): taxes actual quote output (safe on partial fills).
    ///      - Buy Exact-Out (quote -> token, amountSpecified > 0): taxes actual quote input required by the pool.
    function _afterSwap(address, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        PoolId poolId = key.toId();
        PoolTaxConfig storage cfg = poolConfigs[poolId];
        if (!cfg.isRegistered) {
            return (IHooks.afterSwap.selector, 0);
        }

        uint16 baseFeeBps = protocolBaseFeeBps;
        uint16 creatorTaxBps = cfg.taxBps;
        uint256 totalBps = uint256(baseFeeBps) + uint256(creatorTaxBps);
        if (totalBps == 0) {
            return (IHooks.afterSwap.selector, 0);
        }

        bool quoteIsCurrency0 = (key.currency0 == cfg.quoteCurrency);
        bool specifiedIsCurrency0 = (params.amountSpecified < 0) == params.zeroForOne;

        // Only collect in afterSwap when quoteCurrency is the unspecified currency.
        if (specifiedIsCurrency0 == quoteIsCurrency0) {
            return (IHooks.afterSwap.selector, 0);
        }

        int128 quoteDelta = quoteIsCurrency0 ? delta.amount0() : delta.amount1();
        if (quoteDelta == 0) return (IHooks.afterSwap.selector, 0);
        if (quoteDelta == type(int128).min) revert TaxOverflow();

        uint256 baseAmount = quoteDelta > 0 ? uint256(uint128(quoteDelta)) : uint256(uint128(-quoteDelta));
        // Round UP to prevent tiny-swap fee evasion; clamp to baseAmount on sell so seller never owes quote.
        uint256 totalTax = FullMath.mulDivRoundingUp(baseAmount, totalBps, BPS_DENOMINATOR);
        if (quoteDelta > 0 && totalTax > baseAmount) totalTax = baseAmount;
        if (totalTax == 0) return (IHooks.afterSwap.selector, 0);
        if (totalTax > uint128(type(int128).max)) revert TaxOverflow();

        _collectAndSplit(poolId, cfg, totalTax, baseFeeBps, creatorTaxBps);

        return (IHooks.afterSwap.selector, totalTax.toInt128());
    }

    // -------------------------------------------------------------------------
    // Internal accounting
    // -------------------------------------------------------------------------

    function _collectAndSplit(
        PoolId poolId,
        PoolTaxConfig storage cfg,
        uint256 totalTax,
        uint16 baseFeeBps,
        uint16 creatorTaxBps
    ) internal {
        Currency quote = cfg.quoteCurrency;
        // Mint ERC-6909 claim inside PoolManager to settle hook's positive delta without external transfers.
        poolManager.mint(address(this), quote.toId(), totalTax);

        uint256 platformShare;
        uint256 creatorShare;

        if (creatorTaxBps == 0) {
            // 100% of mandatory protocol base fee accrues to platformFeeRecipient.
            platformShare = totalTax;
        } else {
            // Platform gets 100% of baseFeeBps + 20% of creatorTaxBps; creator gets 80% of creatorTaxBps.
            uint256 totalBps = uint256(baseFeeBps) + uint256(creatorTaxBps);
            uint256 platformNumerator =
                uint256(baseFeeBps) * BPS_DENOMINATOR + uint256(creatorTaxBps) * PLATFORM_SHARE_BPS;
            platformShare = FullMath.mulDiv(totalTax, platformNumerator, totalBps * BPS_DENOMINATOR);
            creatorShare = totalTax - platformShare;
        }

        if (creatorShare > 0) accruedFees[cfg.taxRecipient][quote] += creatorShare;
        if (platformShare > 0) accruedFees[platformFeeRecipient][quote] += platformShare;

        emit TaxCollected(poolId, quote, totalTax, creatorShare, platformShare);
    }

    // -------------------------------------------------------------------------
    // View helpers
    // -------------------------------------------------------------------------

    function getPoolConfig(PoolId poolId) external view returns (PoolTaxConfig memory) {
        return poolConfigs[poolId];
    }

    /// @notice Returns `(totalBps, baseFeeBps, creatorTaxBps)` currently active for a pool (all 0 if unregistered).
    function getEffectiveFeeBps(PoolId poolId)
        external
        view
        returns (uint16 totalBps, uint16 baseFeeBps, uint16 creatorTaxBps)
    {
        PoolTaxConfig storage cfg = poolConfigs[poolId];
        if (!cfg.isRegistered) return (0, 0, 0);
        baseFeeBps = protocolBaseFeeBps;
        creatorTaxBps = cfg.taxBps;
        totalBps = baseFeeBps + creatorTaxBps;
    }
}
