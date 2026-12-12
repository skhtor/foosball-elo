# TODOS

Deferred work from the `/plan-eng-review` of the tournaments design (2026-12-13).

## Rotating-partners (Mexicano) tournament format
- **What:** Add a `rotating_partners` format that draws new 2v2 teams each round and ranks players individually.
- **Why:** Suits odd player counts and nobody is eliminated early. Formats are meant to be configurable.
- **Pros:** Everyone plays the same number of games. Builds on the `format` enum and `internal/tournament`; needs a new generator plus a standings rule.
- **Cons:** Needs a partner-repeat avoidance rule and an individual-points leaderboard, which the fixed-team model lacks.
- **Context:** `tournament_entrants` assumes fixed teams, so this adds a per-round team assignment table. Start with a pure generator and tests in `internal/tournament`.
- **Depends on:** Tournament PR (PR 2) shipped.

## Provisional K-factor for new players
- **What:** Use a higher K (about 48-64) for a player's first ~10 games, then 32.
- **Why:** Play is occasional, so each player has few games and ratings converge slowly with a fixed K of 32.
- **Pros:** Ratings settle sooner and seed brackets more fairly. Small change inside `Replay`, which already knows each player's game count.
- **Cons:** Early results swing ratings more. It changes every historical rating on the first replay, so decide it before the D3 dry run.
- **Context:** `elo.KFactor` is a constant (32) in `backend/internal/elo/elo.go`. Replay would take a per-player K from games played so far in that replay. Decide whether each doubles player uses their own K. Tune using the `cmd/replay --dry-run` diff on real data.
- **Depends on:** `elo.Replay` (T1) and `cmd/replay` (T6).

## Balanced-team suggestions for doubles
- **What:** For 4 chosen players, suggest the 2v2 split with the smallest gap between team average ratings. Use it on the game form and for doubles tournament draws.
- **Why:** Settles "who plays with whom" in one tap and gives a defensible default seeding.
- **Pros:** About 20 lines of pure code (3 possible splits) in `internal/tournament`, easy to unit test.
- **Cons:** Always pairing top with bottom can feel samey. Must be a suggestion, not a rule.
- **Context:** For players A, B, C, D the splits are AB/CD, AC/BD and AD/BC. Pick the one minimizing the absolute difference of team averages, tie-break randomly. Natural home is a "Suggest teams" button on the tournament setup screen.
- **Depends on:** Pure tournament package (T10) and reliable ratings from PR 1.

## Telegram bot for announcements
- **What:** A bot that posts tournament events to a group chat (next match, final standings). Possibly accept results typed in chat later.
- **Why:** Input happens at the bracket screen; the bot is for announcements and trash talk.
- **Pros:** The API already has the result endpoint and standings. Announce-only is about an hour of work, and Telegram bots are free.
- **Cons:** Adds a deployed secret (bot token), an outbound network dependency and another thing that can fail during an event. Two-way input needs write-token handling (D4) and a way to authorize chat users.
- **Context:** Hook into the transaction path that creates a game and advances the bracket (T11). Send after commit and make failures non-fatal so a bot outage never blocks result entry. Start announce-only, config via env vars.
- **Depends on:** Tournament result entry (T11).

## "Same as last time" roster shortcut
- **What:** A button on the tournament player checklist that selects the players from the previous tournament.
- **Why:** The group is mostly the same people each time, so setup becomes "uncheck the 2 who aren't here".
- **Pros:** One query (players in the most recent tournament) and one button on the screen D16 already builds.
- **Cons:** Wrong whenever attendance changes, so it stays a shortcut on top of the checklist, never a replacement.
- **Context:** Add after the checklist in `NewTournament.jsx`. Needs a backend field or endpoint returning the last tournament's entrant IDs.
- **Depends on:** T17 (setup flow) and the tournaments tables.

## Self-host the two fonts
- **What:** Serve Barlow Semi Condensed and Source Sans 3 from the app's static files, not Google Fonts.
- **Why:** Tournaments happen on shared or weak Wi-Fi. A slow or blocked font request shows fallback fonts or invisible text.
- **Pros:** No third-party request, no flash of unstyled text, works offline. The frontend image already bundles static files.
- **Cons:** About 100-200 KB of font files in the repo; subset to Latin and the weights used to keep it small.
- **Context:** `@font-face` rules in `tokens.css` with `font-display: swap`; preload the display font used for scores. Files go in `frontend/public/fonts/`.
- **Depends on:** T14 (restyle and `tokens.css`).
