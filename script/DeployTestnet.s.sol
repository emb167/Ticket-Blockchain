// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {Handoff} from "../src/Handoff.sol";
import {MockUSDC} from "../test/mocks/MockUSDC.sol";

/// Sets up the public demo on Base Sepolia (free test network).
/// Run it with the Organizer demo wallet, after sending that wallet free test ETH from a faucet:
///
///   forge script script/DeployTestnet.s.sol --rpc-url base_sepolia --broadcast --private-key <ORGANIZER_KEY>
///
/// The Organizer wallet must be fresh (no transactions yet), so the contracts land at the
/// addresses already written in web/.env.testnet.
contract DeployTestnet is Script {
    // Demo wallets made for this project only. Their keys live in the web app, so they must
    // only ever hold worthless test tokens.
    address constant ALICE = 0xf4968F6c965b1785bF6c39Ba69bB47f07052C6d8;
    address constant BOB = 0x0C9912AeE590f864966bB7a067894452055159EA;
    address constant DOOR = 0x6cF1e92741978bbBBb94d72f34c7bc1717B83B47;

    function run() external {
        uint256 gasEach = vm.envOr("GAS_EACH", uint256(0.003 ether)); // test ETH for each demo wallet's fees

        vm.startBroadcast();
        address organizer = msg.sender;

        MockUSDC usdc = new MockUSDC(); // nonce 0
        Handoff handoff = new Handoff(usdc, organizer, 250); // nonce 1, 2.5% fee

        address[4] memory wallets = [organizer, ALICE, BOB, DOOR];
        for (uint256 i; i < wallets.length; i++) {
            usdc.mint(wallets[i], 1_000e6);
        }

        // Sample event 60 days out, so it stays open through grading.
        uint256 eventId =
            handoff.createEvent("Campus Fall Show", uint64(block.timestamp + 60 days), 40e6, 40e6, 500, 200);
        handoff.setDoorStaff(eventId, DOOR, true);

        for (uint256 i = 1; i < wallets.length; i++) {
            (bool ok,) = payable(wallets[i]).call{value: gasEach}("");
            require(ok, "gas transfer failed");
        }
        vm.stopBroadcast();

        console.log("Test USDC:", address(usdc));
        console.log("Handoff:  ", address(handoff));
        console.log("Deployed in block:", handoff.deployBlock());
    }
}
