// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title InktusToken
/// @notice Standard, fixed-supply, zero-transfer-tax ERC-20 launched directly onto Uniswap v4 via InktusFactory.
/// @dev All swap tax logic lives strictly inside InktusTaxHook; ERC-20 transfers are completely tax-free.
contract InktusToken is ERC20 {
    uint256 public constant DEFAULT_TOTAL_SUPPLY = 1_000_000_000 * 1e18;

    address public immutable factory;
    address public immutable creator;
    string private _metadataURI;

    error ZeroSupply();

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataURI_,
        address creator_,
        uint256 totalSupply_
    ) ERC20(name_, symbol_) {
        if (totalSupply_ == 0) revert ZeroSupply();
        factory = msg.sender;
        creator = creator_;
        _metadataURI = metadataURI_;
        _mint(msg.sender, totalSupply_);
    }

    /// @notice Immutable metadata JSON URI set at launch.
    function metadataURI() external view returns (string memory) {
        return _metadataURI;
    }
}
