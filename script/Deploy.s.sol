// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Handoff} from "../src/Handoff.sol";

/// Deploys Handoff. Reads settings from environment variables (see .env.example).
///
///   forge script script/Deploy.s.sol --rpc-url base_sepolia --account deployer --broadcast --verify
contract Deploy is Script {
    function run() external returns (Handoff handoff) {
        address usdc = vm.envAddress("USDC_ADDRESS");
        address treasury = vm.envAddress("TREASURY_ADDRESS");
        uint16 feeBps = uint16(vm.envOr("PLATFORM_FEE_BPS", uint256(250))); // default 2.5%

        vm.startBroadcast();
        handoff = new Handoff(IERC20(usdc), treasury, feeBps);
        vm.stopBroadcast();

        console.log("Handoff deployed at:", address(handoff));
    }
}
