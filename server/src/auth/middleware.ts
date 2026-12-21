import type { Request, RequestHandler } from "express";
import type { Db } from "../db/pool.js";
import { AppError } from "../http/errors.js";
import { readSessionCookie } from "./cookie.js";
import { findTokenOwner, type TokenKind } from "./tokens.js";

export interface Caller {
  userId: string;
  kind: TokenKind;
  token: string;
}

const callers = new WeakMap<Request, Caller>();

/** Accepts only requests with a valid token of an allowed kind, from the header or the website cookie. */
export function requireToken(db: Db, allowed: readonly TokenKind[]): RequestHandler {
  return async (req, res, next) => {
    const { authorization } = req.headers;
    // The cookie counts only for the website's own API. MCP clients must always send a header.
    const cookie = req.originalUrl.startsWith("/api/") ? readSessionCookie(req) : undefined;
    const token = authorization ? /^Bearer (\S+)$/i.exec(authorization)?.[1] : cookie;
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
