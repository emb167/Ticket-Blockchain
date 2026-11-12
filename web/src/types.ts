import type { Address } from "viem";

/** What the contract's verify() returns for one ticket. */
export type Ticket = {
  tokenId: bigint;
  owner: Address;
  eventId: bigint;
  eventName: string;
  startTime: bigint;
  faceValue: bigint;
  maxResalePrice: bigint;
  checkedIn: boolean;
  listedPrice: bigint;
};

export const eventDate = (t: bigint) =>
  new Date(Number(t) * 1000).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
