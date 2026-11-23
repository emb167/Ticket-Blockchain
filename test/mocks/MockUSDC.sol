// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Test dollars for local and testnet demos. Anyone can mint, so it is worthless by design.
/// A real deployment would use Circle's USDC instead.
contract MockUSDC is ERC20 {
    constructor() ERC20("Handoff Test USDC", "tUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
