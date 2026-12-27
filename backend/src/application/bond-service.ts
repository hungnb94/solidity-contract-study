import type { Contracts } from "../chain/contracts.js";

export class BondService {
  readonly #contracts: Contracts;
  readonly #chainId: number;

  constructor(contracts: Contracts, chainId: number) {
    this.#contracts = contracts;
    this.#chainId = chainId;
  }

  async getBond() {
    const { token, bondSale } = this.#contracts;
    const [address, name, symbol, decimals, totalSupply, paused, price, maxSupply] =
      await Promise.all([
        token.getAddress(),
        token.name(),
        token.symbol(),
        token.decimals(),
        token.totalSupply(),
        token.paused(),
        bondSale.price(),
        bondSale.maxSupply(),
      ]);
    return {
      address,
      name: String(name),
      symbol: String(symbol),
      decimals: Number(decimals),
      totalSupply: String(totalSupply),
      paused: Boolean(paused),
      price: String(price),
      maxSupply: String(maxSupply),
      chainId: this.#chainId,
    };
  }
}
