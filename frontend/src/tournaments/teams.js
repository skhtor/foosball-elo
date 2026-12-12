// Balanced doubles pairing.
//
// Sort by rating and pair the highest with the lowest, the second highest with
// the second lowest, and so on. Every team's rating sum then sits as close to
// the others as a fixed pairing allows.
//
// With an odd count, the player in the middle of the sorted list is left out.
// Removing the median leaves a symmetric set, so the remaining teams are as
// even as they can be. Ties are broken by id so the result is deterministic.
//
// items: [{ id, rating }]. Returns { pairs: [[highId, lowId], ...], leftOut: id | null }.
export function suggestBalancedTeams(items) {
  const sorted = [...items].sort((a, b) => a.rating - b.rating || a.id - b.id)
  let leftOut = null
  if (sorted.length % 2 === 1) {
    leftOut = sorted.splice(Math.floor(sorted.length / 2), 1)[0].id
  }
  const pairs = []
  for (let i = 0; i < sorted.length / 2; i++) {
    pairs.push([sorted[sorted.length - 1 - i].id, sorted[i].id])
  }
  return { pairs, leftOut }
}

// Average rating of a team, rounded to a whole number.
export function teamAverage(team, ratingOf) {
  return Math.round(team.reduce((sum, id) => sum + (ratingOf[id] ?? 0), 0) / team.length)
}
