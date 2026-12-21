// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ILiquidityMigrator
/// @notice Pluggable adapter that receives a graduated token's ETH + token liquidity and seeds a DEX pool.
/// @dev The launchpad approves `tokenAmount` to the migrator and sends the ETH as `msg.value`.
///      Implementations MUST pull exactly `tokenAmount` tokens via `transferFrom(launchpad, ..)`.
interface ILiquidityMigrator {
    /// @notice Address that will hold liquidity for `token` (DEX pair / vault). Transfers of `token`
    ///         to this address are blocked until graduation to prevent pool front-running.
    /// @dev May return address(0) if no restriction is needed.
    function poolFor(address token) external view returns (address pool);

    /// @notice Migrate liquidity for a graduated token.
    /// @param token The graduated LaunchpadToken.
    /// @param tokenAmount Amount of tokens approved by the launchpad for liquidity.
    /// @return pool Address that now holds the liquidity.
    function migrate(address token, uint256 tokenAmount) external payable returns (address pool);
}
