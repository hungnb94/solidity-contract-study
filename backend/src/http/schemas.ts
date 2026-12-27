import { z } from "zod";

export const transactionParamsSchema = z.strictObject({
  hash: z
    .string()
    .regex(/^0x[0-9a-fA-F]{64}$/, "not a transaction hash")
    .transform((value) => value.toLowerCase()),
});
