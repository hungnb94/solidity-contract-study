import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";

import { AppError } from "../application/errors.js";
import type { Logger } from "../logger.js";

interface ErrorResponse {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, request, response, next) => {
    if (response.headersSent) return next(error);
    const { status, ...body } = toResponse(error);
    if (status >= 500) {
      logger.error("request_failed", {
        method: request.method,
        path: request.path,
        // The full message of an ethers error can contain the RPC URL and its key.
        error: error?.shortMessage ?? error?.message,
      });
    }
    response.status(status).json({ error: body });
  };
}

function toResponse(error: unknown): ErrorResponse {
  if (error instanceof AppError) {
    const { status, code, message, details } = error;
    return { status, code, message, details };
  }
  if (error instanceof ZodError) {
    const details = error.issues.map(({ path, message }) => ({ path: path.join("."), message }));
    return { status: 400, code: "INVALID_INPUT", message: "The request is invalid", details };
  }
  if (isBodyParserError(error)) {
    return { status: error.status, code: "INVALID_INPUT", message: "The body cannot be read" };
  }
  if (isRpcError(error)) {
    return { status: 502, code: "RPC_ERROR", message: "The RPC node request failed" };
  }
  return { status: 500, code: "INTERNAL_ERROR", message: "Unexpected error" };
}

function isBodyParserError(error: unknown): error is { status: number; type: string } {
  const { status, type } = (error ?? {}) as { status?: unknown; type?: unknown };
  return typeof type === "string" && typeof status === "number" && status < 500;
}

function isRpcError(error: unknown): boolean {
  const { shortMessage, syscall } = (error ?? {}) as { shortMessage?: unknown; syscall?: unknown };
  return typeof shortMessage === "string" || typeof syscall === "string";
}
