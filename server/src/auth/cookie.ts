import type { Request, Response } from "express";

const NAME = "twiggy_session";

/**
 * The website's login cookie. Page scripts cannot read it (httpOnly), other sites cannot use it
 * (sameSite strict), and it is sent only to /api, never to /mcp.
 */
export function setSessionCookie(req: Request, res: Response, token: string, expires: Date): void {
  res.cookie(NAME, token, { httpOnly: true, sameSite: "strict", secure: req.secure, path: "/api", expires });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(NAME, { path: "/api" });
}

export function readSessionCookie(req: Request): string | undefined {
  const pair = req.headers.cookie?.split("; ").find((c) => c.startsWith(`${NAME}=`));
  return pair?.slice(NAME.length + 1);
}
