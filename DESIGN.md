# Design System

Source of truth for UI decisions. Created from `/plan-design-review` (2026-12-13).
App type: APP UI (task-focused workspace). Calm surfaces, strong type, one accent, utility copy.

## Tokens

```css
:root {
  --felt:    #1f6f4a;   /* the single accent: foosball-table green */
  --felt-ink:#ffffff;
  --paper:   #f6f4ef;   /* warm off-white page */
  --ink:     #1c1c1a;   /* body text */
  --muted:   #5f5f58;   /* secondary text */
  --line:    #d9d6cc;   /* borders, dividers */
  --win:     var(--felt);
  --danger:  #b3261e;
  --font-display: 'Barlow Semi Condensed', sans-serif;  /* headings, scores, ranks */
  --font-body:    'Source Sans 3', sans-serif;          /* everything else */
  --step: 4px;        /* spacing scale: 4, 8, 12, 16, 24, 32 */
}
```

Verify contrast when implementing: body text at least 4.5:1, large text and borders at least 3:1.
Two typefaces only. Scores and ranks use tabular numerals. Body text is 16px minimum.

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
Nav tabs, button (primary / secondary / destructive), field with visible label, error banner,
undo toast (8s, `role="status"`), alert dialog (`role="alertdialog"`, focus trap, Esc closes, safe
action is default focus), unlock dialog, checklist row (44px), team chip, "Next up" card,
match box, round pager (phone), bracket tree (tablet and up), standings table row.

## Layouts
- Phone (under 600px): one column, "Next up" card on top, full-width stacked result buttons, sticky setup footer.
- Tablet (600-1000px): two columns, Next up and Table left, Bracket right.
- Desktop / TV (over 1000px): bracket full width, "Next up" strip on top. Public build shows a read-only spectator view with larger type.
