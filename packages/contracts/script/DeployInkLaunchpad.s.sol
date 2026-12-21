// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {InkLaunchpad} from "../src/InkLaunchpad.sol";
import {VaultMigrator} from "../src/migrators/VaultMigrator.sol";

/// @notice Deploys VaultMigrator + InkLaunchpad and wires them together.
/// Env:
///   PRIVATE_KEY            (required) deployer key; deployer becomes owner
///   FEE_RECIPIENT          (required) receives creation + trade fees
///   CREATION_FEE           (optional, wei) default 0.001 ether
///   VIRTUAL_ETH_RESERVE    (optional, wei) default 1.5 ether
///   GRADUATION_THRESHOLD   (optional, wei) default 0.5 ether on Ink Sepolia / local, 10 ether elsewhere
contract DeployInkLaunchpad is Script {
    uint256 internal constant INK_MAINNET = 57073;

    function run() external returns (InkLaunchpad launchpad, VaultMigrator vault) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address feeRecipient = vm.envAddress("FEE_RECIPIENT");
        uint256 creationFee = vm.envOr("CREATION_FEE", uint256(0.001 ether));
        uint256 virtualEth = vm.envOr("VIRTUAL_ETH_RESERVE", uint256(1.5 ether));
        uint256 defaultThreshold = block.chainid == INK_MAINNET ? 10 ether : 0.5 ether;
        uint256 threshold = vm.envOr("GRADUATION_THRESHOLD", defaultThreshold);

        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);
        vault = new VaultMigrator(deployer);
        launchpad = new InkLaunchpad(deployer, feeRecipient, vault, creationFee, virtualEth, threshold);
        vault.setLaunchpad(address(launchpad));
        vm.stopBroadcast();

        console2.log("Chain ID:            ", block.chainid);
        console2.log("Deployer / owner:    ", deployer);
        console2.log("Fee recipient:       ", feeRecipient);
        console2.log("VaultMigrator:       ", address(vault));
        console2.log("InkLaunchpad:        ", address(launchpad));
        console2.log("Graduation threshold:", threshold);
        console2.log("Deploy block:        ", block.number);
    }
}
