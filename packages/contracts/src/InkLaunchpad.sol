// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {LaunchpadToken} from "./LaunchpadToken.sol";
import {ILiquidityMigrator} from "./interfaces/ILiquidityMigrator.sol";

/// @title InkLaunchpad
/// @notice Fair-launch token factory with virtual constant-product bonding curves on Ink L2.
///
/// Curve model (per token), x = virtual ETH reserve, y = virtual token reserve, x * y = k:
///   - x0 = virtualEthReserve (e.g. 1.5 ETH)
///   - y0 = CURVE_SUPPLY * (x0 + T) / T, where T = graduation threshold.
///     This guarantees that selling exactly CURVE_SUPPLY (800M) tokens raises exactly T ETH.
///   - All divisions round in favour of the pool, so k never decreases.
///
/// On graduation (real ETH raised >= T) trading is locked and the raised ETH plus up to
/// LIQUIDITY_SUPPLY (200M) tokens are handed to an ILiquidityMigrator. The token amount is chosen so the
/// DEX opens at (or above) the final curve price; any reserved tokens not needed are burned.
contract InkLaunchpad is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------
    // Constants
    // ---------------------------------------------------------------------
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 * 1e18;
    uint256 public constant CURVE_SUPPLY = 800_000_000 * 1e18;
    uint256 public constant LIQUIDITY_SUPPLY = 200_000_000 * 1e18;
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_TRADE_FEE_BPS = 500; // 5% hard cap
    uint256 public constant MAX_NAME_LENGTH = 64;
    uint256 public constant MAX_SYMBOL_LENGTH = 16;
    uint256 public constant MAX_METADATA_LENGTH = 16_384;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------
    struct Curve {
        address creator;
        uint64 createdAt;
        bool graduated;
        bool migrated;
        uint256 virtualEth; // current virtual ETH reserve (x)
        uint256 virtualToken; // current virtual token reserve (y)
        uint256 realEth; // ETH actually held for this curve (excl. fees)
        uint256 realTokens; // curve tokens still available for sale
        uint256 graduationThreshold; // T for this curve
        address pool; // liquidity destination after migration
    }

    struct TokenInfo {
        address token;
        string name;
        string symbol;
        string metadataURI;
        Curve curve;
        uint256 price; // wei per 1e18 token units
        uint256 marketCap; // wei, fully diluted
        uint256 progressBps; // 0..10_000
    }

    // ---------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------
    address public feeRecipient;
    uint256 public creationFee;
    uint256 public tradeFeeBps = 100; // 1%
    uint256 public virtualEthReserve; // applied to new tokens
    uint256 public graduationThreshold; // applied to new tokens
    ILiquidityMigrator public migrator;

    mapping(address token => Curve) internal _curves;
    address[] public allTokens;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------
    event TokenCreated(
        address indexed token,
        address indexed creator,
        string name,
        string symbol,
        string metadataURI,
        uint256 timestamp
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
    event LiquidityMigrated(address indexed token, address indexed pool, uint256 ethLiquidity, uint256 tokenLiquidity);
    event MigrationFailed(address indexed token, bytes reason);
    event FeeRecipientUpdated(address feeRecipient);
    event CreationFeeUpdated(uint256 fee);
    event TradeFeeUpdated(uint256 feeBps);
    event CurveParamsUpdated(uint256 virtualEthReserve, uint256 graduationThreshold);
    event MigratorUpdated(address migrator);

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------
    error ZeroAddress();
    error InvalidParams();
    error InsufficientCreationFee();
    error UnknownToken();
    error AlreadyGraduated();
    error NotGraduated();
    error AlreadyMigrated();
    error ZeroAmount();
    error SlippageExceeded(uint256 amountOut, uint256 minAmountOut);
    error InsufficientLiquidity();
    error EthTransferFailed();
    error FeeTooHigh();

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------
    constructor(
        address owner_,
        address feeRecipient_,
        ILiquidityMigrator migrator_,
        uint256 creationFee_,
        uint256 virtualEthReserve_,
        uint256 graduationThreshold_
    ) Ownable(owner_) {
        if (feeRecipient_ == address(0) || address(migrator_) == address(0)) revert ZeroAddress();
        if (virtualEthReserve_ == 0 || graduationThreshold_ == 0) revert InvalidParams();
        feeRecipient = feeRecipient_;
        migrator = migrator_;
        creationFee = creationFee_;
        virtualEthReserve = virtualEthReserve_;
        graduationThreshold = graduationThreshold_;
    }

    // ---------------------------------------------------------------------
    // Token creation
    // ---------------------------------------------------------------------

    /// @notice Launch a new token. Any ETH above `creationFee` is used as the creator's initial buy.
    /// @dev No slippage parameter is needed for the dev-buy: the curve is brand new and cannot be
    ///      touched by anyone else before this call completes.
    function createToken(string calldata name, string calldata symbol, string calldata metadataURI)
        external
        payable
        nonReentrant
        returns (address token)
    {
        _validateParams(name, symbol, metadataURI);
        if (msg.value < creationFee) revert InsufficientCreationFee();

        token = _deployToken(name, symbol, metadataURI);
        _initCurve(token);

        emit TokenCreated(token, msg.sender, name, symbol, metadataURI, block.timestamp);

        if (creationFee > 0) _sendEth(feeRecipient, creationFee);

        uint256 devBuy = msg.value - creationFee;
        if (devBuy > 0) _buy(token, devBuy, 0);
    }

    function _validateParams(string calldata name, string calldata symbol, string calldata metadataURI)
        internal
        pure
    {
        uint256 nameLen = bytes(name).length;
        uint256 symLen = bytes(symbol).length;
        if (nameLen == 0 || nameLen > MAX_NAME_LENGTH || symLen == 0 || symLen > MAX_SYMBOL_LENGTH) {
            revert InvalidParams();
        }
        if (bytes(metadataURI).length > MAX_METADATA_LENGTH) revert InvalidParams();
    }

    function _deployToken(string calldata name, string calldata symbol, string calldata metadataURI)
        internal
        returns (address token)
    {
        // Predict the token address so the migrator can tell us the future pool up front.
        address predicted = _predictNextToken();
        address pool = migrator.poolFor(predicted);
        token = address(new LaunchpadToken(name, symbol, metadataURI, msg.sender, pool, TOTAL_SUPPLY));
        // Sanity: prediction must match (CREATE address depends only on deployer + nonce).
        if (token != predicted) revert InvalidParams();
    }

    function _initCurve(address token) internal {
        uint256 x0 = virtualEthReserve;
        uint256 T = graduationThreshold;
        uint256 y0 = Math.mulDiv(CURVE_SUPPLY, x0 + T, T);

        _curves[token] = Curve({
            creator: msg.sender,
            createdAt: uint64(block.timestamp),
            graduated: false,
            migrated: false,
            virtualEth: x0,
            virtualToken: y0,
            realEth: 0,
            realTokens: CURVE_SUPPLY,
            graduationThreshold: T,
            pool: address(0)
        });
        allTokens.push(token);
    }

    // ---------------------------------------------------------------------
    // Trading
    // ---------------------------------------------------------------------

    /// @notice Buy tokens with ETH along the bonding curve.
    /// @param minTokensOut Minimum tokens to receive (slippage protection).
    function buy(address token, uint256 minTokensOut) external payable nonReentrant returns (uint256 tokensOut) {
        if (msg.value == 0) revert ZeroAmount();
        tokensOut = _buy(token, msg.value, minTokensOut);
    }

    /// @notice Sell tokens back into the bonding curve for ETH. No approval required.
    /// @param minEthOut Minimum ETH (after fees) to receive (slippage protection).
    function sell(address token, uint256 tokensIn, uint256 minEthOut)
        external
        nonReentrant
        returns (uint256 ethOut)
    {
        if (tokensIn == 0) revert ZeroAmount();
        Curve storage c = _activeCurve(token);

        (uint256 grossEth, uint256 fee) = _sellAmounts(c, tokensIn);
        ethOut = grossEth - fee;
        if (ethOut == 0) revert ZeroAmount();
        if (ethOut < minEthOut) revert SlippageExceeded(ethOut, minEthOut);

        // Effects
        c.virtualToken += tokensIn;
        c.virtualEth -= grossEth;
        c.realTokens += tokensIn;
        c.realEth -= grossEth;

        // Interactions
        IERC20(token).safeTransferFrom(msg.sender, address(this), tokensIn);
        if (fee > 0) _sendEth(feeRecipient, fee);
        _sendEth(msg.sender, ethOut);

        emit Trade(token, msg.sender, false, ethOut, tokensIn, _price(c), block.timestamp);
    }

    function _buy(address token, uint256 ethIn, uint256 minTokensOut) internal returns (uint256 tokensOut) {
        Curve storage c = _activeCurve(token);

        uint256 netEth;
        uint256 fee;
        uint256 refund;
        (tokensOut, netEth, fee, refund) = _buyAmounts(c, ethIn);
        if (tokensOut == 0) revert ZeroAmount();
        if (tokensOut < minTokensOut) revert SlippageExceeded(tokensOut, minTokensOut);

        // Effects
        c.virtualEth += netEth;
        c.virtualToken -= tokensOut;
        c.realEth += netEth;
        c.realTokens -= tokensOut;
        bool graduates = c.realEth >= c.graduationThreshold;
        if (graduates) c.graduated = true;

        // Interactions
        IERC20(token).safeTransfer(msg.sender, tokensOut);
        if (fee > 0) _sendEth(feeRecipient, fee);
        if (refund > 0) _sendEth(msg.sender, refund);

        emit Trade(token, msg.sender, true, netEth + fee, tokensOut, _price(c), block.timestamp);

        if (graduates) _graduate(token, c);
    }

    // ---------------------------------------------------------------------
    // Graduation
    // ---------------------------------------------------------------------

    function _graduate(address token, Curve storage c) internal {
        uint256 ethLiquidity = c.realEth;
        // Price-continuous liquidity: tokens = ETH / finalPrice = realEth * y / x, capped at the reserve.
        uint256 tokenLiquidity = Math.min(LIQUIDITY_SUPPLY, Math.mulDiv(ethLiquidity, c.virtualToken, c.virtualEth));
        uint256 burnAmount = (LIQUIDITY_SUPPLY - tokenLiquidity) + c.realTokens;
        c.realTokens = 0;

        LaunchpadToken(token).markGraduated();
        if (burnAmount > 0) LaunchpadToken(token).burn(burnAmount);

        emit TokenGraduated(token, ethLiquidity, tokenLiquidity);
        _migrate(token, c, ethLiquidity, tokenLiquidity);
    }

    /// @dev Migration failures must not brick the graduating buy; funds stay here and the owner can retry.
    function _migrate(address token, Curve storage c, uint256 ethLiquidity, uint256 tokenLiquidity) internal {
        ILiquidityMigrator m = migrator;
        IERC20(token).forceApprove(address(m), tokenLiquidity);
        try m.migrate{value: ethLiquidity}(token, tokenLiquidity) returns (address pool) {
            c.migrated = true;
            c.pool = pool;
            c.realEth = 0;
            emit LiquidityMigrated(token, pool, ethLiquidity, tokenLiquidity);
        } catch (bytes memory reason) {
            IERC20(token).forceApprove(address(m), 0);
            emit MigrationFailed(token, reason);
        }
    }

    /// @notice Retry liquidity migration for a graduated token whose migration failed.
    function retryMigration(address token) external onlyOwner nonReentrant {
        Curve storage c = _curves[token];
        if (c.creator == address(0)) revert UnknownToken();
        if (!c.graduated) revert NotGraduated();
        if (c.migrated) revert AlreadyMigrated();
        uint256 tokenLiquidity = IERC20(token).balanceOf(address(this));
        _migrate(token, c, c.realEth, tokenLiquidity);
        if (!c.migrated) revert InsufficientLiquidity();
    }

    // ---------------------------------------------------------------------
    // Quotes & views
    // ---------------------------------------------------------------------

    /// @notice Quote a buy. Returns tokens out, protocol fee, and ETH refunded if the buy hits graduation.
    function getBuyQuote(address token, uint256 ethIn)
        external
        view
        returns (uint256 tokensOut, uint256 fee, uint256 refund)
    {
        Curve storage c = _activeCurveView(token);
        (tokensOut,, fee, refund) = _buyAmounts(c, ethIn);
    }

    /// @notice Quote a sell. Returns ETH out (after fee) and protocol fee.
    function getSellQuote(address token, uint256 tokensIn) external view returns (uint256 ethOut, uint256 fee) {
        Curve storage c = _activeCurveView(token);
        uint256 gross;
        (gross, fee) = _sellAmounts(c, tokensIn);
        ethOut = gross - fee;
    }

    function getCurve(address token) external view returns (Curve memory) {
        return _curves[token];
    }

    function allTokensLength() external view returns (uint256) {
        return allTokens.length;
    }

    /// @notice Current spot price in wei per whole token (1e18 units).
    function currentPrice(address token) public view returns (uint256) {
        Curve storage c = _curves[token];
        if (c.creator == address(0)) revert UnknownToken();
        return _price(c);
    }

    function marketCap(address token) public view returns (uint256) {
        return Math.mulDiv(currentPrice(token), TOTAL_SUPPLY, 1e18);
    }

    function progressBps(address token) public view returns (uint256) {
        Curve storage c = _curves[token];
        if (c.creator == address(0)) revert UnknownToken();
        if (c.graduated) return BPS;
        return Math.min(BPS, (c.realEth * BPS) / c.graduationThreshold);
    }

    /// @notice Paginated token list, newest first.
    function getTokens(uint256 offset, uint256 limit) public view returns (address[] memory tokens) {
        uint256 len = allTokens.length;
        if (offset >= len) return new address[](0);
        uint256 n = Math.min(limit, len - offset);
        tokens = new address[](n);
        for (uint256 i; i < n; ++i) {
            tokens[i] = allTokens[len - 1 - offset - i];
        }
    }

    /// @notice Batched token info (newest first) for discovery UIs.
    function getTokenInfos(uint256 offset, uint256 limit) external view returns (TokenInfo[] memory infos) {
        address[] memory tokens = getTokens(offset, limit);
        infos = new TokenInfo[](tokens.length);
        for (uint256 i; i < tokens.length; ++i) {
            infos[i] = getTokenInfo(tokens[i]);
        }
    }

    function getTokenInfo(address token) public view returns (TokenInfo memory info) {
        Curve storage c = _curves[token];
        if (c.creator == address(0)) revert UnknownToken();
        LaunchpadToken t = LaunchpadToken(token);
        uint256 p = _price(c);
        info = TokenInfo({
            token: token,
            name: t.name(),
            symbol: t.symbol(),
            metadataURI: t.metadataURI(),
            curve: c,
            price: p,
            marketCap: Math.mulDiv(p, TOTAL_SUPPLY, 1e18),
            progressBps: progressBps(token)
        });
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setFeeRecipient(address feeRecipient_) external onlyOwner {
        if (feeRecipient_ == address(0)) revert ZeroAddress();
        feeRecipient = feeRecipient_;
        emit FeeRecipientUpdated(feeRecipient_);
    }

    function setCreationFee(uint256 fee) external onlyOwner {
        creationFee = fee;
        emit CreationFeeUpdated(fee);
    }

    function setTradeFeeBps(uint256 feeBps) external onlyOwner {
        if (feeBps > MAX_TRADE_FEE_BPS) revert FeeTooHigh();
        tradeFeeBps = feeBps;
        emit TradeFeeUpdated(feeBps);
    }

    /// @notice Curve params only affect tokens created afterwards.
    function setCurveParams(uint256 virtualEthReserve_, uint256 graduationThreshold_) external onlyOwner {
        if (virtualEthReserve_ == 0 || graduationThreshold_ == 0) revert InvalidParams();
        virtualEthReserve = virtualEthReserve_;
        graduationThreshold = graduationThreshold_;
        emit CurveParamsUpdated(virtualEthReserve_, graduationThreshold_);
    }

    function setMigrator(ILiquidityMigrator migrator_) external onlyOwner {
        if (address(migrator_) == address(0)) revert ZeroAddress();
        migrator = migrator_;
        emit MigratorUpdated(address(migrator_));
    }

    // ---------------------------------------------------------------------
    // Internal math
    // ---------------------------------------------------------------------

    function _buyAmounts(Curve storage c, uint256 ethIn)
        internal
        view
        returns (uint256 tokensOut, uint256 netEth, uint256 fee, uint256 refund)
    {
        if (ethIn == 0) return (0, 0, 0, 0);
        uint256 feeBps = tradeFeeBps;
        fee = (ethIn * feeBps) / BPS;
        netEth = ethIn - fee;

        uint256 remainingEth = c.graduationThreshold - c.realEth;
        if (netEth >= remainingEth) {
            // Graduating buy: take only what's needed, sell all remaining curve tokens, refund the rest.
            netEth = remainingEth;
            tokensOut = c.realTokens;
            fee = Math.mulDiv(netEth, feeBps, BPS - feeBps, Math.Rounding.Ceil);
            if (netEth + fee > ethIn) fee = ethIn - netEth;
            refund = ethIn - netEth - fee;
        } else {
            uint256 x = c.virtualEth;
            uint256 y = c.virtualToken;
            uint256 newX = x + netEth;
            uint256 newY = Math.mulDiv(x, y, newX, Math.Rounding.Ceil);
            tokensOut = y - newY;
            if (tokensOut > c.realTokens) tokensOut = c.realTokens;
        }
    }

    function _sellAmounts(Curve storage c, uint256 tokensIn) internal view returns (uint256 grossEth, uint256 fee) {
        if (tokensIn == 0) return (0, 0);
        uint256 x = c.virtualEth;
        uint256 y = c.virtualToken;
        uint256 newY = y + tokensIn;
        uint256 newX = Math.mulDiv(x, y, newY, Math.Rounding.Ceil);
        grossEth = x - newX;
        if (grossEth > c.realEth) grossEth = c.realEth;
        fee = (grossEth * tradeFeeBps) / BPS;
    }

    function _price(Curve storage c) internal view returns (uint256) {
        return Math.mulDiv(c.virtualEth, 1e18, c.virtualToken);
    }

    function _activeCurve(address token) internal view returns (Curve storage c) {
        c = _curves[token];
        if (c.creator == address(0)) revert UnknownToken();
        if (c.graduated) revert AlreadyGraduated();
    }

    function _activeCurveView(address token) internal view returns (Curve storage c) {
        return _activeCurve(token);
    }

    function _sendEth(address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthTransferFailed();
    }

    /// @dev CREATE address of the next contract deployed by this launchpad.
    /// forge-lint: disable-start(unsafe-typecast) — every cast below is range-checked by its branch.
    function _predictNextToken() internal view returns (address) {
        // Contract nonces start at 1 (EIP-161); this contract deploys only tokens.
        uint256 nonce = allTokens.length + 1;
        bytes memory data;
        if (nonce <= 0x7f) {
            data = abi.encodePacked(bytes1(0xd6), bytes1(0x94), address(this), uint8(nonce));
        } else if (nonce <= 0xff) {
            data = abi.encodePacked(bytes1(0xd7), bytes1(0x94), address(this), bytes1(0x81), uint8(nonce));
        } else if (nonce <= 0xffff) {
            data = abi.encodePacked(bytes1(0xd8), bytes1(0x94), address(this), bytes1(0x82), uint16(nonce));
        } else if (nonce <= 0xffffff) {
            data = abi.encodePacked(bytes1(0xd9), bytes1(0x94), address(this), bytes1(0x83), uint24(nonce));
        } else {
            data = abi.encodePacked(bytes1(0xda), bytes1(0x94), address(this), bytes1(0x84), uint32(nonce));
        }
        return address(uint160(uint256(keccak256(data))));
    }
    // forge-lint: disable-end(unsafe-typecast)
}
