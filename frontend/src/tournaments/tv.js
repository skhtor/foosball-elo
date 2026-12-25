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

// More rows than this are split into two columns on wide screens.
export const SPLIT_ABOVE = 12

// Splits rows into two halves, first half rounded up.
export function halves(rows) {
  const half = Math.ceil(rows.length / 2)
  return [rows.slice(0, half), rows.slice(half)]
}
