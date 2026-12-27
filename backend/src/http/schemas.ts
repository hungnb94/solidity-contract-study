import { getAddress, isAddress, ZeroAddress } from "ethers";
import { z } from "zod";

const walletSchema = z
  .string()
  .refine((value) => isAddress(value), "not a wallet address")
  .transform((value) => getAddress(value))
  .refine((value) => value !== ZeroAddress, "not a wallet address");

export const walletParamsSchema = z.strictObject({ wallet: walletSchema });

export const createInvestorSchema = z.strictObject({
  wallet: walletSchema,
  country: z.number().int().min(1).max(999),
});

export const transactionParamsSchema = z.strictObject({
  hash: z
    .string()
    .regex(/^0x[0-9a-fA-F]{64}$/, "not a transaction hash")
    .transform((value) => value.toLowerCase()),
});

export const declareCouponSchema = z.strictObject({
  recordBlock: z.number().int().nonnegative(),
  amountPerBond: z
    .string()
    .regex(/^[1-9]\d{0,29}$/, "not a positive integer string")
    .transform((value) => BigInt(value)),
});

export const couponParamsSchema = z.strictObject({
  id: z
    .string()
    .regex(/^\d{1,15}$/, "not a coupon id")
    .transform(Number),
});
