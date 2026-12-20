import type { ErrorRequestHandler, RequestHandler } from "express";
import { z } from "zod";

/** An error that is safe to show to the caller, with a stable code. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = () => {
  throw new AppError(404, "NOT_FOUND", "No such endpoint.");
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof AppError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: { code: "INVALID_INPUT", message: z.prettifyError(error) } });
    return;
  }
  // Express's JSON parser marks malformed or oversized bodies with a 4xx status.
  if (typeof error?.status === "number" && error.status >= 400 && error.status < 500) {
    res.status(error.status).json({ error: { code: "BAD_REQUEST", message: "The request body could not be read." } });
    return;
  }
  console.error(error);
  res.status(500).json({ error: { code: "INTERNAL", message: "Something went wrong." } });
};
