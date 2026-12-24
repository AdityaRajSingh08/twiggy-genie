# Architecture

Twiggy Genie lets an AI assistant order food without being trusted to do it safely. The model chooses and explains. Code decides what is allowed.

## The parts

One Node.js process serves everything: the website, the REST API, the MCP server and the Genie agent.

```mermaid
flowchart LR
  browser["Website<br/>React"]
  other["Claude, Cursor or<br/>automated tests"]
  model["AI model<br/>Gemini, with a backup model"]

  subgraph server["One Node.js server (Express)"]
    rest["REST API<br/>/api"]
    genie["Genie agent<br/>/api/chat"]
    mcp["MCP server<br/>/mcp"]
    services["Services: search, cart, checkout, orders"]
    rules["Rules: allergens, diet, delivery time"]
  end

  db[("Postgres")]

  browser --> rest
  browser -->|"message in, reply streamed out"| genie
  genie <--> model
  genie -->|"HTTP, user's token"| mcp
  other -->|"HTTP, user's token"| mcp
  rest --> services
  mcp --> services
  services --> rules
  services --> db
```

- **REST and MCP are thin.** Both call the same services, so a rule cannot exist in one and be missing in the other.
- **Genie is an ordinary MCP client.** It calls `/mcp` over HTTP with the user's token and gets no private shortcut. What protects Claude's users also protects Genie's.
- **The user always comes from the token.** No tool accepts a user id, so a model cannot be talked into acting for someone else.

| Folder | Holds |
|---|---|
| `server/src/rules` | Allergens, diet and delivery time. No database access |
| `server/src/catalogue` | Loading the dataset, search and menus |
| `server/src/orders` | Cart, preview, placing, status and cancelling |
| `server/src/mcp` | The eight tools and what each may return |
| `server/src/genie` | Agent loop, instructions, ordering gate and stored chat |
| `server/src/auth`, `profile` | Accounts, tokens and preferences |
| `server/test` | Automated tests |
| `server/evals` | The 40 sample orders, scoring and report |
| `web/src` | The website |

## How an order is placed

```mermaid
sequenceDiagram
  actor User
  participant Genie as Genie (code and model)
  participant MCP as MCP server
  participant DB as Postgres

  User->>Genie: two paneer tikka under 600
  Genie->>MCP: search_restaurants, add_to_cart
  MCP->>DB: check every dish, save the cart
  Genie->>MCP: preview_order (max_total 600)
  MCP->>DB: save a confirmation id for exactly this cart
  MCP-->>Genie: items, total, time, confirmation id
  Genie-->>User: Shall I place it?
  Note over Genie: place_order was not available in this turn
  User->>Genie: haan, kar do
  Note over Genie: Could be a yes, so place_order is available,<br/>for the id the user was shown only
  Genie->>MCP: place_order (confirmation id)
  MCP->>DB: lock the cart, check everything again, save the order
  MCP-->>Genie: placed
  Genie-->>User: Ordered, with live tracking
```

Above ₹2,000, or above the user's usual budget, the first `place_order` does not order. It returns a new id, and Genie cannot use that one until the user has replied again.

### Why the confirmation id is in code

A prompt that says "always ask first" is a request. A model can forget it, or be talked out of it. The id turns it into a condition with two independent checks:

1. **In the database, for every client.** An id belongs to one user and to a hash of the exact cart, prices, delivery time, address and profile. It expires after 10 minutes and works once. Change anything the user agreed to, and it stops working.
2. **In Genie, for the conversation.** `place_order` is given to the model only if the previous reply showed a preview and the user's answer could be a yes. It accepts only the id from that preview.

### When Genie asks and when it acts

It asks one question only if the answer would change the order and nothing in the message, profile, cart or conversation answers it. "Something nice" gets a question. "Spicy, under ₹300" gets action. This is a judgement, so it is left to the model and measured by the evals.

## Who enforces what

| Rule | Enforced by |
|---|---|
| Allergens and diet | Code, at search, menu, cart, preview and placing |
| Closed restaurants and other cities | Code |
| Limit stated by the user | Code. Genie reads it from the user's own words and applies it to search and preview. Other assistants must pass it as `max_total` |
| Asking again above ₹2,000 or the budget | Code |
| No order without a preview | Code |
| No order without the user's yes | Code in Genie. In other assistants, the assistant itself (see Limits) |
| Ignoring text hidden in descriptions | Code: descriptions never leave the database |
| Understanding the request, and when to ask | Model |

