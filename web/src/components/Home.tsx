import { useEffect, useState } from "react";
import { handoffAbi } from "../abi";
import { nameOf, publicClient, usd } from "../chain";
import { HANDOFF_ADDRESS } from "../config";
import { go } from "../route";
import type { Ticket } from "../types";

/** Hill 1: a buyer can check any ticket before paying. So checking is the first thing on the page. */
export function Home({ refreshKey }: { refreshKey: number }) {
  const [input, setInput] = useState("");
  const [listings, setListings] = useState<readonly Ticket[] | null>(null);

  useEffect(() => {
    publicClient
      .readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "listings" })
      .then(setListings)
      .catch(() => setListings([]));
  }, [refreshKey]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // Accept a ticket number or a pasted Handoff link like ".../#/ticket/12"
    const id = input.match(/ticket\/(\d+)/)?.[1] ?? input.match(/\d+/)?.[0];
    if (id) go(`/ticket/${id}`);
  }

  return (
    <section>
      <div className="hero">
        <h2>Got offered a ticket? Check it before you pay.</h2>
        <p>
          Paste the Handoff link or ticket number the seller sent you. You'll see who owns it right now and everything
          that's happened to it, straight from the blockchain, where the seller can't edit anything.
        </p>
        <form className="check" onSubmit={submit}>
          <input
            aria-label="Ticket link or number"
            placeholder="Paste a Handoff link or ticket number"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button disabled={!/\d/.test(input)}>Check ticket</button>
        </form>
      </div>

      <ol className="how">
        <li>
          <strong>Check who owns it</strong>
          <span>See the current owner and its full history, so you know it hasn't been sold or used already.</span>
        </li>
        <li>
          <strong>Pay through Handoff</strong>
          <span>Your money and the ticket swap in one step. If the ticket doesn't move, you don't pay.</span>
        </li>
        <li>
          <strong>Show a live entry pass</strong>
          <span>Your pass is signed by your wallet and expires in 5 minutes, so a screenshot is useless.</span>
        </li>
      </ol>

      <h3 className="spaced">For sale right now</h3>
      {listings === null && <p className="muted">Loading…</p>}
      {listings?.length === 0 && <p className="muted">Nothing for sale right now.</p>}
      <div className="cards">
        {listings?.map((t) => (
          <button key={t.tokenId.toString()} className="card link-card" onClick={() => go(`/ticket/${t.tokenId}`)}>
            <div className="card-top">
              <h3>{t.eventName}</h3>
              <span className="pill">#{t.tokenId.toString()}</span>
            </div>
            <p>
              <strong>{usd(t.listedPrice)}</strong> <span className="muted">· seller {nameOf(t.owner)}</span>
            </p>
            <span className="muted small">View ticket →</span>
          </button>
        ))}
      </div>
    </section>
  );
}
