// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title LaunchpadToken
/// @notice Fixed-supply ERC-20 deployed by InkLaunchpad. The full supply is minted to the launchpad,
///         which sells it along a bonding curve and later migrates liquidity to a DEX.
/// @dev Freely transferable, with one guard: until graduation, transfers INTO the token's future
///      liquidity pool are blocked so nobody can seed the DEX pool at a manipulated price.
///      The launchpad is a trusted spender (no approval needed to sell back into the curve); it only
///      ever pulls tokens from `msg.sender`.
contract LaunchpadToken is ERC20Burnable {
    uint256 public constant DEFAULT_TOTAL_SUPPLY = 1_000_000_000 * 1e18;

    address public immutable launchpad;
    address public immutable creator;
    /// @notice Future liquidity pool / vault (locked for inbound transfers until graduation).
    address public immutable pool;
    /// @notice JSON metadata URI (e.g. `data:application/json;base64,...` or `ipfs://...`).
    string public metadataURI;
    bool public graduated;

    error OnlyLaunchpad();
    error PoolLockedUntilGraduation();

    event Graduated();

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataURI_,
        address creator_,
        address pool_,
        uint256 totalSupply_
    ) ERC20(name_, symbol_) {
        launchpad = msg.sender;
        creator = creator_;
        pool = pool_;
        metadataURI = metadataURI_;
        _mint(msg.sender, totalSupply_);
    }

    /// @notice Called by the launchpad right before liquidity migration.
    function markGraduated() external {
        if (msg.sender != launchpad) revert OnlyLaunchpad();
        graduated = true;
        emit Graduated();
    }

    function _update(address from, address to, uint256 value) internal override {
        if (!graduated && to == pool && pool != address(0)) revert PoolLockedUntilGraduation();
        super._update(from, to, value);
    }

    /// @dev Launchpad can pull tokens without allowance (saves an approve tx when selling).
    function _spendAllowance(address owner, address spender, uint256 value) internal override {
        if (spender == launchpad) return;
        super._spendAllowance(owner, spender, value);
    }

    /// @dev Report unlimited allowance for the launchpad so wallets/UIs don't prompt for approval.
    function allowance(address owner, address spender) public view override returns (uint256) {
        if (spender == launchpad) return type(uint256).max;
        return super.allowance(owner, spender);
    }
}
