import { isError, type Provider, type TransactionResponse } from "ethers";

import type { RevertDecoder } from "./revert-decoder.js";

// A receipt carries no revert data, so the call is run again on the state before its block.
// It can succeed if the failure depended on an earlier transaction of the same block.
export async function replayRevert(
  provider: Provider,
  decoder: RevertDecoder,
  transaction: TransactionResponse,
  blockNumber: number,
): Promise<string> {
  const { from, to, data, value, gasLimit } = transaction;
  try {
    await provider.call({ from, to, data, value, gasLimit, blockTag: blockNumber - 1 });
  } catch (error) {
    if (isError(error, "CALL_EXCEPTION")) return decoder.decode(error.data).message;
    throw error;
  }
  return "UNKNOWN: replaying the call at the previous block did not revert";
}
