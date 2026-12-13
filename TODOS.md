# TODOS

Deferred work from the `/plan-eng-review` of the tournaments design (2026-12-13).

## Rotating-partners (Mexicano) tournament format
- **What:** Add a `rotating_partners` format that draws new 2v2 teams each round and ranks players individually.
- **Why:** Suits odd player counts and nobody is eliminated early. Formats are meant to be configurable.
- **Pros:** Everyone plays the same number of games. Builds on the `format` enum and `internal/tournament`; needs a new generator plus a standings rule.
- **Cons:** Needs a partner-repeat avoidance rule and an individual-points leaderboard, which the fixed-team model lacks.
- **Context:** `tournament_entrants` assumes fixed teams, so this adds a per-round team assignment table. Start with a pure generator and tests in `internal/tournament`.
- **Depends on:** Tournament PR (PR 2) shipped.



## Telegram bot for announcements
- **What:** A bot that posts tournament events to a group chat (next match, final standings). Possibly accept results typed in chat later.
- **Why:** Input happens at the bracket screen; the bot is for announcements and trash talk.
- **Pros:** The API already has the result endpoint and standings. Announce-only is about an hour of work, and Telegram bots are free.
- **Cons:** Adds a deployed secret (bot token), an outbound network dependency and another thing that can fail during an event. Two-way input needs write-token handling (D4) and a way to authorize chat users.
- **Context:** Hook into the transaction path that creates a game and advances the bracket (T11). Send after commit and make failures non-fatal so a bot outage never blocks result entry. Start announce-only, config via env vars.
- **Depends on:** Tournament result entry (T11).


