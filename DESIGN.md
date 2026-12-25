# Design System

Source of truth for UI decisions. Created from `/plan-design-review` (2026-12-13).
App type: APP UI (task-focused workspace). Calm surfaces, strong type, one accent, utility copy.

## Tokens

Defined in `frontend/src/tokens.css`. Keep that file and this table in step.

| Token | Value | Use |
|---|---|---|
| `--felt` | `#1f6f4a` | The one accent: primary buttons, active tab, wins, focus rings |
| `--felt-dark` | `#17573a` | Primary hover |
| `--felt-tint` | `#e7f1ec` | Picker highlight, tags |
| `--paper` | `#f6f4ef` | Page background |
| `--surface` | `#ffffff` | Cards, tables, dialogs |
| `--ink` | `#1c1c1a` | Body text |
| `--muted` | `#5f5f58` | Secondary text |
| `--line` | `#d9d6cc` | Borders and dividers |
| `--loss` | `#9a2b22` | Losses, negative rating changes |
| `--danger` | `#b3261e` | Destructive actions |
| `--link` / `--link-visited` | `#17573a` / `#5b3f7a` | Links keep a visited colour |
| `--font-display` | Barlow Semi Condensed 600/700 | Headings, scores, ranks, ratings |
| `--font-body` | Source Sans 3 400/600/700 | Everything else |
| `--step` | `4px` | Spacing scale: 4, 8, 12, 16, 24, 32 |
| `--target` | `44px` | Minimum touch target |

Measured contrast (WCAG AA needs 4.5:1 for text): ink on paper 15.5, muted on paper 5.9,
white on felt 6.1, felt on white 6.1, loss on white 7.7, link on white 8.5, danger on white 6.5.

Fonts are self-hosted from `frontend/public/fonts/` (Latin subset, WOFF2, `font-display: swap`) and
declared in `src/fonts.css`. Source Sans 3 is one variable font file covering weights 400-700. Both
families are under the SIL OFL 1.1; the licence texts sit next to the fonts.
Scores and ranks use tabular numerals. Body text is 16px; inputs are 16px so phones don't zoom.

## Rules
- Every field has a visible `<label>`. Placeholders are hints only.
- Touch targets at least 44px, 8px apart. Primary result buttons on phones are 56px tall.
- No emoji in headings. Each page has one `h1`, and the section heading never repeats it.
- Navigation uses real links styled as tabs with `aria-current="page"`. No buttons inside links.
- Copy is utility language (status, action, orientation). No mood copy.
- Result and status never rely on color alone: a win shows a check mark and the word "won".
- Cards only when the card is the interaction (the "Next up" card, match boxes). No decorative card grids, shadows or gradients.
- Respect `prefers-reduced-motion`.

## Components

Shared styles are in `frontend/src/App.css`; tournament-only styles in `tournaments.css`.

- **Site header**: app name, then nav links styled as tabs (`NavLink`, `aria-current="page"`).
- **Buttons**: `.btn` plus `.btn-primary`, `.btn-secondary`, `.btn-danger`, `.btn-danger-quiet`; `.btn-small` for table rows.
- **Fields**: `.field` with a visible `<label>`; `fieldset` + `legend` for radio groups (`.choice`).
- **PlayerPicker**: search-as-you-type ARIA combobox (arrow keys, Enter, Escape) with a visible label.
- **Banner** (`ErrorBanner`), **Modal** (focus trap, Escape, focus return), **ConfirmDialog**
  (alertdialog, safe action focused), **Toast** (8s, pauses on hover/focus), **UnlockDialog**.
- **Disclosure**: `components/Disclosure.jsx`. A full-width button row (44px, `aria-expanded`, `aria-controls`) with a CSS chevron that shows or hides a panel. Controlled with `open`/`onToggle` or uncontrolled with `defaultOpen`. Use it for secondary content: extra matches, the Manage card, saved rotating tables.
- **Live status**: a dot and "Live" (or muted "Reconnecting...") beside the stage line on unfinished tournament pages (`aria-live`); the
  page keeps its content while reconnecting. A finished tournament shows neither.
