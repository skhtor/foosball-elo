# TODOS

Deferred work from the `/plan-eng-review` of the tournaments design (2026-12-13).

## Telegram bot for announcements
- **What:** A bot that posts tournament events to a group chat (next match, final standings). Possibly accept results typed in chat later.
- **Why:** Input happens at the bracket screen; the bot is for announcements and trash talk.
- **Pros:** The API already has the result endpoint and standings. Announce-only is about an hour of work, and Telegram bots are free.
- **Cons:** Adds a deployed secret (bot token), an outbound network dependency and another thing that can fail during an event. Two-way input needs write-token handling (D4) and a way to authorize chat users.
- **Context:** Hook into the transaction path that creates a game and advances the bracket (T11). Send after commit and make failures non-fatal so a bot outage never blocks result entry. Start announce-only, config via env vars.
- **Depends on:** Tournament result entry (T11).



## Design debt from the live-event design review (/plan-design-review)

### Leaderboard shows unplayed players as ranked
- **What:** Separate players with 0 games from the ranked list ("Unranked"); tighten desktop column spacing.
- **Why:** 18 players at 1500 with 0–0 are shown as ranks 3 to 18.
- **Pros:** Ranks mean something. **Cons:** Needs a grouping rule.
- **Context:** Leaderboard only; public build shares it.
- **Depends on:** Nothing.

### Player stats page on phones
- **What:** Fix head-to-head table clipping at the LAST column, add a back link, review the `.stat` tiles against "cards only when interactive".
- **Why:** Part of the table is hidden at 390px with no scroll hint.
- **Pros:** Spectators see the whole table. **Cons:** Removing tiles changes the look.
- **Depends on:** Nothing.

### Navigation labels
- **What:** Rename "Players" (goes to /add-player); review "Games" (record a game).
- **Why:** Labels do not say what the page does (trunk test).
- **Pros:** Clearer wayfinding. **Cons:** Route and test changes; tabs are tight at 390px.
- **Depends on:** Nothing.

### Small buttons below the 44px target
- **What:** `.btn-small` is 36px; raise it or document the exception in DESIGN.md.
- **Why:** Used in AddPlayer, Game and ErrorBanner on phones.
- **Pros:** Rule and code agree. **Cons:** Taller rows.
- **Depends on:** Nothing.

### Visual QA of unreviewed screens
- **What:** Run /design-review after the live-event changes land: tablet layout (600-1000px), setup step 2, knockout bracket with live data, dialogs.
- **Why:** Not covered by this review (no designer binary; screenshots and code only).
- **Cons:** Needs seeded mid-knockout data.
- **Depends on:** The D1–D10 changes.

## Drop tournament_matches.score_recorded (from /plan-eng-review)
- **What:** After the games.score_recorded migration (007) has been in production for a while, remove the match-level flag and read games.score_recorded through the join.
- **Why:** Two columns hold one fact. New results cannot make them differ (server now requires scores), but backfilled legacy rows could.
- **Pros:** One source of truth; simpler tournament engine. **Cons:** Destructive migration; touches standings.go, knockout.go and the load/diff/persist code in tournaments.go (lines ~367, 816-823).
- **Depends on:** Score foundation PR shipped.
