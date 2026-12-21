// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {SafeCallback} from "@uniswap/v4-periphery/src/base/SafeCallback.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @title InktusSwapRouter
/// @notice Minimal, stateless Uniswap v4 exact-input swap router with slippage protection for native ETH and ERC-20 pairs.
contract InktusSwapRouter is SafeCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using CurrencyLibrary for Currency;

    struct SwapCallbackData {
        address payer;
        address recipient;
        PoolKey key;
        bool zeroForOne;
        uint256 amountIn;
        uint256 minAmountOut;
    }

    error ZeroAmount();
    error ZeroAddress();
    error InvalidMsgValue();
    error SlippageExceeded(uint256 amountOut, uint256 minAmountOut);
    error EthTransferFailed();

    constructor(IPoolManager poolManager_) SafeCallback(poolManager_) {}

    /// @notice Execute an exact-input swap on any Uniswap v4 pool with slippage protection.
    function swapExactIn(
        PoolKey calldata key,
        bool zeroForOne,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient
    ) external payable nonReentrant returns (uint256 amountOut) {
        if (amountIn == 0 || amountIn > uint256(uint128(type(int128).max))) revert ZeroAmount();
        if (recipient == address(0)) revert ZeroAddress();

        Currency inputCurrency = zeroForOne ? key.currency0 : key.currency1;
        if (inputCurrency.isAddressZero()) {
            if (msg.value != amountIn) revert InvalidMsgValue();
        } else {
            if (msg.value != 0) revert InvalidMsgValue();
        }

        bytes memory res = poolManager.unlock(
            abi.encode(
                SwapCallbackData({
                    payer: msg.sender,
                    recipient: recipient,
                    key: key,
                    zeroForOne: zeroForOne,
                    amountIn: amountIn,
                    minAmountOut: minAmountOut
                })
            )
        );
        amountOut = abi.decode(res, (uint256));
    }

    function _unlockCallback(bytes calldata rawData) internal override returns (bytes memory) {
        SwapCallbackData memory p = abi.decode(rawData, (SwapCallbackData));

        BalanceDelta delta = poolManager.swap(
            p.key,
            SwapParams({
                zeroForOne: p.zeroForOne,
                amountSpecified: -int256(p.amountIn),
                sqrtPriceLimitX96: p.zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );

        Currency inputCurrency = p.zeroForOne ? p.key.currency0 : p.key.currency1;
        Currency outputCurrency = p.zeroForOne ? p.key.currency1 : p.key.currency0;
        int128 inputDelta = p.zeroForOne ? delta.amount0() : delta.amount1();
        int128 outputDelta = p.zeroForOne ? delta.amount1() : delta.amount0();

        uint256 amountOut = outputDelta > 0 ? uint256(uint128(outputDelta)) : 0;
        if (amountOut < p.minAmountOut) revert SlippageExceeded(amountOut, p.minAmountOut);

        uint256 actualIn = inputDelta < 0 ? uint256(uint128(-inputDelta)) : 0;
        if (actualIn > 0) {
            if (inputCurrency.isAddressZero()) {
                poolManager.settle{value: actualIn}();
            } else {
                poolManager.sync(inputCurrency);
                IERC20(Currency.unwrap(inputCurrency)).safeTransferFrom(p.payer, address(poolManager), actualIn);
                poolManager.settle();
            }
        }

        if (amountOut > 0) {
            poolManager.take(outputCurrency, p.recipient, amountOut);
        }

        // Refund any unspent native ETH (e.g. partial fill).
        if (inputCurrency.isAddressZero() && p.amountIn > actualIn) {
            (bool ok,) = p.payer.call{value: p.amountIn - actualIn}("");
            if (!ok) revert EthTransferFailed();
        }

        return abi.encode(amountOut);
    }
}
