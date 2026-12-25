// Seeding for rotating partners setup. The seed order decides round 1 (blocks
// of four: 1+4 v 2+3, 5+8 v 6+7, ...) and who sits it out when the player
// count is not a multiple of 4. Later rounds follow the standings.

// Highest rating first. Ties keep the order the players were selected, the
// same as the backend's rating seeding.
export function defaultOrder(ids, ratingOf) {
  const rating = (id) => ratingOf[id] ?? 0
  return ids
    .map((id, i) => ({ id, i }))
    .sort((a, b) => rating(b.id) - rating(a.id) || a.i - b.i)
    .map((x) => x.id)
}

// The order to show after the selection changed. Players who were already
// ordered keep their relative order (a manual order is never discarded).
// Players added since are placed after them, in rating order (a batch added
// together, such as Select all, is sorted by rating; one picked at a time
// lands at the end). They are not slotted in by rating rank: appending is
// predictable and easy to explain.
// With nothing ordered yet this is simply the rating order.
export function mergeOrder(order, selected, ratingOf) {
  const inSelection = new Set(selected)
  const kept = order.filter((id) => inSelection.has(id))
  const have = new Set(kept)
  const added = selected.filter((id) => !have.has(id))
  return [...kept, ...defaultOrder(added, ratingOf)]
}

// Moves the player one place up (-1) or down (+1). Returns the same order at the ends.
export function moveSeed(order, id, delta) {
  const from = order.indexOf(id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= order.length) return order
  const next = [...order]
  next[from] = next[to]
  next[to] = id
  return next
}

export const sameOrder = (a, b) => a.length === b.length && a.every((id, i) => id === b[i])

// "moved up 3" / "moved down 2" for a player away from their rating rank, else ''.
// The rating rank is the player's place in defaultOrder(selected).
export function movedTag(order, selected, ratingOf, id) {
  const away = defaultOrder(selected, ratingOf).indexOf(id) - order.indexOf(id)
  if (away === 0) return ''
  return `moved ${away > 0 ? 'up' : 'down'} ${Math.abs(away)}`
}

const joinSeeds = (seeds) => (seeds.length === 1 ? String(seeds[0]) : `${seeds.slice(0, -1).join(', ')} and ${seeds[seeds.length - 1]}`)

// One line for the setup screen: how round 1 pairs the seeds, and who sits out.
export function roundOneNote(count) {
  const blocks = Math.floor(count / 4)
  if (blocks < 1) return ''
  const shown = []
  for (let b = 0; b < Math.min(blocks, 4); b++) {
    const s = b * 4
    shown.push(`${s + 1}+${s + 4} v ${s + 2}+${s + 3}`)
  }
  let note = `Round 1 pairs seeds in blocks of 4: ${shown.join(', ')}${blocks > 4 ? ' and so on' : ''}.`
  const out = []
  for (let s = blocks * 4 + 1; s <= count; s++) out.push(s)
  if (out.length) note += ` Seed${out.length === 1 ? '' : 's'} ${joinSeeds(out)} sit${out.length === 1 ? 's' : ''} out round 1.`
  return note
}
