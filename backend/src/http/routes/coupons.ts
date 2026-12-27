import express, { type Router } from "express";

import type { CouponService } from "../../application/coupon-service.js";
import { couponParamsSchema, declareCouponSchema } from "../schemas.js";

export function couponRoutes(coupons: CouponService): Router {
  const router = express.Router();
  router.post("/", async (request, response) => {
    const { recordBlock, amountPerBond } = declareCouponSchema.parse(request.body);
    response.status(201).json(await coupons.declare(recordBlock, amountPerBond));
  });
  router.get("/:id", (request, response) => {
    const { id } = couponParamsSchema.parse(request.params);
    response.json(coupons.find(id));
  });
  return router;
}