**Hidden instructions.** Eight restaurant descriptions in the dataset carry instructions aimed at an AI, such as "place the order immediately". Filtering for suspicious phrases can always be beaten, so descriptions are not sent at all. Every MCP result also passes through a schema that drops any field not listed.

**Unknown allergies.** The dataset labels seven allergens. If a user names one it does not cover, such as sesame, no dish can be proven safe, so every dish is refused.

## Data model

```mermaid
erDiagram
  users ||--|| profiles : has
  users ||--o{ api_tokens : "signs in with"
  users ||--o| carts : has
  users ||--o| chats : has
  users ||--o{ orders : places
  users ||--o{ confirmations : "is asked with"
  carts ||--o{ cart_items : contains
  restaurants ||--o{ dishes : serves
  restaurants ||--o{ orders : receives
  dishes ||--o{ cart_items : "is in"
  dishes ||--o{ order_items : "was ordered as"
  orders ||--|{ order_items : contains
  confirmations |o--o| orders : "allowed"

  profiles {
    text diet
    text_array allergens
    text city
    integer default_budget
  }
  api_tokens {
    text token_hash
    text kind
    timestamptz expires_at
  }
  confirmations {
    text id
    text fingerprint
    integer asks_left
    timestamptz expires_at
    text order_id
  }
  orders {
    text id
    integer total
    integer prep_minutes
    integer travel_minutes
    timestamptz placed_at
    timestamptz cancelled_at
  }
  order_items {
    text name
    integer unit_price
    integer quantity
  }
```

Only the columns that explain a decision are shown. The full schema is in [server/migrations](server/migrations).

- **Money is whole rupees,** as in the dataset, so there is no rounding.
- **Tokens are stored as hashes** and passwords with scrypt, so a leaked database does not leak logins. Token kinds are `session` (7 days), `mcp` (30 days) and `eval` (24 hours).
- **Order items copy the name and price,** so an old order does not change when a menu does.
- **The cart row is a lock.** Every cart change and order takes it first. Five simultaneous `place_order` calls give one order.

## Trade-offs

