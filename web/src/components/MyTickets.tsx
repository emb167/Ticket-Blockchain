import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { handoffAbi } from "../abi";
import { addressOf, publicClient, sendHandoff, toUnits, usd, type Wallet } from "../chain";
import { DEMO_ACCOUNTS, HANDOFF_ADDRESS, QR_VALID_SECONDS } from "../config";
import { go, ticketLink } from "../route";
import { eventDate, type Ticket } from "../types";
import { StatusLine, useAction } from "../useAction";

export function MyTickets({ wallet, refreshKey, onChange }: { wallet: Wallet; refreshKey: number; onChange: () => void }) {
  const [tickets, setTickets] = useState<readonly Ticket[] | null>(null);
  const me = wallet.account.address;

  useEffect(() => {
    publicClient
      .readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "ticketsOf", args: [me] })
      .then(setTickets)
      .catch(() => setTickets([]));
  }, [me, refreshKey]);

  if (tickets === null) return <p className="muted">Loading your tickets…</p>;

  return (
    <section>
      <h2>My tickets</h2>
      {tickets.length === 0 && (
        <div className="empty">
          <p>No tickets in this wallet.</p>
          <button className="secondary" onClick={() => go("/events")}>Browse events</button>
        </div>
      )}
      <div className="cards">
        {tickets.map((t) => (
          <TicketStub key={t.tokenId.toString()} ticket={t} wallet={wallet} onChange={onChange} />
        ))}
      </div>
    </section>
  );
}

type Panel = "none" | "sell" | "pass" | "gift";

