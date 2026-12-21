// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ILiquidityMigrator} from "../interfaces/ILiquidityMigrator.sol";

interface IUniswapV2Factory {
    function getPair(address a, address b) external view returns (address);
    function createPair(address a, address b) external returns (address);
}

interface IUniswapV2Pair {
    function mint(address to) external returns (uint256 liquidity);
}

interface IWETH {
    function deposit() external payable;
    function transfer(address to, uint256 value) external returns (bool);
}

/// @title UniswapV2Migrator
/// @notice Seeds a Uniswap-V2-compatible pair (Uniswap V2, Velodrome V1-style forks, etc.) with the graduated
///         liquidity and permanently burns the LP tokens.
/// @dev Uses direct `transfer + pair.mint` instead of the router so that a pre-existing pair holding donated
///      WETH (a known griefing vector against `addLiquidityETH`) cannot block migration. Pre-graduation token
///      transfers into the pair are blocked by LaunchpadToken, so the pair can never hold launch tokens early.
///      Requires the factory's pair init code hash for deterministic `poolFor` prediction.
contract UniswapV2Migrator is ILiquidityMigrator {
    using SafeERC20 for IERC20;

    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    address public immutable launchpad;
    IUniswapV2Factory public immutable factory;
    address public immutable weth;
    bytes32 public immutable pairInitCodeHash;

    event Migrated(address indexed token, address indexed pair, uint256 ethAmount, uint256 tokenAmount, uint256 lp);

    error OnlyLaunchpad();

    constructor(address launchpad_, IUniswapV2Factory factory_, address weth_, bytes32 pairInitCodeHash_) {
        launchpad = launchpad_;
        factory = factory_;
        weth = weth_;
        pairInitCodeHash = pairInitCodeHash_;
    }

    function poolFor(address token) public view returns (address) {
        (address t0, address t1) = token < weth ? (token, weth) : (weth, token);
        return address(
            uint160(
                uint256(
                    keccak256(
                        abi.encodePacked(hex"ff", address(factory), keccak256(abi.encodePacked(t0, t1)), pairInitCodeHash)
                    )
                )
            )
        );
    }

    function migrate(address token, uint256 tokenAmount) external payable returns (address pair) {
        if (msg.sender != launchpad) revert OnlyLaunchpad();
        pair = factory.getPair(token, weth);
        if (pair == address(0)) pair = factory.createPair(token, weth);

        IERC20(token).safeTransferFrom(msg.sender, pair, tokenAmount);
        IWETH(weth).deposit{value: msg.value}();
        IERC20(weth).safeTransfer(pair, msg.value);
        uint256 lp = IUniswapV2Pair(pair).mint(DEAD);

        emit Migrated(token, pair, msg.value, tokenAmount, lp);
    }
}