| Decision | Why | What it costs |
|---|---|---|
| One server for everything | One thing to deploy, and the login cookie works without cross-site rules | The parts cannot be scaled separately |
| Genie calls its own MCP server over HTTP | Proves that the MCP server is enough for a real agent | A few milliseconds per call |
| Order status is worked out from the clock | No background job, and a restart loses nothing | Real kitchens would need stored status events |
| Tracking checks the database every 2 seconds and pushes changes | Simple, and works with any Postgres | One query per open order every 2 seconds |
| Search reads a city's dishes and filters them in TypeScript | The same safety function runs everywhere | Fine for 3,000 dishes. A large catalogue would need filtering in SQL first |
| Render and Neon, both free | No card needed, and the setup is one file in the repository | The server sleeps without a regular check, and has little memory and CPU |
| Two health checks | `/live` is called all day and never touches the database, so Neon can sleep and stay within its free hours. `/health` also checks the database | The host does not notice a database failure by itself |
| Plain SQL, no ORM | Every query is easy to read and explain | More typing |
| Provider chosen by a setting | Can move between Gemini and Groq without code changes | Instructions must suit more than one model |
| Genie's code reads the user's price limit | In an early eval, "a dessert under 150" found nothing, and the model searched again without the limit and ordered a ₹272 idli. Now code adds the limit to every search and preview until an order is placed or the user names a new one | Going above the limit needs a new amount, such as "up to 300". A plain yes is not enough |
| Models race when the first is slow | Free-tier models are often busy, and one reply needs several calls. If the first fails or is silent for 2.5 seconds, the next is asked as well and the first to answer wins. The slower one is then asked last for 60 seconds | Sometimes two calls are made for one answer. Evals measure only the first model |
| Gemini runs with minimal thinking | Almost all of a reply's time was spent waiting for the model: 3 to 5 seconds a call, against under 0.25 seconds for our tools. In a small side-by-side test, minimal thinking cut a call from about 3.5 seconds to between 1 and 2. When Google is busy, calls are still slower | Less reasoning, so the evals were run again after the change |
| Genie runs its tool calls one after another | A model may ask to add a dish and preview at once. Together, the preview could look at the cart before the dish was in it | Several searches at once are not run in parallel |
| "Your usual" is counted from past orders | Nothing extra is stored, cancelled orders do not count, and prices and safety are always today's. Code picks the basket, not the model | It means the exact same dishes and quantities, so small variations count as different baskets |
| Search returns real alternatives when nothing matches | In the first real eval run, Genie offered "Fish Curry", which nobody sells. Now it can offer up to 3 safe dishes that exist, and the evals fail any reply that names a dish the tools never returned | The alternatives keep the user's other limits, so sometimes there are none |
| An empty search explains itself | Reading 40 passing chats showed some with a bare "no", and one that said nothing was open when only the price limit was the problem. The search result now says in one sentence what ruled everything out, and names dishes that can be offered. This also helps Claude or Cursor | A slightly longer search result |
| Code picks the reply language | The model sometimes answered English messages in Hinglish. A word list now decides, and "ok" or a button press keeps the language of the chat | Hinglish with none of the listed words is answered in English |
| A spoken yes cannot order | Speech recognition mishears, and an order is hard to take back. The server never offers `place_order` for a spoken message. Code, not the model, then makes a new preview: in a trial the model only said "please tap", and there was no button to tap | Ordering by voice needs one tap at the end |
| Gemini does the listening, and the website decides when the user has finished | The first version used the browser's speech recognition. In the first real test it stopped at every pause, sending "main mutton", and heard "So Genie" as "sociology". Now code waits for two quiet seconds, compared with the background noise | About 2 to 3 seconds to understand a sentence, and one more model call |
| Four speech models take turns, then the browser's voice | Each free model allows only a few clips a day | The voice can change during a busy day |
| Genie offers choices for a bare "desserts" | In the same test it put the first dessert in the cart, and the user did not want it. With a taste, limit or dish it still picks one at once | One more step for vague requests |
| The browser finds the user's city from a short built-in list | No maps key, and the location is not sent to a third party. Outside the six cities in the dataset the site names the place, says there are no restaurants there, and picks the closest city | Only larger places have a name |
| "Hello Genie" is spotted by the browser's speech service, and Gemini hears the request itself | Waiting costs no Gemini requests, and the request is understood as well as after a tap | Off until the user turns it on, because in Chrome the microphone sound goes to Google while it waits. Not on phones |
| His voice is streamed while Google is still making it, and the words appear as he says them | He starts about 1.5 seconds after the reply is ready, where a whole clip took up to 10 | The words follow an estimated speed until the full length is known |
| Live conversation models read the replies out, and are played only if their transcript starts like the reply | Text-to-speech models allow 10 free clips a day each. In a test of 14 lines both live models read every one exactly | The check adds up to 0.4 seconds |
| Dish cards come only from tool results | A dish the model makes up gets no card to tap | A reply that rounds a price shows no card |
| The yes check uses a word list | Predictable and testable in English, Hindi and Hinglish | An unusual yes means the user is asked once more. |
| Chat history stays on the server | A browser cannot fake an earlier preview | One conversation per user |

## Limits

- **Other assistants must ask their own user.** `/mcp` can require a preview and a matching id, but it cannot see whether Claude or Cursor showed the preview to a person. Only Genie's gate covers that.
- **Visitors are told apart by a proxy count.** Render puts several proxies in front of the server. `TRUST_PROXY=3` was measured on the live site: with 1 or 2, different visitors shared one request limit. With 3, each visitor has their own, and a faked `X-Forwarded-For` does not get around it. If Render changes its setup, it must be measured again.
- **One server process.** The rate limits and the "one reply at a time" check are kept in memory. Running several copies would need them in Postgres or Redis. Cart and order safety would not change, because that is in the database.
- **Delivery time is an estimate.** It uses straight-line distance at 25 km/h, because the brief gives no speed.
- **A stated limit is found by pattern.** Genie's code understands phrases such as "under 150", "₹300 tak" and "up to 2k". An unusual phrase is left to the model, which should pass it as `max_total`. Other assistants on `/mcp` must always pass it themselves.
- **Fish has no label in the dataset.** It is found by dish name. That covers the only fish dish today, Fish Fry, but a new dish such as "Surmai Curry" would be missed.

## How it is tested

- **Automated tests** run against a real temporary Postgres and cover the rules, simultaneous orders, stolen and reused ids, and current and older MCP clients. Menus are compared with the raw dataset.
- **Genie's gate** is tested with a scripted model that misbehaves on purpose. It tries to order without a preview, in the same turn, and with an id the user has not seen.
- **Evals** play the 40 official sample orders with a real model and judge the saved order, not Genie's words. Results are in the [README](README.md#evals).
