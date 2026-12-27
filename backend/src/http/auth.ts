import { createHash, timingSafeEqual } from "node:crypto";

import type { RequestHandler } from "express";

import { AppError } from "../application/errors.js";

// Hashing first gives timingSafeEqual two inputs of the same length.
const digest = (value: string) => createHash("sha256").update(value).digest();

export function requireApiKey(apiKey: string): RequestHandler {
  const expected = digest(apiKey);
  return (request, _response, next) => {
    if (request.method !== "POST") return next();
    const provided = request.get("x-api-key");
    if (!provided || !timingSafeEqual(digest(provided), expected)) {
      throw new AppError(401, "UNAUTHORIZED", "A valid x-api-key header is required");
    }
    next();
  };
}
