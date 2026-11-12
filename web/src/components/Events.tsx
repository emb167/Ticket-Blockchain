import { useEffect, useState } from "react";
import type { Address } from "viem";
import { handoffAbi } from "../abi";
import { addressOf, approveUsdc, publicClient, sendHandoff, toUnits, usd, type Wallet } from "../chain";
import { DEMO_ACCOUNTS, HANDOFF_ADDRESS } from "../config";
import { StatusLine, useAction } from "../useAction";
import { go } from "../route";
import { eventDate } from "../types";

type EventRow = {
  id: bigint;
  organizer: Address;
  name: string;
  startTime: bigint;
  faceValue: bigint;
  maxResalePrice: bigint;
  royaltyBps: number;
  maxSupply: number;
  sold: number;
};

async function loadEvents(): Promise<EventRow[]> {
  const next = await publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "nextEventId" });
  const rows: EventRow[] = [];
  for (let id = 1n; id < next; id++) {
    const [organizer, name, startTime, faceValue, maxResalePrice, royaltyBps, maxSupply, sold] =
      await publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "eventInfo", args: [id] });
    rows.push({ id, organizer, name, startTime, faceValue, maxResalePrice, royaltyBps, maxSupply, sold });
  }
  return rows;
}


export function Events({ wallet, refreshKey, onChange }: { wallet: Wallet; refreshKey: number; onChange: () => void }) {
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const buy = useAction(onChange);
  const me = wallet.account.address;

  useEffect(() => {
    loadEvents().then(setEvents).catch(() => setEvents([]));
  }, [refreshKey]);

  function buyTicket(e: EventRow) {
    buy.run("Step 1 of 2: allowing Handoff to take the payment…", async (step) => {
      await approveUsdc(wallet, e.faceValue);
      step("Step 2 of 2: buying the ticket…");
      await sendHandoff(wallet, "buyTicket", [e.id]);
      go("/tickets");
      return `Bought a ticket to ${e.name} for ${usd(e.faceValue)}.`;
    });
  }

  if (events === null) return <p className="muted">Loading events…</p>;

  return (
    <section>
      <h2>Events</h2>
      {events.length === 0 && <p className="muted">No events yet. Choose "Organizer" in the demo bar to create one.</p>}
      <div className="cards">
        {events.map((e) => {
          const soldOut = e.sold >= e.maxSupply;
          return (
            <div className="card" key={e.id.toString()}>
              <div className="card-top">
                <h3>{e.name}</h3>
                <span className="pill">Event #{e.id.toString()}</span>
              </div>
              <p className="muted">{eventDate(e.startTime)}</p>
              <dl>
                <dt>Price</dt><dd>{usd(e.faceValue)}</dd>
                <dt>Resale cap</dt><dd>{e.maxResalePrice === 0n ? "Resale off" : usd(e.maxResalePrice)}</dd>
                <dt>Organizer royalty</dt><dd>{e.royaltyBps / 100}%</dd>
                <dt>Sold</dt><dd>{e.sold} of {e.maxSupply}</dd>
              </dl>
              <button disabled={soldOut || buy.busy} onClick={() => buyTicket(e)}>
                {soldOut ? "Sold out" : `Buy ticket · ${usd(e.faceValue)}`}
              </button>
              {e.organizer.toLowerCase() === me.toLowerCase() && <DoorStaffForm wallet={wallet} eventId={e.id} />}
            </div>
          );
        })}
      </div>
      <StatusLine status={buy.status} />
      {DEMO_ACCOUNTS[0] && addressOf(DEMO_ACCOUNTS[0].key) === me && <CreateEvent wallet={wallet} onChange={onChange} />}
    </section>
  );
}

function DoorStaffForm({ wallet, eventId }: { wallet: Wallet; eventId: bigint }) {
  const action = useAction();
  const doorKey = DEMO_ACCOUNTS[3].key;
  return (
    <div className="subtle">
      <button
        className="secondary"
        disabled={action.busy}
        onClick={() =>
          action.run("Adding door staff…", async () => {
            await sendHandoff(wallet, "setDoorStaff", [eventId, addressOf(doorKey), true]);
            return "Door staff can now check people in for this event.";
          })
        }
      >
        Let "Door staff" check people in
      </button>
      <StatusLine status={action.status} />
    </div>
  );
}

function CreateEvent({ wallet, onChange }: { wallet: Wallet; onChange: () => void }) {
  const [form, setForm] = useState({ name: "Spring Showcase", days: "14", price: "25", cap: "25", royalty: "5", supply: "50" });
  const action = useAction(onChange);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    action.run("Creating event…", async () => {
      const start = BigInt(Math.floor(Date.now() / 1000) + Number(form.days) * 86400);
      await sendHandoff(wallet, "createEvent", [
        form.name,
        start,
        toUnits(form.price),
        toUnits(form.cap),
        Math.round(Number(form.royalty) * 100),
        Number(form.supply),
      ]);
      return `Created "${form.name}".`;
    });
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3>Create an event</h3>
      <p className="muted">You're the Organizer, so you can create events. Set the resale cap to 0 to switch resale off.</p>
      <label>Name<input value={form.name} onChange={set("name")} required /></label>
      <div className="row">
        <label>Starts in (days)<input type="number" min="1" value={form.days} onChange={set("days")} /></label>
        <label>Price ($)<input type="number" min="0" step="0.01" value={form.price} onChange={set("price")} /></label>
        <label>Resale cap ($)<input type="number" min="0" step="0.01" value={form.cap} onChange={set("cap")} /></label>
      </div>
      <div className="row">
        <label>Royalty (%)<input type="number" min="0" max="10" step="0.5" value={form.royalty} onChange={set("royalty")} /></label>
        <label>Tickets<input type="number" min="1" value={form.supply} onChange={set("supply")} /></label>
      </div>
      <button disabled={action.busy}>Create event</button>
      <StatusLine status={action.status} />
    </form>
  );
}
