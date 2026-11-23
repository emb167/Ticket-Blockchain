import { useEffect, useMemo, useState } from "react";
import { addressOf, ethBalance, explain, explorerLink, mintTestUsdc, publicClient, usd, usdcBalance, walletFor } from "./chain";
import { DEMO_ACCOUNTS, DEMO_KEYS_MISSING, HANDOFF_ADDRESS, IS_TESTNET, LOW_GAS_WEI } from "./config";
import { go, useRoute } from "./route";
import { Home } from "./components/Home";
import { TicketPage } from "./components/TicketPage";
import { MyTickets } from "./components/MyTickets";
import { Events } from "./components/Events";
import { Door } from "./components/Door";

const NAV = [
  { path: "/", page: "home", label: "Check a ticket" },
  { path: "/tickets", page: "tickets", label: "My tickets" },
  { path: "/events", page: "events", label: "Events" },
  { path: "/door", page: "door", label: "Door" },
] as const;

export default function App() {
  const route = useRoute();
  const [who, setWho] = useState(1); // start as Alice
  const [refreshKey, setRefreshKey] = useState(0);
  const [balances, setBalances] = useState<bigint[]>([]);
  const [online, setOnline] = useState<boolean | null>(null);
  const [gas, setGas] = useState<bigint | null>(null);
  const [minting, setMinting] = useState("");

  const wallet = useMemo(() => walletFor(DEMO_ACCOUNTS[who].key), [who]);
  const refresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    publicClient
      .getChainId()
      .then(() => setOnline(true))
      .then(() => Promise.all(DEMO_ACCOUNTS.map((a) => usdcBalance(addressOf(a.key)))))
      .then(setBalances)
      .catch(() => setOnline(false));
  }, [refreshKey]);

  useEffect(() => {
    ethBalance(wallet.account.address).then(setGas).catch(() => setGas(null));
  }, [wallet, refreshKey]);

  async function topUp() {
    setMinting("Adding $100 test USDC…");
    try {
      await mintTestUsdc(wallet, 100);
      setMinting("");
      refresh();
    } catch (err) {
      setMinting(explain(err));
    }
  }

  return (
    <>
      <div className="demo-bar" role="radiogroup" aria-label="Demo: choose who you are">
        <span className="demo-label">Demo · you are</span>
        {DEMO_ACCOUNTS.map((a, i) => (
          <button
            key={a.name}
            role="radio"
            aria-checked={who === i}
            className={who === i ? "who active" : "who"}
            onClick={() => setWho(i)}
            title={a.role}
          >
            {a.name}
            <span>{balances[i] !== undefined ? usd(balances[i]) : "…"}</span>
          </button>
        ))}
        <button className="who topup" onClick={topUp} disabled={!!minting && minting.startsWith("Adding")} title="Test USDC is free and worthless">
          + $100 test USDC
        </button>
        {minting && <span className="demo-note">{minting}</span>}
      </div>

      <div className="app">
        <header>
          <button className="brand" onClick={() => go("/")}>
            <span className="logo" aria-hidden>⇄</span>
            <span>
              <strong>Handoff</strong>
              <small>Buy tickets from strangers without getting scammed</small>
            </span>
          </button>
          <nav>
            {NAV.map((n) => (
              <a key={n.path} href={`#${n.path}`} className={route.page === n.page ? "active" : ""}>
                {n.label}
              </a>
            ))}
          </nav>
        </header>

        {online === false && (
          <p className="status error banner">
            {IS_TESTNET ? (
              "Can't reach the Base Sepolia test network right now. Wait a moment and reload."
            ) : (
              <>
                Can't reach the local blockchain. Start it with <code>anvil</code> in a Terminal tab, run the DeployLocal
                script, then reload this page.
              </>
            )}
          </p>
        )}
        {DEMO_KEYS_MISSING && (
          <p className="status error banner">Setup needed: the VITE_DEMO_KEYS setting is missing, so the demo wallets can't sign anything.</p>
        )}
        {online && gas !== null && gas < LOW_GAS_WEI && (
          <p className="status error banner">
            {DEMO_ACCOUNTS[who].name}'s demo wallet is out of free test ETH for network fees. Refill it at a Base Sepolia
            faucet with this address: <code>{wallet.account.address}</code>
          </p>
        )}

        <main>
          {route.page === "home" && <Home refreshKey={refreshKey} />}
          {route.page === "ticket" && <TicketPage id={route.id} wallet={wallet} refreshKey={refreshKey} onChange={refresh} />}
          {route.page === "tickets" && <MyTickets wallet={wallet} refreshKey={refreshKey} onChange={refresh} />}
          {route.page === "events" && <Events wallet={wallet} refreshKey={refreshKey} onChange={refresh} />}
          {route.page === "door" && <Door wallet={wallet} onChange={refresh} />}
        </main>

        <footer>
          {IS_TESTNET ? (
            <>
              Running on Base Sepolia, a public test network: everything here is real blockchain activity, but the money is
              free test tokens. The demo bar switches between four demo wallets so one person can play every role.{" "}
              <a href={explorerLink("address", HANDOFF_ADDRESS)!} target="_blank" rel="noreferrer">
                See the contract on Basescan
              </a>
              .
            </>
          ) : (
            <>
              Local demo on Anvil (chain 31337). The demo bar switches between Anvil's public test accounts so one person
              can play every role. Never use them with real money.
            </>
          )}
        </footer>
      </div>
    </>
  );
}
