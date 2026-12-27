import express, { type Router } from "express";

import type { HolderService } from "../../application/holder-service.js";

export function holderRoutes(holders: HolderService): Router {
  const router = express.Router();
  router.get("/", async (_request, response) => {
    response.json(await holders.getHolders());
  });
  return router;
}
