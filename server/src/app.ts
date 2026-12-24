import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, type AuthInfo } from "@modelcontextprotocol/server";
import type { LanguageModel } from "ai";
import express, { type Express } from "express";
import { z } from "zod";
import { rateLimit, type Options as RateLimitOptions } from "express-rate-limit";
import helmet from "helmet";
import { createEvalUser, logIn, loginInput, signUp, signupInput } from "./auth/accounts.js";
import { clearSessionCookie, setSessionCookie } from "./auth/cookie.js";
import { callerOf, requireToken } from "./auth/middleware.js";
import { issueToken, revokeToken, revokeTokensOfKind } from "./auth/tokens.js";
import { getMenu, menuInput, searchInput, searchRestaurants } from "./catalogue/search.js";
import type { Config } from "./config.js";
import { withTransaction, type Db } from "./db/pool.js";
import { AppError, errorHandler, notFound } from "./http/errors.js";
import { genieRoutes } from "./genie/routes.js";
import { transcribe, type Speaker } from "./genie/voice.js";
import { createTwiggyMcpServer } from "./mcp/server.js";
import { addToCart, addToCartInput, clearCart, viewCart } from "./orders/cart.js";
import { placeInput, placeOrder, previewInput, previewOrder } from "./orders/checkout.js";
import { cancelOrder, getOrder, listOrders } from "./orders/orders.js";
import { usualOrder } from "./orders/usual.js";
import { evalProfileInput, profileInput, requireProfile, saveProfile } from "./profile/profile.js";

type AppConfig = Pick<Config, "TRUST_PROXY" | "AUTH_RATE_LIMIT" | "EVAL_RATE_LIMIT" | "CHAT_RATE_LIMIT">;

const WEBSITE = fileURLToPath(new URL("../../web/dist", import.meta.url));
const MCP_CALLS_PER_MINUTE = 300;
const MAX_RECORDING = "1500kb"; // 30 seconds is just under 1 MB.
const speakInput = z.strictObject({ text: z.string().trim().min(1).max(600) });
const TRACKING_POLL_MS = 2000;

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

export function createApp(db: Db, config: AppConfig, model: LanguageModel | null = null, speaker: Speaker | null = null): Express {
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

  // For the host's constant checks. It leaves the database alone, so a free one can go to sleep.
  app.get("/live", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/health", async (_req, res) => {
    await db.query("SELECT 1");
    res.json({ status: "ok" });
  });

  app.post("/api/auth/signup", authLimit, async (req, res) => {
    const created = await signUp(db, signupInput.parse(req.body));
    setSessionCookie(req, res, created.token, created.expiresAt);
    res.status(201).json(created);
  });
  app.post("/api/auth/login", authLimit, async (req, res) => {
    const issued = await logIn(db, loginInput.parse(req.body));
    setSessionCookie(req, res, issued.token, issued.expiresAt);
    res.json(issued);
  });
  app.post("/api/auth/logout", session, async (req, res) => {
    await revokeToken(db, callerOf(req).token);
    clearSessionCookie(res);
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
  app.get("/api/usual", session, async (req, res) => {
    const { userId } = callerOf(req);
    res.json(await usualOrder(db, userId, await requireProfile(db, userId)));
  });
  app.get("/api/orders/:id", session, async (req, res) => {
    res.json(await getOrder(db, callerOf(req).userId, String(req.params.id)));
  });
  app.post("/api/orders/:id/cancel", session, async (req, res) => {
    res.json(await cancelOrder(db, callerOf(req).userId, String(req.params.id)));
  });

  // Live tracking: sends the order each time its status changes, until it is finished.
  app.get("/api/orders/:id/events", session, async (req, res) => {
    const { userId } = callerOf(req);
    const id = String(req.params.id);
    let order = await getOrder(db, userId, id);
    res.writeHead(200, { "Content-Type": "text/event-stream", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    let open = true;
    res.on("close", () => (open = false));
    const send = () => res.write(`data: ${JSON.stringify(order)}\n\n`);
    send();
    try {
      while (open && !["DELIVERED", "CANCELLED"].includes(order.status)) {
        await setTimeout(TRACKING_POLL_MS);
        const next = await getOrder(db, userId, id);
        const changed = next.status !== order.status || next.minutes_left !== order.minutes_left;
        order = next;
        if (open && changed) send();
      }
    } finally {
      res.end(); // The browser reconnects by itself if this was an error.
    }
  });

  const byUser = { keyGenerator: (req: unknown) => callerOf(req as express.Request).userId };
  app.use("/api/chat", genieRoutes(db, model, session, perMinute(config.CHAT_RATE_LIMIT, byUser)));

  // Voice. The website records and plays sound, and the AI provider's key stays here.
  const recording = express.raw({ type: "audio/wav", limit: MAX_RECORDING });
  app.post("/api/listen", session, perMinute(config.CHAT_RATE_LIMIT, byUser), recording, async (req, res) => {
    if (!model) throw new AppError(503, "GENIE_OFFLINE", "Genie has no AI model configured.");
    if (!Buffer.isBuffer(req.body) || req.body.subarray(0, 4).toString("latin1") !== "RIFF") {
      throw new AppError(400, "INVALID_RECORDING", "Send the recording as audio/wav.");
    }
    res.json({ text: await transcribe(model, req.body) });
  });
  app.post("/api/speak", session, perMinute(config.CHAT_RATE_LIMIT, byUser), async (req, res) => {
    const { text } = speakInput.parse(req.body);
    const speech = await speaker?.(text);
    if (!speech) return void res.status(204).end(); // The browser then uses its own voice.
    res.set({ "Content-Type": `audio/L16;rate=${speech.rate}`, "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" });
    // If the user interrupts or Google stops midway, what was sent so far is all there is.
    await pipeline(Readable.from(speech.sound), res).catch(() => {});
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
    perMinute(MCP_CALLS_PER_MINUTE, byUser),
    async (req, res) => {
      const { userId, token } = callerOf(req);
      const auth: AuthInfo = { token, clientId: userId, scopes: [], extra: { userId } };
      await mcp(Object.assign(req, { auth }), res, req.body);
    },
  );

  // The built website, served from the same address as the API.
  app.use(express.static(WEBSITE));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
