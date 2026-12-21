// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {InktusTaxHook} from "../../src/InktusTaxHook.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

/// @notice Mintable mock ERC-20 quote token (e.g. testnet wNVDAx / wrapped xStock).
contract MockQuoteToken is ERC20 {
    uint8 private immutable _decimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice Malicious creator tax recipient that reverts on native ETH receive (tests pull-claim DoS resistance).
contract RevertingEthRecipient {
    InktusTaxHook public immutable hook;

    constructor(InktusTaxHook hook_) {
        hook = hook_;
    }

    function claimTo(Currency currency, address to) external returns (uint256) {
        return hook.claimFeesTo(currency, to);
    }

    receive() external payable {
        revert("cannot accept ETH");
    }
}

/// @notice Reentrant receiver that tries to re-enter `claimFees` when receiving native ETH payout.
contract ReentrantClaimer {
    InktusTaxHook public immutable hook;
    Currency public targetCurrency;
    bool public armed;
    uint256 public attempts;
    bytes public lastRevert;

    constructor(InktusTaxHook hook_) {
        hook = hook_;
    }

    function claim(Currency currency) external {
        targetCurrency = currency;
        armed = true;
        hook.claimFees(currency);
        armed = false;
    }

    receive() external payable {
        if (!armed) return;
        attempts++;
        try hook.claimFees(targetCurrency) {}
        catch (bytes memory reason) {
            lastRevert = reason;
        }
    }
}
