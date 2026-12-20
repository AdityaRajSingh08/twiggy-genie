# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open 2026, Round 2 (AI Engineer, Build).

**Work in progress.** Accounts, profiles and test tokens work. The catalogue, cart, orders, MCP server and Genie chat are not built yet.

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
| `POST /api/mcp-token` | session | Create your 30-day MCP token; replaces the old one |
| `POST /api/eval/token` | | Test user and token for automated tests |
| `GET /health` | | Server and database check |

## Feature status

| Item | Status |
|---|---|
| M1 Auth and profile | Built and tested; carts and orders still to come |
| M2 to M6, G1 to G3, bonus | Not started |

AI help is recorded in [AI_USAGE.md](AI_USAGE.md).
