import type { Address, Hex } from "viem";
import { foundry } from "viem/chains";

// The local Anvil blockchain (chain ID 31337).
export const chain = foundry;
export const RPC_URL: string = import.meta.env.VITE_RPC_URL ?? "http://127.0.0.1:8545";

// On a fresh Anvil, DeployLocal.s.sol always produces these addresses.
// If you redeploy somewhere else, set VITE_HANDOFF_ADDRESS / VITE_USDC_ADDRESS in web/.env.local.
export const HANDOFF_ADDRESS = (import.meta.env.VITE_HANDOFF_ADDRESS ??
  "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512") as Address;
export const USDC_ADDRESS = (import.meta.env.VITE_USDC_ADDRESS ??
  "0x5FbDB2315678afecb367f032d93F642f64180aa3") as Address;

export type DemoAccount = { name: string; role: string; key: Hex };

// Anvil's first four built-in test accounts. These keys are public and identical on every
// computer — they only ever work on a local test chain. Never send real money to them.
export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    name: "Organizer",
    role: "Runs the event, earns sales and royalties",
    key: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  },
  {
    name: "Alice",
    role: "Fan who buys first, then resells",
    key: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  },
  {
    name: "Bob",
    role: "Stranger who buys Alice's ticket",
    key: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  },
  {
    name: "Door staff",
    role: "Scans tickets at the venue",
    key: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  },
];

export const QR_VALID_SECONDS = 5 * 60; // matches CHECKIN_WINDOW in Handoff.sol
