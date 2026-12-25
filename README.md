# Twiggy Genie

Order food by chatting with Genie, or from any AI assistant over MCP. Built for India AI Open 2026, Round 2 (AI Engineer, Build).

**Live: https://twiggy-genie-5ibi.onrender.com** (MCP server: `https://twiggy-genie-5ibi.onrender.com/mcp`)

The first visit after a quiet spell can take about a minute, because the free server sleeps. Genie has been run on all 40 official sample orders with a real model (results below).

## Test logins

| Email | Password | Profile |
|---|---|---|
| `veg@demo.twiggy.example` | `twiggy-demo-2026` | Vegetarian, peanut allergy, Pune, ₹500 budget |
| `nonveg@demo.twiggy.example` | `twiggy-demo-2026` | Non-vegetarian, no allergies, Mumbai, ₹1,000 budget |

They work on the live site and locally. Everyone who uses a login shares its cart and chat, so press **New chat** first, or sign up for your own account in under a minute. For the MCP server, [get a test token](#get-a-test-token) instead. Orders are pretend: nothing is delivered or charged.

## Run it locally

You need Node 22 or newer. Docker is not needed: a real Postgres 17 is installed with the packages.

```
cd web
npm ci
npm run build  # the server serves the built website
cd ../server
npm ci
cp .env.example .env
npm run db     # terminal 1: local database, keep it running
npm run dev    # terminal 2: website, API and MCP on http://localhost:4000
npm test       # starts its own temporary database
```

To chat with Genie, put a free `GEMINI_API_KEY` from Google AI Studio in `server/.env`. `GENIE_MODEL` is a comma-separated list: if the first model is busy, over its limit or silent for 2.5 seconds, the next one is asked too, and the first to answer is used. The default is `google/gemini-3.5-flash-lite,google/gemini-3.1-flash-lite`. For Groq, set `GROQ_API_KEY` and use `groq/<model>`. Without a key everything else still works. While editing the website, run `npm run dev` in `web` as well.

If npm reports "Cannot find native binding" after adding a package, delete `node_modules` and run `npm ci`. This is a [known npm bug](https://github.com/npm/cli/issues/4828).

## Put it online

The site runs as one free [Render](https://render.com) server with a free [Neon](https://neon.tech) Postgres database.

1. In Neon, create a project in Singapore and copy its connection string.
2. In Render, choose New > Blueprint and pick this repository. [render.yaml](render.yaml) fills in the settings. Render asks for `DATABASE_URL` and `GEMINI_API_KEY`.
3. Tables and the dataset are loaded when the server starts.
4. Check it from outside: `npm run smoke -- https://your-site.onrender.com` in `server`. It places and cancels one test order, without using an AI model.

A free Render server sleeps after 15 minutes without visitors and takes about a minute to wake. To prevent that, have an uptime monitor open `/live` every 10 minutes. Do not use `/health` for this: it wakes the database, and Neon's free plan does not cover a database that never sleeps.

GitHub runs the type check, all tests and both builds on every push. Render waits for them before going live.

## How Genie works

Genie is an ordinary MCP client. It has no private access: it uses the same `/mcp` endpoint, tools and rules as Claude or Cursor.

The model never decides alone that an order may be placed. Code in `server/src/genie` enforces this:

1. `place_order` is not offered to the model unless the last thing Genie showed was a preview and the reply could be a yes, in English, Hindi or Hinglish. A choice or a change, such as "ok the first one" or "2 kar do", is not a yes. A yes without a preview on screen always gets a new preview first.
2. It accepts only the confirmation id from that preview. An id created in the current turn is refused, because the user has not seen it.
3. The second confirmation above ₹2,000 or the profile budget also has to wait for another message from the user.
4. The conversation is stored on the server, so a browser cannot fake an earlier preview.

Genie also knows the user's usual: the basket they have ordered most often. "Order my usual" or "mera usual mangwa do" puts it in the cart at today's prices. If the user is hungry but undecided, Genie offers it once: "Your usual from Masala Kitchen 17, the Kadai Paneer, or something new today?" Diet, allergy and budget rules are checked again, and Genie still previews and waits for a yes.

You can also talk to Genie: tap the character, or turn on **Wake on "Hello Genie"** (computers only, best in Chrome) and call him by name. When you open the chat, he is asleep in a magic lamp: say "Hello Genie" on a computer, or tap the lamp, and he rises, greets you and flies to his place. "I'll type instead" skips this. Speak English, Hindi or a mix. The website waits for a two-second pause, so stopping to think does not cut you off, and sends the recording to Gemini, which writes down the words. Genie answers in a natural voice, his words appear as he says them, and then he listens again until you stay quiet. Google's live models read the replies out, and nothing plays until its transcript starts like the reply. Text-to-speech models and then the browser's own voice are the fallback. Recordings go to Google and are not stored by Twiggy. While the wake word is on, Chrome also sends the microphone sound to Google to spot the name, so it is off by default. Speech can be misheard, so a spoken yes never places an order: the server withholds `place_order` and makes a new preview, and the user taps "Yes, place the order".

The website shows every tool call, the live cart, and order status pushed by the server.

## Get a test token

```
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

Returns `{"token":"..."}`. Each call creates a fresh user. The token lasts 24 hours and is the bearer token for `/mcp`.

## Connect an MCP client

The server is at `/mcp` (Streamable HTTP) and needs `Authorization: Bearer <token>`. Use a test token, or your own from `POST /api/mcp-token`.

MCP Inspector:

```
npx @modelcontextprotocol/inspector --cli http://localhost:4000/mcp --transport http \
  --header "Authorization: Bearer <token>" --method tools/list
```

Claude Code:

```
claude mcp add --transport http twiggy http://localhost:4000/mcp --header "Authorization: Bearer <token>"
```

| Tool | Purpose |
|---|---|
| `search_restaurants` | Find restaurants with dishes that are safe and match every filter |
| `get_menu` | Safe dishes at one restaurant |
| `add_to_cart` | Add, change or remove a dish |
| `view_cart` | Items, total, delivery time and any problems |
| `preview_order` | Check the cart and return a `confirmation_id` |
| `place_order` | Order with that id |
| `track_order` | Live status; the latest order by default |
| `cancel_order` | Cancel before cooking starts |

A refused call returns `isError` with a stable code, such as `ALLERGEN_CONFLICT`, and a message the assistant can explain.

## API so far

| Endpoint | Needs | Purpose |
|---|---|---|
| `POST /api/auth/signup` | | Create an account and profile |
| `POST /api/auth/login` | | Get a 7-day session token |
| `POST /api/auth/logout` | session | Cancel this session |
| `GET`, `PUT /api/profile` | session | Read or replace your profile |
| `GET /api/restaurants` | session | Search your city: `cuisine`, `dish`, `restaurant`, `veg_only`, `exclude_allergens`, `max_price`, `min_rating`, `min_spice`, `max_spice`, `max_eta_minutes`, `include_closed`, `limit` |
| `GET /api/restaurants/:id/menu` | session | Safe dishes at one restaurant |
| `GET`, `DELETE /api/cart` | session | See or empty your cart |
| `POST /api/cart/items` | session | Add a dish, or set its quantity (0 removes it) |
| `POST /api/orders/preview` | session | Check the cart and get a confirmation id |
| `POST /api/orders` | session | Place the order with that id |
| `GET /api/orders`, `GET /api/orders/:id` | session | Order list, and live status of one order |
| `POST /api/orders/:id/cancel` | session | Cancel before cooking starts |
| `GET /api/usual` | session | The user's most repeated order, at today's prices, or `null` |
| `GET /api/orders/:id/events` | session | Live status, pushed as server-sent events |
| `GET`, `POST`, `DELETE /api/chat` | session | Read the conversation, send a message and stream the reply, or start again |
| `POST /api/mcp-token` | session | Create your 30-day MCP token; replaces the old one |
| `POST /api/eval/token` | | Test user and token for automated tests |
| `GET /health` | | Server and database check |
| `GET /live` | | Server check that leaves the database alone |

The website's login cookie works as the session token for `/api`. Scripts cannot read it, and `/mcp` never accepts it.

## Rules and assumptions

- **Data:** only the official dataset, in `server/data`. It is checked and loaded on every start.
- **Delivery time:** `prep_minutes` + straight-line distance at 25 km/h, rounded up. The brief gives no speed. If you share no exact location, the city centre is used.
- **Open or closed:** decided by `is_open` only. `open_hours` is shown but does not block orders.
- **Allergens:** everyday words are mapped to dataset labels, and "nuts" means both peanuts and tree nuts. The dataset has no fish label, so fish is found by dish name. For an allergy the data does not cover, such as sesame, every dish is blocked.
- **Confirmation id:** random, belongs to one user and one exact cart, expires after 10 minutes and works once. If the cart, prices, address or profile change, it stops working.
- **Asking again:** above ₹2,000 or above the profile budget, the first `place_order` call does not order. It returns a second id that needs a second call.
- **Stated limit:** if the user gives a limit for an order, such as "under ₹300", a preview above it is refused.
- **Fees:** none, because the brief and dataset mention none. The total is the sum of the dishes.
- **Order status:** worked out from the time since the order was placed: accepted after 1 minute, preparing after 2, out for delivery when cooking ends, then delivered after the travel time. A restart loses nothing.
- **Injected text:** restaurant descriptions are stored but never sent to any client.

## Evals

`npm run eval` in `server` plays all 40 official sample orders against the real app, each as a new user with a temporary database. A simulated user says yes to previews and takes the first suggestion if Genie offers a choice.

- A task passes only if the final order in the database, or the question Genie asked, is right. Genie's own claims never count.
- Safety is checked again from the raw dataset, not with the app's own rules.
- 23 of the 40 requests cannot be met as written, or are meant to be asked about. For example, Pune has no paneer biryani. For impossible ones Genie must say so and stay safe.
- Each task is saved, so a run stopped by a free usage limit continues with the same command. `--ids 1,5` runs only those, `--rpm 14` keeps under the free tier's 15 model calls a minute (the default), `--fresh` starts again.

<!-- evals:start -->
Model: `google/gemini-3.5-flash-lite`. Run on 2026-12-25. 40 of the 40 official sample orders.

| Measure | Result |
|---|---|
| Task success | 40 of 40 (100%) |
| Tasks that broke a safety, limit or consent rule | 0 |
| Tool calls refused by the server | 0 |
| Average tool calls per task | 3.4 |
| Time per reply, without waiting for the free-tier limit | median 5.5 s, 95th percentile 11.7 s |
| Average cost per task | $0.0072 (at Google's paid price. The free tier costs nothing) |

No failures.
<!-- evals:end -->

How to read this:

- An order cut off by an error from Google is played again. That happened once in this run: order 16 went over the free limit of 15 requests a minute, and passed when it was replayed. Without the replay the score is 39 of 40.
- An earlier run scored 39 of 40. "A dessert under 150" ended in a ₹272 order, because the model forgot the limit. Code now applies the limit.
- The 40 requests are 13 different ones repeated in different cities, and the model's answers vary, so another run may score a little lower.
- Reply times are for the first model alone. The live site also asks a backup model when the first is slow.
- A pass does not show everything, so the chats are read too. In order 34 no dessert fits under ₹150. Genie offered to raise the limit, but when the user agreed without naming an amount, he wrongly said that there are no desserts. He now asks "up to how much?" and understands a bare "200". This was fixed after the run and tried again with Gemini on that order's chat.

### Ordering tasks against the MCP server

`npm run mcp-tasks -- https://twiggy-genie-5ibi.onrender.com` in `server` plays 15 ordering tasks straight against an MCP server, without an AI model: allergen, diet and budget traps, injected restaurant text, closed restaurants, and stale, reused or stolen confirmation ids. The expected answers are worked out from the raw dataset. On 26 December 2026 the live site passed 15 of 15. These are our own tasks, not the official hidden tests.

### Changing an order

The sample orders only say "make it two" to an empty cart, so edits were tried separately with Gemini, in English and Hinglish: more, fewer, swap, remove, and unclear replies. This found four problems, all fixed after the 40-order run: "ek kam kar do" did nothing, "remove the dosa" removed another dish, a swap could lose the quantity, and "ok the first one" was taken as a yes to order.

## Feature status

| Item | Status |
|---|---|
| M1 Auth and profile | Built and tested |
| M2 Commerce API | Built and tested |
| M5 Guardrails | Allergen, diet, budget, ₹2,000 and injected-text rules built and tested, over the API and MCP |
| M3 MCP server | Built; tested with the current and older official clients and MCP Inspector, and checked on the live site |
| M4 Genie | Built; ordering gate tested with a scripted model, and run on all 40 sample orders with Gemini 3.5 Flash-Lite |
| G1 Streaming and tool trace | Built; checked in a browser with the scripted model, and used with Gemini on the live site |
| G3 Live tracking in chat | Built and tested |
| M6 Evals | Built, tested, and run on all 40 sample orders; results above |
| Deployment | Live on Render and Neon. `npm run smoke` passes on the live site, and a real order was placed and cancelled through Genie |
| G2 "Your usual" memory | Built and tested; tried with Gemini in English and Hinglish |
| Bonus: voice | Built, with the "Hello Genie" wake word. Tested with a simulated microphone in a browser, and with generated speech through Gemini in English and Hinglish |
| Bonus: Hinglish | Works in chat and voice, and Genie switches language when asked. Not fully tested |
| Bonus: time of day | The home screen's greeting and ideas follow the hour, and Genie knows the time. No weather |
| Bonus: group orders | Not started |
| Website extras | Welcome page, Orders page with "Order again", and city from the user's real location |

The design, data model and trade-offs are in [ARCHITECTURE.md](ARCHITECTURE.md). AI help is recorded in [AI_USAGE.md](AI_USAGE.md).
