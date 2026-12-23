# AI usage log

| Date | Where AI helped | How it was checked | Decisions made by me |
|---|---|---|---|
| 21 Dec 2026 | Claude Code wrote the build plan, server setup, auth, profiles, eval token endpoint and tests | Automated tests, plus a manual run of the built server with a restart | Approved the plan, bonus order and budget rule; only the organisers' data may be used |
| 22 Dec 2026 | Claude Code audited the dataset and wrote the loader, safety rules, search, menus, delivery time and tests | Every menu compared with the raw official files for 20 diet and allergy combinations | |
| 22 Dec 2026 | Claude Code wrote carts, order preview, confirmation ids, placing, tracking and cancelling | Tests for expired, reused, stolen and outdated ids, and for five simultaneous orders | Approved asking again above the budget or ₹2,000, and blocking orders above a stated limit |
| 22 Dec 2026 | Claude Code wrote the MCP server and its tests | Current and older official MCP clients over HTTP, and MCP Inspector | |
| 22 Dec 2026 | Claude Code wrote the Genie agent, ordering gate, chat storage, live tracking and website | A scripted model that tries to order without permission; breaking the gate on purpose made its tests fail; full order in a browser at desktop and phone size, which found and fixed a crash | |
| 22 Dec 2026 | Claude Code wrote the eval script, scoring and report | Planted bad behaviour (wrong quantity, unsafe food, no consent, no question) had to fail; a full offline run with a fake model was stopped and continued | |
| 22 Dec 2026 | Claude Code wrote ARCHITECTURE.md | Each claim compared with the code and tests; diagrams rendered in a browser | |
| 22 Dec 2026 | Claude Code ran the evals on real Gemini and fixed what failed: Genie had offered a dish nobody sells, so search now returns real alternatives and the scorer checks for invented dishes; added backup models and free-tier pacing | Read every conversation, not only the scores; new tests for alternatives, backup models and the invented-dish check | Chose Gemini Flash-Lite after the larger models were overloaded |
| 22 Dec 2026 | Claude Code made code enforce a price limit the user states in chat, after a real eval run ordered a ₹272 dish for "under 150" | Tests with a model that forgets the limit, 20 phrasings in English and Hinglish, and a new run of all 40 sample orders | Approved enforcing the limit in code instead of only in the prompt |
| 23 Dec 2026 | Claude Code compared free hosts and wrote the Render setup, GitHub checks and a script that checks a running site from outside | A clean copy was built with Render's exact command and run with an empty database; the outside check and all tests passed | Approved building the deployment setup |
