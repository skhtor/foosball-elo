// Pure helpers for the TV view.

// The tournament a wall display follows when no id is pinned: the newest one
// that is neither finished nor archived. With none running, the newest
// non-archived one (a finished one is still worth showing). null when empty.
export function pickTournament(list) {
  const open = (list || []).filter((t) => !t.archived_at)
  const newest = (items) =>
    items.reduce((best, t) => {
      if (!best) return t
      const a = Date.parse(t.created_at) || 0
      const b = Date.parse(best.created_at) || 0
      return a > b || (a === b && t.id > best.id) ? t : best
    }, null)
  return newest(open.filter((t) => !t.finished)) || newest(open)
}

// More rows than this are split into two columns on wide screens, so a table
// fits a 1080p screen at a size that can be read from across the room.
export const SPLIT_ABOVE = 8

// Splits rows into two halves, first half rounded up.
export function halves(rows) {
  const half = Math.ceil(rows.length / 2)
  return [rows.slice(0, half), rows.slice(half)]
}

// Lines the tallest column of a leaderboard needs (its rows plus the header and
// the note under it). The stylesheet divides the screen height by this so every
// row fits without scrolling.
export function boardLines(rows) {
  const n = (rows || []).length
  const played = (rows || []).some((r) => r.played > 0)
  const tallest = n > SPLIT_ABOVE && played ? Math.ceil(n / 2) : n
  return tallest + 3
}
