import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { approveKyc, startApi, type TestApi, waitForHolders } from "./support/api.js";
import { mintBonds, startChain, type TestChain, transferBonds } from "./support/chain.js";

describe("GET /holders", () => {
  let chain: TestChain;
  let api: TestApi | undefined;
  let directory: string;

  before(async () => {
    directory = await mkdtemp(join(tmpdir(), "bond-holders-"));
    chain = await startChain();
  });

  after(async () => {
    await api?.stop();
    await chain?.stop();
    await rm(directory, { recursive: true, force: true });
  });

  const start = () => startApi(chain, { DATABASE_PATH: join(directory, "bond.sqlite") });
  const expected = (alice: string, bob: string) =>
    [
      { wallet: chain.wallet("alice").address, balance: alice },
      { wallet: chain.wallet("bob").address, balance: bob },
    ].sort((a, b) => (a.wallet < b.wallet ? -1 : 1));

  it("catches up after a restart with the same database", async () => {
    api = await start();
    const alice = chain.wallet("alice");
    const bob = chain.wallet("bob");
    await approveKyc(api, alice);
    await approveKyc(api, bob);
    await mintBonds(chain, alice.address, 100n);
    await transferBonds(chain, alice, bob.address, 40n);

    const first = await waitForHolders(api, await chain.provider.getBlockNumber());
    assert.deepEqual(first.holders, expected("60", "40"));
    assert.equal(first.totalSupply, "100");
    assert.equal(first.reconciled, true);

    await api.stop();
    api = undefined;
    await transferBonds(chain, bob, alice.address, 10n);
    api = await start();

    const second = await waitForHolders(api, await chain.provider.getBlockNumber());
    assert.deepEqual(second.holders, expected("70", "30"));
    assert.equal(second.totalSupply, "100");
    assert.equal(second.reconciled, true);
  });
});
