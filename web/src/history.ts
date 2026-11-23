import type { Hash } from "viem";
import { handoffAbi } from "./abi";
import { nameOf, publicClient, usd } from "./chain";
import { HANDOFF_ADDRESS } from "./config";

export type HistoryItem = {
  kind: "issued" | "listed" | "unlisted" | "sold" | "gifted" | "used";
  text: string;
  time: number; // unix seconds
  block: bigint;
  index: number;
  tx: Hash;
};

// Public RPC nodes reject log queries over huge block ranges, so we scan from the contract's
// deploy block in fixed-size chunks and remember what we've already read.
const CHUNK = 9_000n;
type AnyLog = Awaited<ReturnType<typeof fetchRange>>[number];
let cache: { scannedTo: bigint; logs: AnyLog[] } | null = null;
let startBlock: bigint | null = null;
// Scans run one after another. Each one only reads blocks the previous one hasn't seen, so a caller
// that asks after a new transaction always gets a scan that includes it.
let queue: Promise<unknown> = Promise.resolve();

function fetchRange(fromBlock: bigint, toBlock: bigint) {
  return publicClient.getContractEvents({ address: HANDOFF_ADDRESS, abi: handoffAbi, fromBlock, toBlock });
}

function allLogs(): Promise<AnyLog[]> {
  const next = queue.then(scan);
  queue = next.catch(() => {});
  return next;
}

async function scan(): Promise<AnyLog[]> {
  if (startBlock === null) {
    startBlock = await publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "deployBlock" });
  }
  const latest = await publicClient.getBlockNumber({ cacheTime: 0 }); // viem caches this for 4s by default; we need the real tip
  const from = cache ? cache.scannedTo + 1n : startBlock;
  const ranges: [bigint, bigint][] = [];
  for (let a = from; a <= latest; a += CHUNK) ranges.push([a, a + CHUNK - 1n > latest ? latest : a + CHUNK - 1n]);

  const fresh: AnyLog[] = [];
  for (let i = 0; i < ranges.length; i += 6) {
    // at most 6 requests at a time, to stay polite to the free public node
    const batch = await Promise.all(ranges.slice(i, i + 6).map(([a, b]) => fetchRange(a, b)));
    batch.forEach((logs) => fresh.push(...logs));
  }
  // Dedupe by transaction + log position, so a log can never appear twice.
  const seen = new Set<string>();
  const merged = [...(cache?.logs ?? []), ...fresh].filter((l) => {
    const id = `${l.transactionHash}-${l.logIndex}`;
    return seen.has(id) ? false : (seen.add(id), true);
  });
  cache = { scannedTo: latest, logs: merged };
  return merged;
}

/**
 * Rebuilds a ticket's full life story from the events the contract emitted.
 * Anyone can read these logs, so the seller can't hide that a ticket was already sold or used.
 */
export async function loadHistory(tokenId: bigint): Promise<HistoryItem[]> {
  const logs = (await allLogs()).filter((l) => "tokenId" in l.args && l.args.tokenId === tokenId);

  type Raw = Omit<HistoryItem, "time">;
  const raw: Raw[] = [];
  for (const l of logs) {
    const base = { block: l.blockNumber, index: l.logIndex, tx: l.transactionHash };
    switch (l.eventName) {
      case "TicketBought":
        raw.push({ ...base, kind: "issued", text: `${nameOf(l.args.buyer!)} bought it from the organizer for ${usd(l.args.price!)}` });
        break;
      case "Listed":
        raw.push({ ...base, kind: "listed", text: `${nameOf(l.args.seller!)} put it up for sale at ${usd(l.args.price!)}` });
        break;
      case "ListingCancelled":
        raw.push({ ...base, kind: "unlisted", text: "Taken off the market" });
        break;
      case "Resold":
        raw.push({ ...base, kind: "sold", text: `${nameOf(l.args.seller!)} sold it to ${nameOf(l.args.buyer!)} for ${usd(l.args.price!)}` });
        break;
      case "Gifted":
        raw.push({ ...base, kind: "gifted", text: `${nameOf(l.args.from!)} gave it to ${nameOf(l.args.to!)}` });
        break;
      case "CheckedIn":
        raw.push({ ...base, kind: "used", text: `${nameOf(l.args.holder!)} used it to get in` });
        break;
    }
  }

  // Base includes a blockTimestamp on each log; fall back to fetching the block elsewhere.
  const times = new Map<bigint, number>();
  for (const l of logs) {
    const ts = (l as { blockTimestamp?: bigint | string }).blockTimestamp;
    if (ts !== undefined && ts !== null) times.set(l.blockNumber, Number(ts));
  }
  const missing = [...new Set(raw.map((r) => r.block))].filter((b) => !times.has(b));
  await Promise.all(missing.map(async (b) => times.set(b, Number((await publicClient.getBlock({ blockNumber: b })).timestamp))));

  return raw
    .map((r) => ({ ...r, time: times.get(r.block) ?? 0 }))
    .sort((a, b) => (a.block === b.block ? a.index - b.index : a.block < b.block ? -1 : 1));
}

export const ago = (unix: number) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - unix);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};
