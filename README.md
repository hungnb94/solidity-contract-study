# Bond tokenization with ERC-3643

Capstone assignment: issue corporate bonds as tokens. Only investors who have passed KYC can hold them, and interest is paid on the balance at the record date.

> **When you come back to this project:** read [Progress](#1-progress), then [Settled decisions](#4-settled-decisions). Tick off each task as you finish it.

## 1. Progress

**Status (27 December 2026):** the part that runs on the local network is done and checked: 48 contract tests, 76 backend tests, the typecheck and the 8-step demo all pass; the demo also runs from a clean clone. The Sepolia and Tenderly parts **have not been run**, so Day 5 and Day 9 are not ticked.

**Next:** deploy, upgrade and verify on [Sepolia](#sepolia-not-run-yet), then analyze a failed transaction on Tenderly. Both need your own test wallet and accounts.

### Week 1: smart contracts

- [x] **Day 1: project foundation.** Install the libraries, edit `hardhat.config.js` as described in [section 7](#7-setup-and-running), write `MockUSD` (ERC-20, 6 decimals) and its tests.
  - *Done when:* `npx hardhat build` and `npx hardhat test` pass.
  - *Current state:* Done, checked on the local network.
- [x] **Day 2: ERC-3643.** Write the function that deploys the T-REX suite and the one that grants KYC, shared by tests and scripts.
  - *Done when:* tests T1, T2 and T3 pass.
  - *Current state:* Done, checked on the local network.
- [x] **Day 3: `BalanceHistoryModule`.** Store the balance history by block.
  - *Done when:* tests T4 and T5 pass.
  - *Current state:* Done, checked on the local network.
- [x] **Day 4: `BondSale` and `CouponDistributor` V1.** Buy bonds, declare a coupon, claim interest.
  - *Done when:* tests T6 to T9 pass.
  - *Current state:* Done, checked on the local network.
- [ ] **Day 5: proxy and testnet.** Write `CouponDistributorV2`, test the upgrade, deploy and verify on Sepolia.
  - *Done when:* tests T10 and T11 pass and the contract addresses are saved in `deployments/sepolia.json`.
  - *Current state:* The local part (V2, tests T10 and T11, the deploy and upgrade scripts) is checked; the verify script is written but has not been run. Deploying and verifying on Sepolia **has not been run**, and `deployments/sepolia.json` does not exist yet.

### Week 2: NodeJS integration

- [x] **Day 6: backend skeleton.** TypeScript, Express, SQLite, an EtherJs connection, reading token information and balances.
  - *Done when:* `GET /bond` returns the correct on-chain data.
  - *Current state:* Done, checked on the local network.
- [x] **Day 7: writing on-chain data.** APIs to approve/revoke KYC and declare coupons; transaction status tracking.
  - *Done when:* KYC is approved through the API and `isVerified` then returns `true`.
  - *Current state:* Done, checked on the local network.
- [x] **Day 8: indexer.** Read events, store them in the database, build the list of bondholders.
  - *Done when:* after stopping the indexer, making transactions and starting it again, the balances in the database still match the chain.
  - *Current state:* Done, checked on the local network.
- [ ] **Day 9: debugging.** Decode revert errors, analyze a failed transaction on Tenderly.
  - *Done when:* `docs/debug-case.md` records the cause, the trace and the fix.
  - *Current state:* The local part exists: revert decoding and [`docs/debug-case.md`](docs/debug-case.md) with a real trace from Hardhat. The Tenderly analysis **has not been run**.
- [x] **Day 10: demo.** Write a script that runs the whole [demo scenario](#9-demo-scenario), finish the documentation.
  - *Done when:* someone else can clone the repo and run the demo using only the README.
  - *Current state:* Done, checked on the local network.

**If time runs short**, cut in this order: the web UI (already out of scope), `BondSale` (have the agent mint directly instead), the coupon declaration API (use a script instead). Do not cut the tests, the proxy or the indexer.

## 2. Goals

| Company requirement | How it is met |
|---|---|
| At least 2 languages | Solidity, TypeScript |
| At least 2 platforms | EVM blockchain, NodeJS backend |
| Write and deploy a contract with a proxy | `CouponDistributor` (UUPS), upgraded from V1 to V2 |
| Understand ERC-20 and ERC-3643 | `MockUSD` and the bond token |
| Call functions, update on-chain data | KYC and coupon payment APIs |
| Debug, understand on-chain events | Indexer, revert decoding, Tenderly |

**Out of scope:** web UI, real KYC, real money, mainnet, a secondary market exchange.

**Extensions if time allows:** principal repayment at maturity, balance limits (`MaxBalanceModule`), country restrictions (`CountryRestrictModule`), a web/mobile app.

## 3. Architecture

```text
  Investor (own wallet)           Issuer
          |                               |
          |                        Backend NodeJS -------- SQLite
          |                        API + indexer
          |                               |
          | buy, transfer, claim          | KYC, declare coupon, read events
          v                               v
  +---------------------- EVM (Sepolia) -----------------------+
  |  BondSale ------- mint -----> Token ERC-3643               |
  |     |                          |         |                 |
  |     | payment                  |         | ask KYC         |
  |     v                          |         v                 |
  |  MockUSD                       |   IdentityRegistry        |
  |     ^                          |         |                 |
  |     | coupons                  |         v                 |
  |     |                          |   ONCHAINID + ClaimIssuer |
  |     |                          v                           |
  |     |                   ModularCompliance                  |
  |     |                          | every balance change      |
  |     |                          v                           |
  |  CouponDistributor ---> BalanceHistoryModule               |
  |  (UUPS proxy)     balance at record block                  |
  +------------------------------------------------------------+
```

### Contracts

| Contract | Source | Responsibility |
|---|---|---|
| T-REX suite (Token, registries, compliance) | Library | The ERC-3643 bond token |
| ONCHAINID (Identity, ClaimIssuer, IdFactory) | Library | Identity and KYC claims |
| `MockUSD` | Own code | Simulated payment currency, ERC-20 |
| `BalanceHistoryModule` | Own code | Compliance module that stores balances by block |
| `BondSale` | Own code | Collects mUSD and mints bonds in the same transaction |
| `CouponDistributor` | Own code | Declares coupons and lets bondholders claim interest |

### Roles and keys

| Role | Permissions | Key holder |
|---|---|---|
| Owner | Deploy, upgrade, create ONCHAINIDs, declare coupons, revoke claims | Backend |
| Agent | Register investors, mint, freeze, recover wallets | Backend; `BondSale` also needs this role on the Token |
| Claim signer | Sign KYC claims | Backend |
| Investor | Add claims, buy, transfer, claim interest | The investor |

The backend **never** holds investors' keys. The API only returns calldata for them to sign themselves. In the demo, the script plays the investors using test wallets.

## 4. Settled decisions

| Decision | Reason |
|---|---|
| Use T-REX 4.1.6 instead of writing our own ERC-3643 | The standard is large; our own version would be error-prone and would not be finished in time |
| OpenZeppelin **4.9.6**, not v5 | T-REX 4.1.6 is written for OpenZeppelin v4 |
| Two compilers: 0.8.17 and 0.8.28 | T-REX is locked to 0.8.17; 0.8.28 is left over from `PiggyBank`, which has been removed |
| The bond has 0 decimals | Bonds are not split, interest is an integer multiplication, and there is no rounding error |
| Balance history lives in a compliance module | The T-REX token has no snapshots; the module is called on mint, burn and transfer, so the token does not need changing |
| Investors claim interest themselves (pull) | No loop over every bondholder, and one failing wallet does not block the others |
| Only `CouponDistributor` has its own UUPS upgrade | Enough to learn proxies; T-REX already has its own proxy mechanism |
| SQLite | No server to install, and it has transactions for the indexer |

## 5. Detailed design

### KYC

1. The owner creates an ONCHAINID for the investor with `IdFactory.createIdentity`.
2. The claim signer signs `keccak256(abi.encode(identity, topic, data))` with `signMessage`.
3. The investor calls `identity.addClaim(...)` from their own wallet.
4. The agent calls `IdentityRegistry.registerIdentity(wallet, identity, country)`.
5. `isVerified(wallet)` returns `true`.

**Revocation** takes two transactions: the owner calls `ClaimIssuer.revokeClaimBySignature`, then the agent calls `IdentityRegistry.deleteIdentity(wallet)`. The first one is not enough: `ClaimIssuer` records revocations by the exact bytes of the signature, while the same signature can also be written another way (`v` as 0/1 instead of 27/28). Investors hold the key to their own identity, so they could add the claim again in that other form. Once the wallet is no longer in the registry, `isVerified` stays `false` until it is approved again. If the process is interrupted between the two transactions, call revoke again.

**Privacy:** `data` contains only a random reference code. Do not put names, ID document numbers or hashes of them on-chain, because the hash of guessable data can be reversed by brute force.

### `BondSale`

- `buy(quantity)`: checks the issuance limit, transfers `quantity * price` mUSD to the issuer's wallet, then calls `token.mint(msg.sender, quantity)`.
- The token itself rejects buyers without KYC; the whole transaction then reverts and no money is taken.

### `BalanceHistoryModule`

- Inherits `AbstractModule` and uses OpenZeppelin's `Checkpoints` library.
- `balanceOfAt(compliance, account, blockNumber)` and `totalSupplyAt(compliance, blockNumber)`.
- Must be attached **before the first mint**. `canComplianceBind` returns `false` if `totalSupply > 0`.
- Do not remove the module or change the compliance contract after issuance, or the history will have gaps.

### `CouponDistributor` V1

- `declareCoupon(recordBlock, amountPerBond)`: `recordBlock` must be in the past; the full `totalSupplyAt * amountPerBond` is funded at declaration.
- Each `recordBlock` can be used for only **one** coupon (`RecordBlockAlreadyUsed`), so calling `POST /coupons` again does not fund and pay the interest twice.
- `claim(couponId)`: pays `balanceOfAt * amountPerBond`, once per wallet per coupon. The recipient must still have valid KYC; if it has been revoked, the money stays in the contract until KYC is granted again.
- Events: `CouponDeclared`, `CouponClaimed`. Uses custom errors.
- State is updated before money is transferred, to prevent reentrancy.

### `CouponDistributor` V2

Adds `reassignClaim(couponId, lostWallet, newWallet)`. When a wallet is lost, T-REX's `recoveryAddress` moves the bonds to a new wallet, but interest from coupons whose record block has passed still belongs to the old one. V1 cannot handle this, which is the real reason for the upgrade. New variables must be added at the end, without reordering the existing ones.

### Backend

| API | What it does |
|---|---|
| `GET /bond` | Name, total supply, status |
| `POST /investors` | Creates a profile and an ONCHAINID |
| `POST /investors/:wallet/kyc/approve` | Signs the claim, registers the wallet, returns `addClaim` calldata for the investor |
| `POST /investors/:wallet/kyc/revoke` | Revokes the claim and removes the wallet from `IdentityRegistry` |
| `GET /holders` | List of bondholders from the indexer |
| `POST /coupons` | Declares a coupon |
| `GET /coupons/:id` | Claimed and unclaimed |
| `GET /transactions/:hash` | Status and the decoded failure reason |

- **Transactions:** sent one at a time per wallet to avoid nonce clashes, and stored as `PENDING`, `MINED` or `FAILED`. `staticCall` runs first to catch errors before any gas is spent.
- **202 responses:** the transaction was not included in a block within 60 seconds; the body has `hash` and `purpose`. For `POST /coupons`, a `purpose` of `approve-coupon-funding` means the coupon has **not** been declared: wait for that transaction to be included in a block, then call again.
- **API protection:** the `POST` APIs require the `x-api-key` header. The backend binds only to `127.0.0.1`.
- **Input:** amounts are integer strings in the smallest unit (5 mUSD is `"5000000"`); unknown fields are rejected.

### Indexer

- Reads with `getLogs` over block ranges instead of relying only on `contract.on`, because events are lost when the connection drops.
- Stores events and the block cursor in **the same** database transaction.
- The unique key `(tx_hash, log_index)` prevents duplicates when blocks are read again.
- Waits for a number of confirmation blocks and stores `block_hash`; if the hash changes (a reorg), it deletes and re-reads from that block.
- Cross-check: the sum of balances in the database must equal `totalSupply()`.

## 6. Required tests

| ID | Scenario | Expected result |
|---|---|---|
| T1 | Mint to a wallet with KYC | Succeeds |
| T2 | Transfer to a wallet without KYC | Reverts with `Transfer not possible` |
| T3 | Revoke a claim, then transfer to that wallet | `isVerified` is `false`, the transaction reverts |
| T4 | Mint, transfer, burn, then query the balance at an old block | Correct balance at that block |
| T5 | An unknown contract calls the module's write functions | Reverts |
| T6 | Buy without KYC or above the limit | Reverts, mUSD unchanged |
| T7 | A sells after the record block | A still receives interest on the balance at the record block |
| T8 | Claim interest twice | The second claim reverts |
| T9 | Declare with a future block or insufficient funds | Reverts |
| T10 | Upgrade V1 to V2 | Coupons and claimed status are preserved |
| T11 | Someone other than the owner upgrades | Reverts |

## 7. Setup and running

Requires Node 22.13 or later.

```bash
npm install
npm --prefix backend install
```

Library versions are pinned in `package.json`. The two-compiler configuration and `npmFilesToBuild` are in `hardhat.config.js`.

### Checks and demo

```bash
npx hardhat build
npx hardhat test
npm --prefix backend run typecheck
npm --prefix backend test
npm run demo          # the 8 steps in section 9, on a throwaway local chain
npm run debug:case    # recreate the failed transaction and the trace file
```

`npm run demo` starts its own chain and backend, then stops exactly what it created.

GitHub Actions (`.github/workflows/ci.yml`) runs the build, the typecheck and both test suites for every pull request and every change to `main`. CI does not run the demo.

### Running the backend against a local node

```bash
npx hardhat node                                                  # terminal 1
npx hardhat run scripts/deploy-bond.js --network localhost        # terminal 2
npm --prefix backend start                                        # terminal 2
```

The API is at `http://127.0.0.1:3000`, with the default API key `local-dev-key`. When you restart the node, delete `backend/data/`, because the database is tied to the old deployment.

To upgrade `CouponDistributor`: `npx hardhat run scripts/upgrade-coupon.js --network localhost`.

### Backend configuration

| Variable | Local default |
|---|---|
| `RPC_URL` | `http://127.0.0.1:8545` |
| `DEPLOYMENT_FILE` | `../deployments/localhost.json` |
| `ARTIFACTS_DIR` | `../artifacts` |
| `DATABASE_PATH` | `data/bond.sqlite` |
| `PORT` | `3000` |
| `API_KEY` | `local-dev-key` |
| `OWNER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`, `CLAIM_SIGNER_PRIVATE_KEY` | Hardhat test accounts 0, 1 and 2 |
| `INDEXER_CONFIRMATIONS` | `0` (outside local: `5`) |
| `INDEXER_BLOCK_RANGE`, `INDEXER_POLL_MS` | `500`, `500` |

On any chain id other than 31337, `API_KEY` and the three private keys are required.

### Sepolia (not run yet)

The commands below are prepared but **have never been run**. Set the variables from [`.env.example`](.env.example) in your shell (Hardhat does not read `.env` files itself), and use a separate wallet that holds no real money.

```bash
npx hardhat run scripts/deploy-bond.js --network sepolia
npx hardhat run scripts/verify-bond.js --network sepolia
npx hardhat run scripts/upgrade-coupon.js --network sepolia
```

Tenderly has not been tried either: after verifying, open a failed transaction in Tenderly's web interface.

### Directory structure

```text
contracts/      Our own contracts
test/           Hardhat tests
scripts/        Deploy, upgrade, verify, demo, debug; shared functions in scripts/lib/
deployments/    Contract addresses by network (localhost.json is not committed)
backend/src/    http, application, chain, indexer, persistence
backend/test/   Backend tests
docs/           Debugging notes
```

## 8. Verified findings and risks

On 27 December 2026 a trial was run outside the repo, on the local network of Hardhat 3.25.0, with exactly the versions in section 7. The flow of deploying T-REX, KYC, minting, blocking transfers, recording balances, paying interest, the UUPS upgrade and revoking KYC **works**. `BondSale`, `reassignClaim` and the backend were written afterwards and have passed their tests on the local network. Not tried yet: Sepolia and Tenderly.

Lessons learned:

- **Error `HHE1000: Artifact not found`:** Hardhat 3 does not create artifacts for contracts in npm packages that are only `import`ed. They must be listed in `npmFilesToBuild`.
- **Two contracts named `ImplementationAuthority`** can appear; use the fully qualified name `@onchain-id/solidity/contracts/proxy/ImplementationAuthority.sol:ImplementationAuthority`.
- **Error `Missing initializer` when upgrading to V2:** the OpenZeppelin plugin requires V2 to have an initializer. If V2 has nothing to initialize, add the annotation `/// @custom:oz-upgrades-unsafe-allow missing-initializer`.
- **`TREXFactory` is 23,495 bytes**, close to the 24,576 limit. Keep the optimizer on.
- **Gas:** deploying `TREXFactory` takes about 5.2 million, `deployTREXSuite` about 3.8 million. Get enough Sepolia ETH from a faucet.
- **A newly created token is paused.** The agent must call `unpause()` before transfers work.
- **Revoking a claim is not enough to block a wallet.** `ClaimIssuer` blocks by signature bytes and accepts several encodings of the same signature, so the wallet must also be removed from `IdentityRegistry`.
- **KYC is checked only for the recipient.** A wallet whose KYC was revoked can still send; to block sending as well, use `setAddressFrozen`.

Remaining risks:

- **Sepolia may be replaced.** Sources disagree on its end-of-support date. Check the networks page on ethereum.org before Day 5; switching networks is only a configuration change.
- **Tenderly with Hardhat 3:** the plugin has not been checked. The plan is to use Tenderly's web interface with verified contracts, which does not depend on the plugin.
- **License:** T-REX uses GPL-3.0. Contracts that inherit from it should use GPL-3.0; ask the company before putting this into a closed-source product.
- **Legal:** this is a technical exercise, not guidance on issuing real securities.

## 9. Demo scenario

Each bond costs 100 mUSD and pays 5 mUSD of interest per coupon.

1. A has no KYC, so A's purchase is rejected. Approve KYC for A; A buys 100 bonds.
2. A transfers 40 to B, who has no KYC, and is rejected. Open the failed transaction on Tenderly.
3. Approve KYC for B; the repeated transfer succeeds: A has 60, B has 40.
4. Record the balances, then A transfers the remaining 60 to B.
5. Declare 500 mUSD of interest. A still receives 300, B receives 200.
6. Upgrade `CouponDistributor` to V2; the coupon data is preserved.
7. Stop the indexer, make transactions, start it again: the list of bondholders is still correct.
8. Revoke B's KYC; a transfer to B is rejected.

In step 2, `gasLimit` must be set manually to get the failing transaction onto the chain. Otherwise EtherJs reports the error while estimating gas, and Tenderly has nothing to show.

## 10. Completion criteria

- [x] All 11 tests in section 6 pass
- [ ] Contracts are verified on a testnet, with at least one upgrade
- [x] After a restart, the indexer neither loses nor duplicates events
- [x] There are notes analyzing a failed transaction
- [x] The demo script runs all 8 steps
- [x] No private keys or personal data in the repo or on-chain

## 11. References

- [Roadmap Blockchain](https://roadmap.sh/blockchain)
- [ERC-20](https://eips.ethereum.org/EIPS/eip-20) and [ERC-3643](https://eips.ethereum.org/EIPS/eip-3643)
- [Hardhat](https://hardhat.org/docs), [ethers v6](https://docs.ethers.org/v6/), [OpenZeppelin 4.x](https://docs.openzeppelin.com/contracts/4.x/)
- [OpenZeppelin Upgrades](https://docs.openzeppelin.com/upgrades-plugins/)
- [Tenderly](https://docs.tenderly.co/)
