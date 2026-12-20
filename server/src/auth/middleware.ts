import type { Request, RequestHandler } from "express";
import type { Db } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { findTokenOwner, type TokenKind } from "./tokens.js";

export interface Caller {
  userId: string;
  kind: TokenKind;
  token: string;
}

const callers = new WeakMap<Request, Caller>();

/** Accepts only requests with a valid bearer token of an allowed kind. */
export function requireToken(db: Db, allowed: readonly TokenKind[]): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const owner = token ? await findTokenOwner(db, token) : null;
    if (!token || !owner) {
      res.setHeader("WWW-Authenticate", "Bearer");
      throw new AppError(401, "UNAUTHENTICATED", "Send a valid, unexpired bearer token.");
    }
    if (!allowed.includes(owner.kind)) {
      throw new AppError(403, "WRONG_TOKEN_KIND", "This token cannot be used here.");
    }
    callers.set(req, { ...owner, token });
    next();
  };
}

/** The signed-in user. This is the only source of user ids: none is read from request input. */
export function callerOf(req: Request): Caller {
  const caller = callers.get(req);
  if (!caller) throw new Error("callerOf was used on a route without requireToken");
  return caller;
}
