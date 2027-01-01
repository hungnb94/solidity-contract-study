# Analysis of a failed transaction: transferring bonds to a wallet without KYC

This is a real transaction on the local Hardhat network, not on Sepolia. The Tenderly analysis **has not been run**.

Recreate it with:

```bash
npm run debug:case
```

The command starts a new chain, sends the failing transaction and overwrites [`debug-case-trace.json`](debug-case-trace.json). The hash and addresses may differ between runs; the figures below come from the trace file currently in the repo.

## Transaction

| Field | Value |
|---|---|
| Hash | `0x84d7ac5173f303849d44c4803d0bcc9ab3f048bf1f752f649a4fb096e723a6ed` |
| Block | 32 |
| Status | 0 (failed) |
| Gas limit / gas used | 1000000 / 73930 |
| From (investor A, with KYC) | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` |
| To (the bond Token) | `0xD862E0da5356A6a15e53D2f714128fE8d7eC5bDf` |
| Call | `transfer(0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65, 40)` |
| Revert reason | `Transfer not possible` |

A had just been minted 100 bonds. The recipient, B, has not completed KYC.

The transaction was sent with a manually set `gasLimit`. Without it, EtherJs estimates gas, hits the revert and sends nothing to the chain, so there is no hash to trace.

## Trace

Obtained with `debug_traceTransaction` and `{ "tracer": "callTracer" }`. Shortened call tree (without the `STATICCALL`s that ask for the proxies' implementation addresses):

```text
CALL          Token (proxy).transfer(address,uint256)           revert "Transfer not possible"
└─ DELEGATECALL Token (implementation).transfer                 revert "Transfer not possible"
   └─ STATICCALL IdentityRegistry (proxy).isVerified(B)         returns false
      └─ DELEGATECALL IdentityRegistry (implementation).isVerified
         └─ STATICCALL IdentityRegistryStorage.storedIdentity(B) returns the zero address
```

There is no call to `ModularCompliance`, and no balance changes.

## Cause

`Token.transfer` in T-REX 4.1.6 only transfers when the recipient is verified and compliance allows it:

```solidity
if (_tokenIdentityRegistry.isVerified(_to) && _tokenCompliance.canTransfer(msg.sender, _to, _amount)) {
    ...
}
revert("Transfer not possible");
```

`storedIdentity(B)` returns the zero address: B is not registered in `IdentityRegistry`, so `isVerified(B)` is `false`. The first half of the condition is false, so `canTransfer` is never called.

The same `Transfer not possible` message also appears when compliance refuses. The trace is how to tell them apart: here the failure is in KYC, not in compliance.

## Fix

The contract works correctly; on-chain data is missing. Approve KYC for B, then send again:

1. `POST /investors` with `{ "wallet": "<B>", "country": 704 }`.
2. `POST /investors/<B>/kyc/approve`.
3. B sends the `addClaim` transaction themselves, using the returned `call.to` and `call.data`.
4. Check that `isVerified(B)` is `true`, then A sends the `transfer` again.

Step 3 of `npm run demo` follows exactly this sequence.

To avoid spending gas on a transaction that is certain to fail, the application should call `staticCall` (or let EtherJs estimate gas) before sending.

## Looking at it through the backend

`GET /transactions/<hash>` returns `status: "FAILED"` and `error: "Transfer not possible"`. The receipt contains no revert data, so the backend replays the call at the block just before it and decodes the result.
