import { handoffAbi } from "./abi";
import { nameOf, publicClient, usd } from "./chain";
import { HANDOFF_ADDRESS } from "./config";

export type HistoryItem = {
  kind: "issued" | "listed" | "unlisted" | "sold" | "gifted" | "used";
  text: string;
  time: number; // unix seconds
  block: bigint;
  index: number;
};

/**
 * Rebuilds a ticket's full life story from the events the contract emitted.
 * Anyone can read these logs, so the seller can't hide that a ticket was already sold or used.
 */
export async function loadHistory(tokenId: bigint): Promise<HistoryItem[]> {
  const base = { address: HANDOFF_ADDRESS, abi: handoffAbi, fromBlock: 0n } as const;
  const [bought, listed, cancelled, resold, gifted, used] = await Promise.all([
    publicClient.getContractEvents({ ...base, eventName: "TicketBought", args: { tokenId } }),
    publicClient.getContractEvents({ ...base, eventName: "Listed", args: { tokenId } }),
    publicClient.getContractEvents({ ...base, eventName: "ListingCancelled", args: { tokenId } }),
    publicClient.getContractEvents({ ...base, eventName: "Resold", args: { tokenId } }),
    publicClient.getContractEvents({ ...base, eventName: "Gifted", args: { tokenId } }),
    publicClient.getContractEvents({ ...base, eventName: "CheckedIn", args: { tokenId } }),
  ]);

  type Raw = { kind: HistoryItem["kind"]; text: string; block: bigint; index: number };
  const raw: Raw[] = [
    ...bought.map((l) => ({
      kind: "issued" as const,
      text: `${nameOf(l.args.buyer!)} bought it from the organizer for ${usd(l.args.price!)}`,
      block: l.blockNumber,
      index: l.logIndex,
    })),
    ...listed.map((l) => ({
      kind: "listed" as const,
      text: `${nameOf(l.args.seller!)} put it up for sale at ${usd(l.args.price!)}`,
      block: l.blockNumber,
      index: l.logIndex,
    })),
    ...cancelled.map((l) => ({ kind: "unlisted" as const, text: "Taken off the market", block: l.blockNumber, index: l.logIndex })),
    ...resold.map((l) => ({
      kind: "sold" as const,
      text: `${nameOf(l.args.seller!)} sold it to ${nameOf(l.args.buyer!)} for ${usd(l.args.price!)}`,
      block: l.blockNumber,
      index: l.logIndex,
    })),
    ...gifted.map((l) => ({
      kind: "gifted" as const,
      text: `${nameOf(l.args.from!)} gave it to ${nameOf(l.args.to!)}`,
      block: l.blockNumber,
      index: l.logIndex,
    })),
    ...used.map((l) => ({
      kind: "used" as const,
      text: `${nameOf(l.args.holder!)} used it to get in`,
      block: l.blockNumber,
      index: l.logIndex,
    })),
  ];

  const blocks = [...new Set(raw.map((r) => r.block))];
  const times = new Map<bigint, number>();
  await Promise.all(
    blocks.map(async (b) => times.set(b, Number((await publicClient.getBlock({ blockNumber: b })).timestamp))),
  );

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
