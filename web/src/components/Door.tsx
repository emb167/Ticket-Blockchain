import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { handoffAbi } from "../abi";
import { explain, nameOf, publicClient, sendHandoff, type Wallet } from "../chain";
import { HANDOFF_ADDRESS, QR_VALID_SECONDS } from "../config";
import type { Ticket } from "../types";
import { StatusLine, useAction } from "../useAction";

type Scan = { tokenId: bigint; ts: bigint; sig: `0x${string}` };
type Result = { scan: Scan; ticket: Ticket; signedByOwner: boolean; ageSeconds: number };

function parse(text: string): Scan {
  const data = JSON.parse(text.trim());
  if (!data.t || !data.ts || !data.sig) throw new Error("bad");
  return { tokenId: BigInt(data.t), ts: BigInt(data.ts), sig: data.sig };
}

/** Hill 3: door staff can tell a real holder from a screenshot in one scan. One big answer, with the reason. */
export function Door({ wallet, onChange }: { wallet: Wallet; onChange: () => void }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [admitted, setAdmitted] = useState("");
  const scanner = useRef<Html5Qrcode | null>(null);
  const action = useAction(onChange);

  async function inspect(raw: string) {
    setError("");
    setResult(null);
    setAdmitted("");
    action.clear();
    let scan: Scan;
    try {
      scan = parse(raw);
    } catch {
      setError("That isn't a Handoff entry pass.");
      return;
    }
    try {
      const ticket = await publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "verify", args: [scan.tokenId] });
      const hash = await publicClient.readContract({ address: HANDOFF_ADDRESS, abi: handoffAbi, functionName: "checkInHash", args: [scan.tokenId, scan.ts] });
      // Checks the signature against the CURRENT owner. Also works for smart-contract wallets.
      const signedByOwner = await publicClient.verifyMessage({ address: ticket.owner, message: { raw: hash }, signature: scan.sig });
      setResult({ scan, ticket, signedByOwner, ageSeconds: Math.floor(Date.now() / 1000) - Number(scan.ts) });
    } catch (err) {
      setError(explain(err));
    }
  }

  async function startCamera() {
    setScanning(true);
    const s = new Html5Qrcode("qr-reader");
    scanner.current = s;
    try {
      await s.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, async (decoded) => {
        await s.stop();
        setScanning(false);
        setText(decoded);
        inspect(decoded);
      }, () => {});
    } catch {
      setScanning(false);
      setError("Couldn't open the camera. Paste the code instead.");
    }
  }

  useEffect(() => () => void scanner.current?.stop().catch(() => {}), []);

  let answer: { tone: "good" | "bad"; title: string; reason: string } | null = null;
  if (result && admitted) answer = { tone: "good", title: "Admitted", reason: admitted };
  else if (result) {
    const fresh = result.ageSeconds <= QR_VALID_SECONDS;
    if (result.ticket.checkedIn) answer = { tone: "bad", title: "Do not admit", reason: "This ticket was already used." };
    else if (!result.signedByOwner)
      answer = {
        tone: "bad",
        title: "Do not admit",
        reason: `This pass wasn't made by the ticket's owner (${nameOf(result.ticket.owner)}). It's a screenshot or a sold ticket.`,
      };
    else if (!fresh) answer = { tone: "bad", title: "Ask for a fresh pass", reason: "This pass expired. The holder can make a new one in a second." };
    else answer = { tone: "good", title: "Admit", reason: `${nameOf(result.ticket.owner)} owns ticket #${result.scan.tokenId} for ${result.ticket.eventName}.` };
  }

  return (
    <section>
      <h2>Door check-in</h2>
      <div className="card">
        <div className="inline">
          <button onClick={startCamera} disabled={scanning}>{scanning ? "Point the camera at the pass…" : "Scan entry pass"}</button>
        </div>
        <div id="qr-reader" className={scanning ? "reader" : "reader hidden"} />
        <details>
          <summary className="hint">Or paste a pass code</summary>
          <textarea rows={3} placeholder='{"t":"1","ts":"…","sig":"0x…"}' value={text} onChange={(e) => setText(e.target.value)} />
          <button className="secondary" onClick={() => inspect(text)} disabled={!text}>Check pass</button>
        </details>
        {error && <p className="status error">{error}</p>}
      </div>

      {answer && result && (
        <div className={`verdict-banner door ${answer.tone}`}>
          <h2>{answer.title}</h2>
          <p>{answer.reason}</p>
          {answer.tone === "good" && !admitted && (
            <button
              className="primary-lg"
              disabled={action.busy}
              onClick={() =>
                action.run("Marking the ticket as used…", async () => {
                  await sendHandoff(wallet, "checkIn", [result.scan.tokenId, result.scan.ts, result.scan.sig]);
                  setAdmitted(`Welcome in, ${nameOf(result.ticket.owner)}! Ticket #${result.scan.tokenId} is now used and can't get anyone else in.`);
                  return "";
                })
              }
            >
              Let them in
            </button>
          )}
        </div>
      )}
      {action.status.kind !== "ok" && <StatusLine status={action.status} />}
    </section>
  );
}