function TicketStub({ ticket: t, wallet, onChange }: { ticket: Ticket; wallet: Wallet; onChange: () => void }) {
  const [panel, setPanel] = useState<Panel>("none");
  const [price, setPrice] = useState((Number(t.maxResalePrice) / 1e6).toString());
  const [giftTo, setGiftTo] = useState("");
  const [copied, setCopied] = useState(false);
  const action = useAction(onChange);
  const listed = t.listedPrice > 0n;
  const resaleOff = t.maxResalePrice === 0n;
  const overCap = toUnits(price) > t.maxResalePrice;
  const others = DEMO_ACCOUNTS.filter((a) => addressOf(a.key) !== wallet.account.address);
  const toggle = (p: Panel) => setPanel(panel === p ? "none" : p);

  function copyLink() {
    navigator.clipboard?.writeText(ticketLink(t.tokenId)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className={`card stub ${t.checkedIn ? "used" : ""}`}>
      <div className="card-top">
        <span className="eyebrow">Ticket #{t.tokenId.toString()}</span>
        <span className={`chip ${t.checkedIn ? "chip-used" : listed ? "chip-sale" : "chip-held"}`}>
          {t.checkedIn ? "Used" : listed ? `For sale · ${usd(t.listedPrice)}` : "Yours"}
        </span>
      </div>
      <h3 className="big">{t.eventName}</h3>
      <p className="muted">{eventDate(t.startTime)}</p>

      {!t.checkedIn && (
        <div className="actions">
          <button onClick={() => toggle("pass")}>{panel === "pass" ? "Hide entry pass" : "Show entry pass"}</button>
          {!listed ? (
            <button className="secondary" disabled={resaleOff} onClick={() => toggle("sell")}>
              {resaleOff ? "Resale off" : "Sell"}
            </button>
          ) : (
            <button className="secondary" onClick={copyLink}>{copied ? "Link copied" : "Copy sale link"}</button>
          )}
          <button className="secondary" onClick={() => toggle("gift")}>Give to a friend</button>
        </div>
      )}

      {panel === "sell" && !listed && (
        <div className="panel">
          <label className="field">
            Your price (max {usd(t.maxResalePrice)}, set by the organizer)
            <div className="inline">
              <span>$</span>
              <input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={overCap} />
            </div>
          </label>
          {overCap && <p className="status error">That's above the {usd(t.maxResalePrice)} cap. Handoff won't let tickets be scalped.</p>}
          <p className="hint">The ticket stays in your wallet until someone buys it. You can stop selling any time.</p>
          <button
            disabled={action.busy || overCap || toUnits(price) === 0n}
            onClick={() =>
              action.run("Listing…", async () => {
                await sendHandoff(wallet, "list", [t.tokenId, toUnits(price)]);
                setPanel("none");
                return `Listed for ${usd(toUnits(price))}. Click "Copy sale link" and send it to your buyer.`;
              })
            }
          >
            List for {usd(toUnits(price))}
          </button>
        </div>
      )}

      {listed && !t.checkedIn && (
        <div className="panel share">
          <p className="hint">Send this link to your buyer. It shows them the ticket's owner and history, and lets them pay safely.</p>
          <code className="link">{ticketLink(t.tokenId)}</code>
          <button
            className="text-btn"
            disabled={action.busy}
            onClick={() =>
              action.run("Stopping the sale…", async () => {
                await sendHandoff(wallet, "cancelListing", [t.tokenId]);
                return "No longer for sale.";
              })
            }
          >
            Stop selling
          </button>
        </div>
      )}

      {panel === "gift" && (
        <div className="panel">
          <p className="hint">Gifting is free. Only give tickets to people you know; if someone pays you outside Handoff, neither of you is protected.</p>
          <div className="inline">
            <select value={giftTo} onChange={(e) => setGiftTo(e.target.value)} aria-label="Friend">
              <option value="">Choose a friend…</option>
              {others.map((a) => (
                <option key={a.name} value={addressOf(a.key)}>{a.name}</option>
              ))}
            </select>
            <button
              disabled={!giftTo || action.busy}
              onClick={() =>
                action.run("Sending…", async () => {
                  await sendHandoff(wallet, "gift", [t.tokenId, giftTo]);
                  return "Sent.";
                })
              }
            >
              Give ticket
            </button>
          </div>
        </div>
      )}

      {panel === "pass" && <EntryPass wallet={wallet} tokenId={t.tokenId} />}

      <StatusLine status={action.status} />
      <button className="text-btn" onClick={() => go(`/ticket/${t.tokenId}`)}>View ticket history →</button>
    </div>
  );
}

/** Signs "I hold ticket #N right now" and shows it as a QR code that expires in 5 minutes. */
function EntryPass({ wallet, tokenId }: { wallet: Wallet; tokenId: bigint }) {
  const [code, setCode] = useState("");
  const [img, setImg] = useState("");
  const [left, setLeft] = useState(QR_VALID_SECONDS);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ts = BigInt(Math.floor(Date.now() / 1000));
      const hash = await publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "checkInHash", args: [tokenId, ts] });
      const sig = await wallet.account.signMessage({ message: { raw: hash } });
      const payload = JSON.stringify({ t: tokenId.toString(), ts: ts.toString(), sig });
      if (cancelled) return;
      setCode(payload);
      setImg(await QRCode.toDataURL(payload, { margin: 1, width: 260 }));
      setLeft(QR_VALID_SECONDS);
    })();
    const timer = window.setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tokenId, wallet, round]);

  if (!code) return <p className="muted">Signing your pass…</p>;
  const expired = left === 0;

  return (
    <div className="pass">
      <img src={img} alt={`Entry pass for ticket ${tokenId}`} className={expired ? "faded" : ""} />
      {expired ? (
        <button onClick={() => setRound(round + 1)}>Make a fresh pass</button>
      ) : (
        <p className="hint">Show this at the door. Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}, and stops working if you sell the ticket.</p>
      )}
      <details>
        <summary className="hint">No camera at the door? Show the code as text</summary>
        <code className="entry-code">{code}</code>
        <button className="text-btn" onClick={() => navigator.clipboard?.writeText(code).catch(() => {})}>Copy code</button>
      </details>
    </div>
  );
}
