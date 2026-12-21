// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {InkLaunchpad} from "../../src/InkLaunchpad.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ILiquidityMigrator} from "../../src/interfaces/ILiquidityMigrator.sol";

/// @dev Tries to re-enter the launchpad whenever it receives ETH and records the revert reason.
contract ReentrantAttacker {
    InkLaunchpad public immutable launchpad;
    address public token;
    bool public attack;
    uint256 public reentryAttempts;
    bytes public lastBuyRevert;
    bytes public lastSellRevert;

    constructor(InkLaunchpad launchpad_) {
        launchpad = launchpad_;
    }

    function setToken(address token_) external {
        token = token_;
    }

    function buy(uint256 minOut) external payable {
        launchpad.buy{value: msg.value}(token, minOut);
    }

    function sell(uint256 amount) external {
        launchpad.sell(token, amount, 0);
    }

    function arm() external {
        attack = true;
    }

    receive() external payable {
        if (!attack) return;
        reentryAttempts++;
        try launchpad.buy{value: 1e15}(token, 0) {}
        catch (bytes memory reason) {
            lastBuyRevert = reason;
        }
        uint256 bal = IERC20(token).balanceOf(address(this));
        if (bal > 0) {
            try launchpad.sell(token, bal, 0) {}
            catch (bytes memory reason) {
                lastSellRevert = reason;
            }
        }
    }
}

/// @dev Receiver that rejects ETH.
contract RejectingReceiver {
    receive() external payable {
        revert("no eth");
    }
}

/// @dev Migrator whose migrate always reverts (to test graceful failure + retry).
contract RevertingMigrator is ILiquidityMigrator {
    function poolFor(address) external pure returns (address) {
        return address(0);
    }

    function migrate(address, uint256) external payable returns (address) {
        revert("migrator down");
    }
}
