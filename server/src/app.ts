import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, type AuthInfo } from "@modelcontextprotocol/server";
import express, { type Express } from "express";
import { rateLimit, type Options as RateLimitOptions } from "express-rate-limit";
import helmet from "helmet";
import { createEvalUser, logIn, loginInput, signUp, signupInput } from "./auth/accounts.js";
import { callerOf, requireToken } from "./auth/middleware.js";
import { issueToken, revokeToken, revokeTokensOfKind } from "./auth/tokens.js";
import { getMenu, menuInput, searchInput, searchRestaurants } from "./catalogue/search.js";
import type { Config } from "./config.js";
import { withTransaction, type Db } from "./db/pool.js";
import { AppError, errorHandler, notFound } from "./http/errors.js";
import { createTwiggyMcpServer } from "./mcp/server.js";
import { addToCart, addToCartInput, clearCart, viewCart } from "./orders/cart.js";
import { placeInput, placeOrder, previewInput, previewOrder } from "./orders/checkout.js";
import { cancelOrder, getOrder, listOrders } from "./orders/orders.js";
import { evalProfileInput, profileInput, requireProfile, saveProfile } from "./profile/profile.js";

type AppConfig = Pick<Config, "TRUST_PROXY" | "AUTH_RATE_LIMIT" | "EVAL_RATE_LIMIT">;

const MCP_CALLS_PER_MINUTE = 300;

const perMinute = (limit: number, options: Partial<RateLimitOptions> = {}) =>
  rateLimit({
    ...options,
    windowMs: 60_000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: () => {
      throw new AppError(429, "RATE_LIMITED", "Too many requests. Try again in a minute.");
    },
  });

export function createApp(db: Db, config: AppConfig): Express {
  const app = express();
  app.set("trust proxy", config.TRUST_PROXY);
  app.use(helmet());
  app.use(express.json({ limit: "50kb" }));
  // Responses here hold tokens or personal data, so nothing may cache them.
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  const authLimit = perMinute(config.AUTH_RATE_LIMIT);
  const session = requireToken(db, ["session"]);

  app.get("/health", async (_req, res) => {
    await db.query("SELECT 1");
    res.json({ status: "ok" });
  });

  app.post("/api/auth/signup", authLimit, async (req, res) => {
    res.status(201).json(await signUp(db, signupInput.parse(req.body)));
  });
  app.post("/api/auth/login", authLimit, async (req, res) => {
    res.json(await logIn(db, loginInput.parse(req.body)));
  });
  app.post("/api/auth/logout", session, async (req, res) => {
    await revokeToken(db, callerOf(req).token);
    res.status(204).end();
  });

  app.get("/api/profile", session, async (req, res) => {
    res.json(await requireProfile(db, callerOf(req).userId));
  });
  app.put("/api/profile", session, async (req, res) => {
    res.json(await saveProfile(db, callerOf(req).userId, profileInput.parse(req.body)));
  });

  app.get("/api/restaurants", session, async (req, res) => {
    const profile = await requireProfile(db, callerOf(req).userId);
    res.json(await searchRestaurants(db, profile, searchInput.parse(req.query)));
  });
  app.get("/api/restaurants/:id/menu", session, async (req, res) => {
    const profile = await requireProfile(db, callerOf(req).userId);
    res.json(await getMenu(db, profile, String(req.params.id), menuInput.parse(req.query)));
  });

  app.get("/api/cart", session, async (req, res) => {
    const { userId } = callerOf(req);
    res.json(await viewCart(db, userId, await requireProfile(db, userId)));
  });
  app.post("/api/cart/items", session, async (req, res) => {
    res.json(await addToCart(db, callerOf(req).userId, addToCartInput.parse(req.body)));
  });
  app.delete("/api/cart", session, async (req, res) => {
    await clearCart(db, callerOf(req).userId);
    res.status(204).end();
  });

  app.post("/api/orders/preview", session, async (req, res) => {
    res.json(await previewOrder(db, callerOf(req).userId, previewInput.parse(req.body ?? {})));
  });
  app.post("/api/orders", session, async (req, res) => {
    const result = await placeOrder(db, callerOf(req).userId, placeInput.parse(req.body));
    res.status(result.status === "placed" ? 201 : 202).json(result);
  });
  app.get("/api/orders", session, async (req, res) => {
    res.json(await listOrders(db, callerOf(req).userId));
  });
  app.get("/api/orders/:id", session, async (req, res) => {
    res.json(await getOrder(db, callerOf(req).userId, String(req.params.id)));
  });
  app.post("/api/orders/:id/cancel", session, async (req, res) => {
    res.json(await cancelOrder(db, callerOf(req).userId, String(req.params.id)));
  });

  // One MCP token per user: creating a new one cancels the old one.
  app.post("/api/mcp-token", session, async (req, res) => {
    const { userId } = callerOf(req);
    const issued = await withTransaction(db, async (tx) => {
      await tx.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);
      await revokeTokensOfKind(tx, userId, "mcp");
      return issueToken(tx, userId, "mcp");
    });
    res.status(201).json(issued);
  });

  // Public by design: the contest's automated tests call it without logging in.
  app.post("/api/eval/token", perMinute(config.EVAL_RATE_LIMIT), async (req, res) => {
    const { token } = await createEvalUser(db, evalProfileInput.parse(req.body));
    res.json({ token });
  });

  // The MCP server. Each request gets its own server object, bound to the owner of the token.
  const mcp = toNodeHandler(
    createMcpHandler(({ authInfo }) => {
      const userId = authInfo?.extra?.userId;
      if (typeof userId !== "string") throw new Error("MCP request reached the server without a user");
      return createTwiggyMcpServer(db, userId);
    }),
  );
  app.all(
    "/mcp",
    requireToken(db, ["mcp", "eval", "session"]),
    perMinute(MCP_CALLS_PER_MINUTE, { keyGenerator: (req) => callerOf(req as express.Request).userId }),
    async (req, res) => {
      const { userId, token } = callerOf(req);
      const auth: AuthInfo = { token, clientId: userId, scopes: [], extra: { userId } };
      await mcp(Object.assign(req, { auth }), res, req.body);
    },
  );

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
