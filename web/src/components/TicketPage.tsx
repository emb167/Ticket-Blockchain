import { useEffect, useState } from "react";
import { handoffAbi } from "../abi";
import { approveUsdc, explain, explorerLink, nameOf, publicClient, sendHandoff, usd, type Wallet } from "../chain";
import { HANDOFF_ADDRESS } from "../config";
import { ago, loadHistory, type HistoryItem } from "../history";
import { go } from "../route";
import { eventDate, type Ticket } from "../types";
import { StatusLine, useAction } from "../useAction";

type Loaded = { ticket: Ticket; history: HistoryItem[]; royaltyBps: number; feeBps: number };

type Verdict = { tone: "good" | "warn" | "bad" | "mine"; title: string; body: string };

function verdictFor(t: Ticket, isMine: boolean): Verdict {
  const started = Number(t.startTime) * 1000 <= Date.now();
  if (isMine) return { tone: "mine", title: "This is your ticket", body: "Manage it from My tickets." };
  if (t.checkedIn)
    return { tone: "bad", title: "Don't pay: this ticket was already used", body: "It was scanned at the door and can't get anyone in." };
  if (started)
    return { tone: "bad", title: "Don't pay: the event has started", body: "Resales close when the event begins." };
  if (t.listedPrice === 0n)
    return {
      tone: "warn",
      title: `Not for sale. ${nameOf(t.owner)} owns it right now.`,
      body: "If someone else is asking you to pay for this ticket, they don't have it. Only buy through Handoff, from the current owner.",
    };
  return {
    tone: "good",
    title: "Safe to buy through Handoff",
    body: `It's real, unused, and owned by ${nameOf(t.owner)}. Your money and the ticket swap in one step, so you can't pay without getting it.`,
  };
}

/** A ticket's "passport": who owns it, its history, and the one action that makes sense right now. */
export function TicketPage({ id, wallet, refreshKey, onChange }: { id: string; wallet: Wallet; refreshKey: number; onChange: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const buy = useAction(onChange);
  const me = wallet.account.address.toLowerCase();

  useEffect(() => {
    let live = true;
    setError("");
    (async () => {
      try {
        const ticket = await publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "verify", args: [BigInt(id)] });
        const [history, info, feeBps] = await Promise.all([
          loadHistory(ticket.tokenId),
          publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "eventInfo", args: [ticket.eventId] }),
          publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "platformFeeBps" }),
        ]);
        if (live) setData({ ticket, history, royaltyBps: info[5], feeBps });
      } catch (err) {
        if (live) {
          setData(null);
          setError(explain(err));
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [id, refreshKey]);

  useEffect(() => {
    setConfirming(false);
    buy.clear(); // a message meant for the previous viewer shouldn't follow you to another account
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, me]);

  if (error)
    return (
      <section>
        <div className="verdict-banner bad">
          <h2>Don't pay: ticket #{id} doesn't exist</h2>
          <p>{error} Whoever sent you this number is offering a ticket that was never issued.</p>
        </div>
        <button className="secondary" onClick={() => go("/")}>Check another ticket</button>
      </section>
    );
  if (!data) return <p className="muted">Reading ticket #{id} from the blockchain…</p>;

  const { ticket: t, history, royaltyBps, feeBps } = data;
  const isMine = t.owner.toLowerCase() === me;
  const v = verdictFor(t, isMine);
  const resales = history.filter((h) => h.kind === "sold").length;
  const fee = (t.listedPrice * BigInt(feeBps)) / 10_000n;
  const royalty = (t.listedPrice * BigInt(royaltyBps)) / 10_000n;
  const toSeller = t.listedPrice - fee - royalty;

  function purchase() {
    buy.run("Step 1 of 2: approving exactly the price…", async (step) => {
      await approveUsdc(wallet, t.listedPrice);
      step("Step 2 of 2: swapping your USDC for the ticket…");
      await sendHandoff(wallet, "buyResale", [t.tokenId, t.listedPrice]);
      setConfirming(false);
      return `It's yours. Ticket #${t.tokenId} moved to you and ${nameOf(t.owner)} was paid, in the same transaction.`;
    });
  }

  return (
    <section className="passport">
      <div className={`verdict-banner ${v.tone}`}>
        <h2>{v.title}</h2>
        <p>{v.body}</p>
      </div>

      <div className="passport-grid">
        <div className="card stub">
          <span className="eyebrow">Ticket #{t.tokenId.toString()}</span>
          <h3 className="big">{t.eventName}</h3>
          <p className="muted">{eventDate(t.startTime)}</p>
          <dl>
            <dt>Current owner</dt>
            <dd>
              <strong>{nameOf(t.owner)}</strong>{" "}
              {explorerLink("address", t.owner) ? (
                <a className="mono" href={explorerLink("address", t.owner)!} target="_blank" rel="noreferrer">
                  {t.owner.slice(0, 6)}…{t.owner.slice(-4)}
                </a>
              ) : (
                <span className="mono">{t.owner.slice(0, 6)}…{t.owner.slice(-4)}</span>
              )}
            </dd>
            <dt>Status</dt>
            <dd>{t.checkedIn ? "Used" : t.listedPrice > 0n ? `For sale at ${usd(t.listedPrice)}` : "Not for sale"}</dd>
            <dt>Face value</dt>
            <dd>{usd(t.faceValue)}</dd>
            <dt>Resale cap</dt>
            <dd>{t.maxResalePrice === 0n ? "Resale off" : usd(t.maxResalePrice)}</dd>
            <dt>Times resold</dt>
            <dd>{resales}</dd>
          </dl>

          {v.tone === "good" && !confirming && (
            <button className="primary-lg" onClick={() => setConfirming(true)}>
              Buy for {usd(t.listedPrice)}
            </button>
          )}
          {v.tone === "good" && confirming && (
            <div className="confirm">
              <p><strong>Before you pay</strong></p>
              <table>
                <tbody>
                  <tr><td>You pay</td><td>{usd(t.listedPrice)}</td></tr>
                  <tr><td>{nameOf(t.owner)} receives</td><td>{usd(toSeller)}</td></tr>
                  <tr><td>Organizer royalty ({royaltyBps / 100}%)</td><td>{usd(royalty)}</td></tr>
                  <tr><td>Handoff fee ({feeBps / 100}%)</td><td>{usd(fee)}</td></tr>
                </tbody>
              </table>
              <p className="hint">Your wallet approves exactly {usd(t.listedPrice)}, nothing more. If the seller changes the price, the purchase stops.</p>
              <div className="inline">
                <button disabled={buy.busy} onClick={purchase}>Confirm and pay</button>
                <button className="secondary" disabled={buy.busy} onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </div>
          )}
          <StatusLine status={buy.status} />
        </div>

        <div className="card">
          <h3>Ticket history</h3>
          <p className="hint">Read from the blockchain. Nobody, including the seller, can change or delete these entries.</p>
          <ol className="timeline">
            {history.map((h) => (
              <li key={`${h.block}-${h.index}`} className={h.kind}>
                <span>{h.text}</span>
                <time className="muted small">
                  {ago(h.time)} · block {h.block.toString()}
                  {explorerLink("tx", h.tx) && (
                    <>
                      {" · "}
                      <a href={explorerLink("tx", h.tx)!} target="_blank" rel="noreferrer">
                        proof on Basescan
                      </a>
                    </>
                  )}
                </time>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
