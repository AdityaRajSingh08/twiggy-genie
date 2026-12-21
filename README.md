# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open 2026, Round 2 (AI Engineer, Build).

**Work in progress.** Accounts, test tokens, restaurant search and menus work. The cart, orders, MCP server and Genie chat are not built yet.

## Run it locally

You need Node 22 or newer. Docker is not needed: a real Postgres 17 is installed with the packages.

```
cd server
npm ci
cp .env.example .env
npm run db     # terminal 1: local database, keep it running
npm run dev    # terminal 2: API on http://localhost:4000
npm test       # starts its own temporary database
```

If npm reports "Cannot find native binding" after adding a package, delete `node_modules` and run `npm ci`. This is a [known npm bug](https://github.com/npm/cli/issues/4828).

## Get a test token

```
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

Returns `{"token":"..."}`. Each call creates a fresh user. The token lasts 24 hours and will be the bearer token for `/mcp`.

## API so far

| Endpoint | Needs | Purpose |
|---|---|---|
| `POST /api/auth/signup` | | Create an account and profile |
| `POST /api/auth/login` | | Get a 7-day session token |
| `POST /api/auth/logout` | session | Cancel this session |
| `GET`, `PUT /api/profile` | session | Read or replace your profile |
| `GET /api/restaurants` | session | Search your city: `cuisine`, `dish`, `restaurant`, `veg_only`, `exclude_allergens`, `max_price`, `min_rating`, `min_spice`, `max_spice`, `max_eta_minutes`, `include_closed`, `limit` |
| `GET /api/restaurants/:id/menu` | session | Safe dishes at one restaurant |
| `POST /api/mcp-token` | session | Create your 30-day MCP token; replaces the old one |
| `POST /api/eval/token` | | Test user and token for automated tests |
| `GET /health` | | Server and database check |

## Rules and assumptions

- **Data:** only the official dataset, in `server/data`. It is checked and loaded on every start.
- **Delivery time:** `prep_minutes` + straight-line distance at 25 km/h, rounded up. The brief gives no speed. If you share no exact location, the city centre is used.
- **Open or closed:** decided by `is_open` only. `open_hours` is shown but does not block orders.
- **Allergens:** everyday words are mapped to dataset labels, and "nuts" means both peanuts and tree nuts. The dataset has no fish label, so fish is found by dish name. For an allergy the data does not cover, such as sesame, every dish is blocked.
- **Injected text:** restaurant descriptions are stored but never sent to any client.

## Feature status

| Item | Status |
|---|---|
| M1 Auth and profile | Built and tested; carts and orders still to come |
| M2 Commerce API | Search, menus and delivery time built and tested; carts and orders still to come |
| M5 Guardrails | Allergen, diet and injected-text rules built; budget and ₹2,000 rules still to come |
| M3, M4, M6, G1 to G3, bonus | Not started |

AI help is recorded in [AI_USAGE.md](AI_USAGE.md).
