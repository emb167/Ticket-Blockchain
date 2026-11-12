# Handoff web app (local demo)

React + TypeScript (Vite) front end that talks to the Handoff contract with viem.
It uses Anvil's four public test accounts so you can play every role in one browser.

## Run it

1. Terminal tab 1 (repo root): `anvil`
2. Terminal tab 2 (repo root): deploy the demo
   `forge script script/DeployLocal.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80`
3. Terminal tab 2: `cd web && npm install && npm run dev`, then open http://localhost:5173

## Demo script (use the dark demo bar to switch who you are)

1. **Alice** → Events → Buy ticket
2. **Alice** → My tickets → Sell → List → Copy sale link
3. **Bob** → paste the link in the address bar → Buy → Confirm and pay
4. **Organizer** (a third buyer) → same link → "Not for sale. Bob owns it right now." Alice can't sell it twice.
5. **Bob** → My tickets → Show entry pass → copy the code
6. **Door staff** → Door → paste → Check pass → Let them in

## If you change the contract

`forge build` (repo root), then `npm run abi` (in web/) to copy the new ABI into `src/abi.ts`.
