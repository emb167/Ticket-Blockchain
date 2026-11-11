// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {Handoff} from "../src/Handoff.sol";
import {MockUSDC} from "../test/mocks/MockUSDC.sol";

/// Sets up a complete demo on your local Anvil blockchain:
/// fake USDC, the Handoff contract, test money for 3 accounts, and one sample event.
///
///   forge script script/DeployLocal.s.sol --rpc-url http://127.0.0.1:8545 --broadcast \
///     --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
contract DeployLocal is Script {
    // Anvil's built-in test accounts #1–#3 (public, local-only — never use these on a real network).
    address constant ALICE = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    address constant BOB = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;
    address constant DOOR = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;

    function run() external {
        vm.startBroadcast();
        address deployer = msg.sender;

        MockUSDC usdc = new MockUSDC();
        Handoff handoff = new Handoff(usdc, deployer, 250); // 2.5% fee to the deployer as treasury

        usdc.mint(deployer, 1_000e6);
        usdc.mint(ALICE, 1_000e6);
        usdc.mint(BOB, 1_000e6);

        // Sample event: $40 tickets, resale capped at $40, 5% royalty, 100 tickets, starts in 7 days.
        uint256 eventId =
            handoff.createEvent("Campus Fall Show", uint64(block.timestamp + 7 days), 40e6, 40e6, 500, 100);
        handoff.setDoorStaff(eventId, DOOR, true);

        vm.stopBroadcast();

        console.log("MockUSDC:", address(usdc));
        console.log("Handoff: ", address(handoff));
        console.log("Event ID:", eventId);
    }
}
