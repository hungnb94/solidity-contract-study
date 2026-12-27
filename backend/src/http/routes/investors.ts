import express, { type Router } from "express";

import type { InvestorService } from "../../application/investor-service.js";
import { createInvestorSchema, walletParamsSchema } from "../schemas.js";

export function investorRoutes(investors: InvestorService): Router {
  const router = express.Router();
  router.post("/", async (request, response) => {
    const { wallet, country } = createInvestorSchema.parse(request.body);
    const { created, investor } = await investors.create(wallet, country);
    response.status(created ? 201 : 200).json(investor);
  });
  router.post("/:wallet/kyc/approve", async (request, response) => {
    const { wallet } = walletParamsSchema.parse(request.params);
    response.json(await investors.approve(wallet));
  });
  router.post("/:wallet/kyc/revoke", async (request, response) => {
    const { wallet } = walletParamsSchema.parse(request.params);
    response.json(await investors.revoke(wallet));
  });
  return router;
}
