# Handoff — safe ticket resale between strangers

Buying a ticket from a stranger online (Facebook Marketplace, a group chat) is how most ticket scams happen.
Handoff makes that trade safe with three guarantees, each enforced by the smart contract:

1. **Check before you pay.** Anyone can look up who owns a ticket right now (`verify`).
2. **One-step swap.** The buyer's USDC and the ticket change hands in a single transaction (`buyResale`). Either both happen or neither does.
3. **Can't be sold twice.** Once the ticket moves, the seller no longer has it. A screenshot can be copied; a token can't.

At the door, the holder signs a fresh message from their wallet, so a screenshot of someone else's QR code is useless (`checkIn`).

## Project layout

```
handoff/
├── src/Handoff.sol          # the smart contract
├── test/Handoff.t.sol       # 24 tests, one per claim in the design doc
├── test/mocks/MockUSDC.sol  # fake USDC for tests only
├── script/Deploy.s.sol      # deploys to Base Sepolia
├── foundry.toml             # compiler + network settings
├── .env.example             # settings template (copy to .env)
├── .github/workflows/test.yml  # runs the tests on every push to GitHub
└── lib/                     # dependencies (OpenZeppelin, forge-std), installed by forge
```

## Commands

| Command | What it does |
| --- | --- |
| `forge build` | Compile the contracts |
| `forge test` | Run all tests (expect `24 passed`) |
| `forge test -vvvv --match-test test_ResaleSwapsTicketAndSplitsMoney` | Run one test with a full trace |
| `forge coverage` | Show which lines the tests cover |
| `forge script script/Deploy.s.sol --rpc-url base_sepolia --account deployer --broadcast --verify` | Deploy to Base Sepolia testnet |

## Deploying to Base Sepolia (testnet, free)

1. Install a wallet (MetaMask or Coinbase Wallet) and add the Base Sepolia network (chain ID 84532).
2. Get free Base Sepolia ETH for gas from a faucet, and free test USDC from https://faucet.circle.com (choose Base Sepolia).
3. Import your wallet into Foundry's encrypted keystore, so the private key never sits in a file:
   `cast wallet import deployer --interactive`
4. `cp .env.example .env`, fill in `TREASURY_ADDRESS`, then `source .env`.
5. Run the deploy command above. It prints the contract address. Save it.

## Known limitations (on purpose, for a 2-week build)

- `ticketsOf` and `listings` loop over every ticket. Fine for a demo; a real app would read events through an indexer.
- No refunds if an event is cancelled.
- Smart wallets that haven't been deployed yet (ERC-6492) can't check in until their first transaction.
- `gift` lets two people trade off-chain and skip the price cap. They also lose the buyer protection, which is the point of the product.
