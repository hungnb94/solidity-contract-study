import { expect } from "chai";
import { network } from "hardhat";

describe("MockUSD", () => {
  let connection, usd, holder;

  before(async () => {
    connection = await network.create();
    [, holder] = await connection.ethers.getSigners();
  });

  beforeEach(async () => {
    usd = await connection.ethers.deployContract("MockUSD");
  });

  after(() => connection.close());

  it("uses 6 decimals", async () => {
    expect(await usd.decimals()).to.equal(6n);
  });

  it("lets the owner mint", async () => {
    await usd.mint(holder.address, 1_000_000n);

    expect(await usd.balanceOf(holder.address)).to.equal(1_000_000n);
    expect(await usd.totalSupply()).to.equal(1_000_000n);
  });

  it("rejects minting by anyone else", async () => {
    await expect(usd.connect(holder).mint(holder.address, 1n)).to.be.revertedWith(
      "Ownable: caller is not the owner",
    );
  });
});
