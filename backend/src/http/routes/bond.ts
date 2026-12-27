import express, { type Router } from "express";

import type { BondService } from "../../application/bond-service.js";

export function bondRoutes(bond: BondService): Router {
  const router = express.Router();
  router.get("/", async (_request, response) => {
    response.json(await bond.getBond());
  });
  return router;
}
