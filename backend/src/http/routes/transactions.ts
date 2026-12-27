import express, { type Router } from "express";

import type { TransactionService } from "../../application/transaction-service.js";
import { transactionParamsSchema } from "../schemas.js";

export function transactionRoutes(transactions: TransactionService): Router {
  const router = express.Router();
  router.get("/:hash", async (request, response) => {
    const { hash } = transactionParamsSchema.parse(request.params);
    response.json(await transactions.find(hash));
  });
  return router;
}
