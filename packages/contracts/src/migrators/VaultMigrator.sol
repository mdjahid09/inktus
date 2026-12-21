// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ILiquidityMigrator} from "../interfaces/ILiquidityMigrator.sol";

/// @title VaultMigrator
/// @notice Testnet / interim migrator: custody of graduated liquidity until a real DEX is plugged in.
///         The owner can release a position (ETH + tokens) to a DEX deployer or LP-seeding contract.
contract VaultMigrator is ILiquidityMigrator, Ownable {
    using SafeERC20 for IERC20;

    struct Position {
        uint256 ethAmount;
        uint256 tokenAmount;
        bool released;
    }

    address public launchpad;
    mapping(address token => Position) public positions;

    event LaunchpadSet(address launchpad);
    event LiquidityReceived(address indexed token, uint256 ethAmount, uint256 tokenAmount);
    event LiquidityReleased(address indexed token, address indexed to, uint256 ethAmount, uint256 tokenAmount);

    error OnlyLaunchpad();
    error LaunchpadAlreadySet();
    error AlreadyReleased();
    error EthTransferFailed();

    constructor(address owner_) Ownable(owner_) {}

    /// @notice One-time wiring after the launchpad is deployed.
    function setLaunchpad(address launchpad_) external onlyOwner {
        if (launchpad != address(0)) revert LaunchpadAlreadySet();
        launchpad = launchpad_;
        emit LaunchpadSet(launchpad_);
    }

    function poolFor(address) external view returns (address) {
        return address(this);
    }

    function migrate(address token, uint256 tokenAmount) external payable returns (address) {
        if (msg.sender != launchpad) revert OnlyLaunchpad();
        IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
        Position storage p = positions[token];
        p.ethAmount += msg.value;
        p.tokenAmount += tokenAmount;
        emit LiquidityReceived(token, msg.value, tokenAmount);
        return address(this);
    }

    function release(address token, address to) external onlyOwner {
        Position storage p = positions[token];
        if (p.released) revert AlreadyReleased();
        p.released = true;
        uint256 ethAmount = p.ethAmount;
        uint256 tokenAmount = p.tokenAmount;
        IERC20(token).safeTransfer(to, tokenAmount);
        (bool ok,) = to.call{value: ethAmount}("");
        if (!ok) revert EthTransferFailed();
        emit LiquidityReleased(token, to, ethAmount, tokenAmount);
    }
}
