import express, { type Express } from "express";

import type { BondService } from "../application/bond-service.js";
import type { CouponService } from "../application/coupon-service.js";
import { AppError } from "../application/errors.js";
import type { HolderService } from "../application/holder-service.js";
import type { InvestorService } from "../application/investor-service.js";
import type { TransactionService } from "../application/transaction-service.js";
import type { Logger } from "../logger.js";
import { requireApiKey } from "./auth.js";
import { errorHandler } from "./error-handler.js";
import { bondRoutes } from "./routes/bond.js";
import { couponRoutes } from "./routes/coupons.js";
import { holderRoutes } from "./routes/holders.js";
import { investorRoutes } from "./routes/investors.js";
import { transactionRoutes } from "./routes/transactions.js";

export interface Services {
  bond: BondService;
  coupons: CouponService;
  holders: HolderService;
  investors: InvestorService;
  transactions: TransactionService;
}

export interface AppOptions {
  apiKey: string;
  logger: Logger;
  services: Services;
}

export function createApp({ apiKey, logger, services }: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requireApiKey(apiKey));
  app.use(express.json({ limit: "16kb" }));
  app.use("/bond", bondRoutes(services.bond));
  app.use("/coupons", couponRoutes(services.coupons));
  app.use("/holders", holderRoutes(services.holders));
  app.use("/investors", investorRoutes(services.investors));
  app.use("/transactions", transactionRoutes(services.transactions));
  app.use((request) => {
    throw new AppError(404, "NOT_FOUND", `No route for ${request.method} ${request.path}`);
  });
  app.use(errorHandler(logger));
  return app;
}
