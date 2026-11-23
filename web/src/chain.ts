import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  erc20Abi,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { handoffAbi, usdcErrorsAbi } from "./abi";
import { DEMO_ACCOUNTS, EXPLORER, HANDOFF_ADDRESS, IS_TESTNET, RPC_URL, USDC_ADDRESS, chain } from "./config";

export const explorerLink = (kind: "tx" | "address", value: string) => (EXPLORER ? `${EXPLORER}/${kind}/${value}` : null);

// Reads go through one shared public client. Writes are signed by the selected demo account.
export const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

export function walletFor(key: Hex) {
  return createWalletClient({ account: privateKeyToAccount(key), chain, transport: http(RPC_URL) });
}
export type Wallet = ReturnType<typeof walletFor>;

export const addressOf = (key: Hex) => privateKeyToAccount(key).address;

export function nameOf(address: Address): string {
  const match = DEMO_ACCOUNTS.find((a) => addressOf(a.key).toLowerCase() === address.toLowerCase());
  return match ? match.name : `${address.slice(0, 6)}…${address.slice(-4)}`;
}

// USDC has 6 decimals: 40_000_000 units = $40.00
export const usd = (units: bigint) => `$${Number(formatUnits(units, 6)).toFixed(2)}`;
export const toUnits = (dollars: string) => parseUnits(dollars || "0", 6);

// Everything a write needs: simulate first (catches errors before spending gas),
// then send, then wait until it's in a block.
const writeAbi = [...handoffAbi, ...usdcErrorsAbi];

export async function sendHandoff(wallet: Wallet, functionName: string, args: readonly unknown[]) {
  const { request } = await publicClient.simulateContract({
    account: wallet.account,
    address: HANDOFF_ADDRESS,
    abi: writeAbi,
    functionName: functionName as never,
    args: args as never,
  });
  const hash = await wallet.writeContract(request as never);
  return publicClient.waitForTransactionReceipt({ hash });
}

/** Lets Handoff pull exactly `amount` USDC from the wallet (only if it can't already). */
export async function approveUsdc(wallet: Wallet, amount: bigint) {
  const allowance = await publicClient.readContract({
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: "allowance",
    args: [wallet.account.address, HANDOFF_ADDRESS],
  });
  if (allowance >= amount) return;
  const hash = await wallet.writeContract({
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: "approve",
    args: [HANDOFF_ADDRESS, amount],
  });
  await publicClient.waitForTransactionReceipt({ hash });
}

/** Test USDC is free to mint, so anyone trying the demo can top up. */
export async function mintTestUsdc(wallet: Wallet, dollars: number) {
  const hash = await wallet.writeContract({
    address: USDC_ADDRESS,
    abi: parseAbi(["function mint(address to, uint256 amount)"]),
    functionName: "mint",
    args: [wallet.account.address, parseUnits(String(dollars), 6)],
  });
  await publicClient.waitForTransactionReceipt({ hash });
}

export const ethBalance = (address: Address) => publicClient.getBalance({ address });

export const usdcBalance = (address: Address) =>
  publicClient.readContract({ address: USDC_ADDRESS, abi: erc20Abi, functionName: "balanceOf", args: [address] });

const FRIENDLY: Record<string, string> = {
  NotTicketOwner: "You don't own this ticket.",
  NotOrganizer: "Only the event's organizer can do that.",
  NotDoorStaff: "This account isn't door staff for this event.",
  EventNotFound: "That event doesn't exist.",
  EventStarted: "The event has started, so sales and resales are closed.",
  SoldOut: "Sold out.",
  AlreadyUsed: "This ticket has already been used at the door.",
  BadPrice: "The price must be above $0 and no higher than the organizer's cap.",
  ResaleDisabled: "The organizer has turned off resale for this event.",
  NotListed: "This ticket isn't for sale (it may have just been sold).",
  PriceChanged: "The seller changed the price. Check the new price and try again.",
  CannotBuyOwnTicket: "You can't buy your own ticket.",
  BadSignature: "This QR code wasn't signed by the ticket's current owner.",
  SignatureExpired: "This QR code has expired. Ask the holder to show a fresh one.",
  TransfersGoThroughHandoff: "Tickets can only move through Handoff.",
  ERC721NonexistentToken: "That ticket doesn't exist. It may be fake.",
  ERC20InsufficientBalance: "Not enough USDC in this account.",
  ERC20InsufficientAllowance: "Handoff wasn't allowed to take the payment.",
};

/** Turns a blockchain error into one sentence a person can act on. */
export function explain(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName ?? "";
      return FRIENDLY[name] ?? `The contract refused: ${name || revert.shortMessage}`;
    }
    if (/insufficient funds|exceeds the balance/i.test(err.message)) {
      return "This demo wallet is out of free test ETH for network fees. See the note at the top of the page.";
    }
    if (err.shortMessage.includes("fetch") || err.shortMessage.includes("HTTP")) {
      return IS_TESTNET
        ? "Can't reach the Base Sepolia network right now. Wait a moment and try again."
        : "Can't reach the local blockchain. Is Anvil running in another Terminal tab?";
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}
