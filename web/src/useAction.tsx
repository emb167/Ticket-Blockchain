import { useState } from "react";
import { explain } from "./chain";

export type Status = { kind: "idle" | "busy" | "ok" | "error"; text: string };

/** Runs a blockchain action and keeps a one-line status message for the UI. */
export function useAction(onDone?: () => void) {
  const [status, setStatus] = useState<Status>({ kind: "idle", text: "" });

  async function run(busyText: string, action: (step: (t: string) => void) => Promise<string>) {
    setStatus({ kind: "busy", text: busyText });
    try {
      const done = await action((t) => setStatus({ kind: "busy", text: t }));
      setStatus({ kind: "ok", text: done });
      onDone?.();
    } catch (err) {
      setStatus({ kind: "error", text: explain(err) });
    }
  }

  return { status, run, busy: status.kind === "busy", clear: () => setStatus({ kind: "idle", text: "" }) };
}

export function StatusLine({ status }: { status: Status }) {
  if (status.kind === "idle") return null;
  return <p className={`status ${status.kind}`}>{status.text}</p>;
}
