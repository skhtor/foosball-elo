// How many rounds a rotating partners event should play so sit-outs are fair.
//
// Each round, players % 4 people sit out, and the draw always picks those who
// have sat out least. So after r rounds, (r * sitPerRound) % players people
// have sat out once more than everyone else. It is fair when that is 0, which
// happens every players / gcd(players, sitPerRound) rounds: the fair cycle.
//
//	 9 players: 1 sits out a round  -> fair every 9 rounds
//	10 players: 2 sit out a round   -> fair every 5 rounds
//	12 players: nobody sits out     -> any number is fair

export const MAX_ROUNDS = 15

// Rounds to suggest when nobody sits out: enough for a proper session without
// repeating partners in a 4-player game (3 splits).
const NO_SIT_OUT_ROUNDS = 8

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b))

// sitOutPlan describes sit-outs for n players over r rounds.
//   perRound: people sitting out each round
//   base:     sit-outs everyone gets
//   extra:    how many people sit out once more than that (0 = fair)
export function sitOutPlan(players, rounds) {
  const perRound = players % 4
  const total = perRound * rounds
  return { perRound, base: Math.floor(total / players), extra: total % players }
}

// The number of rounds after which sit-outs are exactly even, or 0 when nobody
// ever sits out.
export function fairCycle(players) {
  const perRound = players % 4
  return perRound === 0 ? 0 : players / gcd(players, perRound)
}

// Fair round counts up to MAX_ROUNDS.
export function fairRoundOptions(players) {
  const cycle = fairCycle(players)
  if (cycle === 0) return []
  const out = []
  for (let r = cycle; r <= MAX_ROUNDS; r += cycle) out.push(r)
  return out
}

// How many players are out of line: those with an extra sit-out, or those
// with one fewer, whichever group is smaller.
function unevenness(players, rounds) {
  const { extra } = sitOutPlan(players, rounds)
  return Math.min(extra, players - extra)
}

// suggestedRounds picks the fairest number of rounds: the shortest fair cycle.
// When that is longer than MAX_ROUNDS, it picks the most even count between 8
// and MAX_ROUNDS (shorter would be "even" only because few people sit out at
// all); the longer one wins a tie, for more games.
export function suggestedRounds(players) {
  if (players < 4) return 1
  const cycle = fairCycle(players)
  if (cycle === 0) return Math.min(players - 1, NO_SIT_OUT_ROUNDS)
  if (cycle <= MAX_ROUNDS) return cycle
  let best = NO_SIT_OUT_ROUNDS
  for (let r = NO_SIT_OUT_ROUNDS; r <= MAX_ROUNDS; r++) {
    if (unevenness(players, r) <= unevenness(players, best)) best = r
  }
  return best
}

// A sentence about sit-outs for the setup screen, or '' when nobody sits out.
export function sitOutNote(players, rounds) {
  if (players < 4 || !Number.isInteger(rounds) || rounds < 1) return ''
  const { perRound, base, extra } = sitOutPlan(players, rounds)
  if (perRound === 0) return 'Nobody sits out.'
  const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
  if (extra === 0) return `Fair: everyone sits out ${times(base)}.`
  const options = fairRoundOptions(players)
  const who = extra === 1 ? '1 player sits out' : `${extra} players sit out`
  const best = suggestedRounds(players)
  let fair
  if (options.length) fair = ` For an even split, play ${options.join(' or ')} rounds.`
  else if (rounds === best) fair = ` An even split needs ${fairCycle(players)} rounds, more than the ${MAX_ROUNDS} allowed, so this is as even as it gets.`
  else fair = ` ${best} rounds is as even as it gets.`
  return `Uneven: ${who} once more than the rest.${fair}`
}

// Knockout games in a final for the top n: teams of two, so n / 2 teams and
// one game fewer than that (top 4: 1, top 8: 3, top 16: 7).
export const finalGames = (finalSize) => (finalSize >= 4 ? finalSize / 2 - 1 : 0)

// A sentence about how many games will be played, or '' before the setup is
// valid. Rounds: tables per round × rounds. Per player: rounds minus their
// sit-outs, which differs by one when sit-outs are uneven.
export function gamesNote(players, rounds, finalSize = 0) {
  if (players < 4 || !Number.isInteger(rounds) || rounds < 1) return ''
  const tables = Math.floor(players / 4)
  const roundGames = tables * rounds
  const finals = finalGames(finalSize)
  const { base, extra } = sitOutPlan(players, rounds)
  const most = rounds - base
  const each = extra === 0 ? `${most}` : `${most - 1} or ${most}`
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  const total = roundGames + finals
  const breakdown =
    tables === 1 ? `${plural(rounds, 'round')} of 1 game` : `${plural(tables, 'table')} × ${plural(rounds, 'round')}`
  const final = finals ? `, plus ${plural(finals, 'game')} in the final` : ''
  const when = finals ? ' before the final' : ''
  return `${plural(total, 'game')}: ${breakdown}${final}. Everyone plays ${each}${when}.`
}