- **Stats**: `.stat-grid` of `dt`/`dd` cards; recent form as W/L badges with text for screen readers.
- **Game history row**: meta line, then both teams with rating changes and the score between them (games saved before scores were required show no score); winners bold and marked "✓ Won".
- **Games page score fields**: each team block holds its own score field ("Ann + Ben score") under the player pickers; there is no winner choice. Record game stays enabled, and a problem shows under the fields with focus moved to the first thing to fix. A saved game shows a toast with Undo; correcting a game uses `ResultDialog`.
- **Tournament result entry**: the "Next up" card holds the score form (two labelled score fields, a "<winner> win 10–7" preview, one "Save result"); the higher score wins, and every game type works the same way. Keyed by match, so typed scores reset with a note if the match changes. After a save a toast reads "Ann beat Ben, 10–7." with Undo. Past results open the shared result dialog (prefilled, with Undo). Rotating tables use the same form with "Save table N"; saved tables collapse to one line with "✓ Saved" and Edit. "Also this round" lists two matches, the rest sit under "Show N more".
- **Tournament header**: title, then a left-aligned stage line (`stageLine` in `tournaments/format.js`: "Round robin · 3 of 12 matches played", "Knockout · Semifinals", "Round 3 of 15", "Finished"), then one muted line for game type and format ("Doubles, round robin then knockout"). No champion in the header.
- **Result podium**: replaces the Champion card when finished. Felt top border, Barlow display type, 1st large, 2nd, and 3rd only when a match for 3rd place was played (or from the top 3 of a round robin or rotating table). A recorded final score shows as "10–7", winner first. Empty places are never drawn.
- **Manage tournament**: a `Disclosure` holding rounds, Archive and Delete. Closed while live, open once finished or archived.
- **Standings empty state**: until someone has played, a plain list of teams or players with one muted line ("Rankings start after the first match."), no ranks and no cut line. The `#` header and rank cells share the left-aligned `.rank` column.
- **Seeding list** (rotating partners setup, 4+ players): an ordered list of seed number, name, muted rating and "Move up" / "Move down" buttons (44px, `aria-label` "Move Ann up"; no drag-only controls). A text tag ("moved up 3") marks players away from their rating rank, an `aria-live` line says "Ann is now seed 3", and "Reset to rating order" is enabled only when the order differs. One muted line explains round 1 pairings and who sits out. The tournament header adds "· Seeded manually" to the format line.
- **TV view**: `/tv` (follows the newest running tournament) and `/tv/<id>` (pinned), public build only, in `tournaments/TvView.jsx` and `tv.css`. A read-only wall display with no navigation, links or buttons: top strip (title, stage line, Live or "Reconnecting"), "Up next" on the left (next match very large plus a "Then:" list, or the rotating tables with "6–4 Played" and who sits out), "Leaderboard" or "Bracket" on the right, and the podium full width once finished. Long tables split into two columns. It refreshes itself (events, a 30 second poll, on tab focus) and keeps stale data on screen when offline.
- **Tournament**: "Next up" card, match box, round pager (phone), bracket tree (tablet and up),
  standings table with a cut line, checklist row, team chip, and a muted "avg N" rating on each
  doubles team during setup.

## Layouts
- Tournament page, every width: header, result podium (when finished), Next up, tabs, then the Manage disclosure last.
- Phone (under 600px): one column, "Next up" card on top, full-width stacked score fields, sticky setup footer.
- Tablet (600-1000px): two columns, Next up and Table left, Bracket right.
- Desktop / TV (over 1000px): bracket full width, "Next up" strip on top. Public build shows a read-only spectator view with larger type.
- TV view (`/tv`, public build, any width): top strip, then "Up next" (45%) and "Leaderboard" or "Bracket" (55%) side by side over 1000px, one scrolling column below. Type scales with the viewport (24px body at 1920 wide).
