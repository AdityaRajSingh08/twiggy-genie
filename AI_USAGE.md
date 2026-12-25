# AI usage log

Claude Code and I built this project together. I led the ideas, the decisions and the testing by real use. Claude Code wrote most of the code, tests and documents.

## My part

**Ideas**
- The magic lamp, Genie's line "Bolo mere aaka!", and the opening where the user wakes him and he flies into the chat
- Calling him with "Hello Genie" instead of a tap
- A Genie who sounds like a familiar friend, not a robot
- His words appearing on screen as he says them
- Finding the user's real location, also from Punjab

**Decisions**
- Only the organisers' data, with nothing added or changed
- Which bonus features to build, and in what order: voice, "your usual" and faster replies
- Approved the main safety rules: a second yes above the budget or ₹2,000, and price limits enforced in code
- When to go live, and when to make the code public

**Problems I found by using it**
- He cut sentences off and chose dishes too early
- He did not answer to his name, and said that he only speaks English
- His voice came long after the text
- He heard an order for biryani that nobody had given
- The first design looked poor, and the profile page was disorganised
- The link opened the chat with no introduction, which led to the welcome page

## Log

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
| 23 Dec 2026 | Claude Code created the Neon database, followed the Render deployment, and fixed two problems found on the live site: visitors shared one request limit, and Genie waited too long before using its backup model | The outside check, a real order through Genie, and request counters measured with real and faked addresses | Chose to go live; entered the secrets myself |
| 24 Dec 2026 | Claude Code measured where Genie's reply time went, made the models race, fixed a failure its own shorter waiting time had caused the night before, and built the "your usual" memory | Timings of each step on the live site, new tests including one shown to fail without its fix, a trial with real Gemini, and a new run of all 40 sample orders | Chose to build speed and memory next |
| 24 Dec 2026 | Claude Code fixed weak spots that the passing evals did not show: refusals without a suggestion, replies in the wrong language, and "nothing open" said when only the price limit was the problem. It also taught the scorer that "nothing" means no, after a good reply was marked wrong | Read the replayed chats, added tests for each fix, and ran all 40 sample orders again | Chose to commit real improvements only |
| 24 Dec 2026 | Claude Code built voice: a microphone button, spoken replies, and a server rule that a spoken yes cannot place an order. It also stopped one wrong model step from breaking the rest of a reply | Tests with a model that tries to order anyway, a browser check with simulated speech, and trials with real Gemini in English and Hindi, which showed that code had to make the new preview | Chose to build voice, with a tap for every order |
| 25 Dec 2026 | Claude Code rebuilt voice on Gemini, gave Genie a friendlier personality, and redesigned the website | Replayed the chat from the first real voice test, ran all tests, and checked the site in a browser at desktop and phone sizes | Tested voice with a real microphone, and found that it cut sentences off, chose dishes too early, sounded robotic and looked poor |
| 25 Dec 2026 | Claude Code organised the profile into sections with a live summary, drew food artwork, and added an Orders page and a two-step sign-up | Checked every page in a browser at desktop and phone sizes, and ran all tests | Reviewed the pages and asked for a clearer, richer design |
| 25 Dec 2026 | Claude Code made the site detect the user's real location and city | Unit tests, and a browser check with simulated positions in Punjab and Gurugram and with location blocked | Asked for real location, and for it to work from Punjab |
| 25 Dec 2026 | Claude Code built a welcome page for new visitors | Checked it in a browser at desktop and phone sizes, with every button, and compared its numbers with the dataset | Asked why the link opened the chat, and approved a welcome page |
| 25 Dec 2026 | Claude Code made Genie wake up on "Hello Genie" | Unit tests for the phrases, and a browser run with a simulated microphone and simulated speech events | Asked to start talking without a tap |
| 25 Dec 2026 | Claude Code made Genie answer to his name, switch language when asked, and stop reading voice instructions aloud | All tests, transcripts of the generated voice, and a browser run with a simulated microphone. That run caught that "Try again" dropped the spoken mark, which was fixed | Found that he did not answer to his name and said he only speaks English |
| 25 Dec 2026 | Claude Code streamed the voice and made the words appear as they are said | Timed each voice model, then the whole turn in a browser; tests for streaming and for the word timing | Noticed that the voice came long after the text, and asked for both together |
| 25 Dec 2026 | Claude Code fixed the listener, which wrote an invented order when it heard only noise, and moved the voice to models that do not run out after 10 clips | Reproduced the invented order with recorded noise, transcribed the new voice and compared it with the text, all tests | Found the wrong order and the changed voice in the chat |
| 25 Dec 2026 | Claude Code ran all 40 sample orders again, and fixed the weak reply it found when a user agrees to raise a price limit | Tests for the amounts, and the same chat replayed with Gemini in English and Hinglish | Asked for the run and for the fix |
| 26 Dec 2026 | Claude Code wrote 15 ordering tasks for the MCP server, tried order edits with Gemini, and fixed what they found: unclear replies no longer order, and fewer, swap and remove work | 15 of 15 tasks on the live site, tests for unclear replies, and the edit chats replayed with Gemini | Asked for the tests |
| 26 Dec 2026 | Claude Code added two demo accounts for people trying the site | Tests that both can log in, and that their profiles are put back on every start | Asked for the test logins |
| 26 Dec 2026 | Claude Code made Genie offer the usual order to a user who is hungry but undecided, and named the restaurant on the home button | Tests, chats with Gemini in English, Hindi and Hinglish, and the home screen on desktop and phone sizes | Asked how this matched the brief, then for both changes |
| 26 Dec 2026 | Claude Code found that Genie's voice sometimes dropped the last words of a reply, and fixed it. After a spoken preview Genie now asks for a tap | The sound of each line was turned back into text and compared, in English, Hindi and Hinglish | Asked for a voice test |
| 26 Dec 2026 | Claude Code made the website fit phones: a shorter sign-up page, a tidier home screen, bigger touch targets, and room for the on-screen keyboard | Every page at phone sizes from 320 to 430 pixels wide, on its side, and on desktop | Asked for the link to work well on phones |
| 26 Dec 2026 | Claude Code found that a reply could be empty when the model stopped early or hit a rate limit. Code now says where the order stands | Tests with a silent and a failing model, and a spoken chat replayed with Gemini | Asked for the fix |
| 26 Dec 2026 | Claude Code drew a magic lamp that Genie rises from on "Hello Genie", and recorded his "Bolo mere aaka!" with Gemini's voice | The recording turned back into text, and the scene played with a simulated call on desktop and phone sizes | My idea: the lamp and the line |
| 26 Dec 2026 | Claude Code made the lamp play on phones too, on the first tap of each visit | First tap, second tap and skipping, at phone size with a simulated microphone | Asked for it |
| 26 Dec 2026 | Claude Code made the first tap play the lamp on computers as well | First and second tap at desktop size with a simulated microphone | Noticed that the lamp did not appear |
| 26 Dec 2026 | Claude Code made Genie sleep in his lamp until the user wakes him, then fly to his place in the chat | Calling, tapping, typing and a blocked microphone, with simulated calls on desktop and phone sizes | My idea: the whole path, from the wake-up message to Genie's place in the chat |
| 26 Dec 2026 | Claude Code made the lamp play only the first time Genie is woken. Later calls are answered from his place in the chat | Two simulated calls in a row in a browser | Found that every "Hello Genie" went back to the lamp |
