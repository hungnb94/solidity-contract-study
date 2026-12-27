import { Interface, type InterfaceAbi } from "ethers";

export interface DecodedRevert {
  name: string;
  args: unknown[];
  message: string;
}

export class RevertDecoder {
  readonly #interfaces: Interface[];

  constructor(abis: InterfaceAbi[]) {
    // The empty interface still decodes the built-in Error(string) and Panic(uint256).
    this.#interfaces = [[], ...abis].map((abi) => new Interface(abi));
  }

  decode(data: string | null | undefined): DecodedRevert {
    for (const candidate of this.#interfaces) {
      const decoded = tryDecode(candidate, data);
      if (decoded) return decoded;
    }
    const hex = data || "0x";
    return { name: "UNKNOWN", args: [hex], message: `Unknown revert data: ${hex}` };
  }
}

function tryDecode(candidate: Interface, data: string | null | undefined): DecodedRevert | null {
  if (!data) return null;
  try {
    const error = candidate.parseError(data);
    if (!error) return null;
    const args = error.args.toArray(true).map(toJsonValue);
    return { name: error.name, args, message: describe(error.name, args) };
  } catch {
    return null;
  }
}

function describe(name: string, args: unknown[]): string {
  if (name === "Error") return String(args[0]);
  if (name === "Panic") return `Panic(0x${BigInt(String(args[0])).toString(16)})`;
  return `${name}(${args.join(", ")})`;
}

function toJsonValue(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  return Array.isArray(value) ? value.map(toJsonValue) : value;
}
