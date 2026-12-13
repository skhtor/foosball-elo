# TODOS

Deferred work from the `/plan-eng-review` of the tournaments design (2026-12-13).

## Telegram bot for announcements
- **What:** A bot that posts tournament events to a group chat (next match, final standings). Possibly accept results typed in chat later.
- **Why:** Input happens at the bracket screen; the bot is for announcements and trash talk.
- **Pros:** The API already has the result endpoint and standings. Announce-only is about an hour of work, and Telegram bots are free.
- **Cons:** Adds a deployed secret (bot token), an outbound network dependency and another thing that can fail during an event. Two-way input needs write-token handling (D4) and a way to authorize chat users.
- **Context:** Hook into the transaction path that creates a game and advances the bracket (T11). Send after commit and make failures non-fatal so a bot outage never blocks result entry. Start announce-only, config via env vars.
- **Depends on:** Tournament result entry (T11).


