import { createHash, randomBytes } from "node:crypto";
import type { Queryable } from "../db/pool.js";

export type TokenKind = "session" | "mcp" | "eval";

const LIFETIME_HOURS: Record<TokenKind, number> = {
  session: 24 * 7,
  mcp: 24 * 30,
  eval: 24,
};

// Tokens are 256 random bits, so a fast hash is enough. Passwords need a slow one.
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Creates a token. The plain value is returned once and never stored. */
export async function issueToken(db: Queryable, userId: string, kind: TokenKind) {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  const { rows } = await db.query<{ expires_at: Date }>(
    `INSERT INTO api_tokens (user_id, token_hash, kind, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4))
     RETURNING expires_at`,
    [userId, hashToken(token), kind, LIFETIME_HOURS[kind]],
  );
  return { token, expiresAt: rows[0]!.expires_at };
}

/** Finds who a token belongs to, or null if it is unknown or expired. */
export async function findTokenOwner(db: Queryable, token: string) {
  const { rows } = await db.query<{ user_id: string; kind: TokenKind }>(
    "SELECT user_id, kind FROM api_tokens WHERE token_hash = $1 AND expires_at > now()",
    [hashToken(token)],
  );
  return rows[0] ? { userId: rows[0].user_id, kind: rows[0].kind } : null;
}

export async function revokeToken(db: Queryable, token: string): Promise<void> {
  await db.query("DELETE FROM api_tokens WHERE token_hash = $1", [hashToken(token)]);
}

export async function revokeTokensOfKind(db: Queryable, userId: string, kind: TokenKind): Promise<void> {
  await db.query("DELETE FROM api_tokens WHERE user_id = $1 AND kind = $2", [userId, kind]);
}
