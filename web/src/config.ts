import type { Address, Hex } from "viem";
import { baseSepolia, foundry } from "viem/chains";

// Which blockchain the app talks to. Set by the build:
//   npm run dev                  -> "local"  (Anvil on your laptop)
//   npm run dev:testnet / Vercel -> "baseSepolia" (public, free test network), from web/.env.testnet
const NETWORK = import.meta.env.VITE_NETWORK ?? "local";
export const IS_TESTNET = NETWORK === "baseSepolia";

export const chain = IS_TESTNET ? baseSepolia : foundry;
export const RPC_URL: string = import.meta.env.VITE_RPC_URL ?? (IS_TESTNET ? "https://sepolia.base.org" : "http://127.0.0.1:8545");
export const EXPLORER: string | null = IS_TESTNET ? "https://sepolia.basescan.org" : null;

// Local defaults: on a fresh Anvil, DeployLocal.s.sol always produces these addresses.
export const HANDOFF_ADDRESS = (import.meta.env.VITE_HANDOFF_ADDRESS ?? "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512") as Address;
export const USDC_ADDRESS = (import.meta.env.VITE_USDC_ADDRESS ?? "0x5FbDB2315678afecb367f032d93F642f64180aa3") as Address;

export type DemoAccount = { name: string; role: string; key: Hex };

const ROLES = [
  { name: "Organizer", role: "Runs the event, earns sales and royalties" },
  { name: "Alice", role: "Fan who buys first, then resells" },
  { name: "Bob", role: "Stranger who buys Alice's ticket" },
  { name: "Door staff", role: "Scans tickets at the venue" },
];

// Anvil's first four built-in test accounts (public, identical on every computer, local only).
const ANVIL_KEYS: Hex[] = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
];

// On the testnet, the four demo wallets' keys come from VITE_DEMO_KEYS (comma-separated, in role order).
// They ship inside the website, so anyone can use them. That's intended: they only ever hold free test tokens.
const envKeys = (import.meta.env.VITE_DEMO_KEYS ?? "")
  .split(",")
  .map((k: string) => k.trim())
  .filter(Boolean) as Hex[];

export const DEMO_KEYS_MISSING = IS_TESTNET && envKeys.length !== 4;
const keys = IS_TESTNET && envKeys.length === 4 ? envKeys : ANVIL_KEYS;

export const DEMO_ACCOUNTS: DemoAccount[] = ROLES.map((r, i) => ({ ...r, key: keys[i] }));

export const QR_VALID_SECONDS = 5 * 60; // matches CHECKIN_WINDOW in Handoff.sol
export const LOW_GAS_WEI = 20_000_000_000_000n; // 0.00002 test ETH: below this, warn that fees may fail
