// Small helpers shared by the tournament screens.

export const FORMAT_LABELS = {
  knockout: 'Knockout',
  round_robin: 'Round robin',
  round_robin_knockout: 'Round robin, then knockout',
  rotating_partners: 'Rotating partners',
}

export const isRotating = (t) => t?.format === 'rotating_partners'

// Final sizes a rotating partners event can end with.
export const FINAL_SIZES = [4, 8, 16]


export const TIEBREAK_LABELS = {
  head_to_head: 'Head to head',
  score_difference: 'Score difference',
  wins: 'Wins',
  tied: 'Tied',
}

export function namesById(t) {
  const out = {}
  for (const e of t?.entrants || []) out[e.id] = e.name
  return out
}

export function matchById(t, id) {
  return (t?.matches || []).find((m) => m.id === id)
}

export function knockoutRounds(t) {
  return Math.max(0, ...(t?.matches || []).filter((m) => m.stage === 'knockout').map((m) => m.round))
}

// "Final", "Semifinals", "Quarterfinals", "Round of 16".
export function roundTitle(round, totalRounds) {
  const fromEnd = totalRounds - round
  if (fromEnd === 0) return 'Final'
  if (fromEnd === 1) return 'Semifinals'
  if (fromEnd === 2) return 'Quarterfinals'
  return `Round of ${2 ** (fromEnd + 1)}`
}

// Name for a knockout slot that has nobody yet: "Winner of Semifinal 1".
export function slotPlaceholder(t, match, side) {
  if (match.stage !== 'knockout' || match.round === 1) return 'TBD'
  // Match for 3rd place: the semifinal losers.
  if (match.slot === 1 && match.round === knockoutRounds(t)) {
    const semi = (t.matches || []).find((m) => m.stage === 'knockout' && m.round === match.round - 1 && m.slot === (side === 'b' ? 1 : 0))
    return semi ? `Loser of ${semi.label}` : 'TBD'
  }
  const feeder = (t.matches || []).find(
    (m) => m.stage === 'knockout' && m.round === match.round - 1 && m.slot === match.slot * 2 + (side === 'b' ? 1 : 0),
  )
  return feeder ? `Winner of ${feeder.label}` : 'TBD'
}

export function stageText(t) {
  if (t.finished) return t.champion_name ? `Finished · Champion: ${t.champion_name}` : 'Finished'
  if (t.stage === 'rotating') return `Round ${t.current_round || 1} of ${t.rounds}`
  if (isRotating(t)) return 'Final'
  return t.stage === 'knockout' ? 'Knockout' : 'Round robin'
}

// "Ann + Ben" for a rotating partners team.
export const teamName = (players) => (players || []).map((p) => p.name).join(' + ')

export function rotatingMatchById(t, id) {
  return (t?.rotating_matches || []).find((m) => m.id === id)
}

// Rotating partners player names by id.
export function playerNamesById(t) {
  const out = {}
  for (const p of t?.players || []) out[p.id] = p.name
  return out
}

// Result in words: "Ann 10–6 Ben" or "Ann beat Ben (no score)".
export function resultText(t, m) {
  const names = namesById(t)
  const a = names[m.entrant_a]
  const b = names[m.entrant_b]
  if (!m.winner) return `${a || 'TBD'} vs ${b || 'TBD'}`
  if (m.score_recorded) return `${a} ${m.score_a}–${m.score_b} ${b}`
  const loser = m.winner === m.entrant_a ? b : a
  return `${names[m.winner]} beat ${loser} (no score)`
}

// "Tournament, 14 Dec"
export function defaultTournamentName(date = new Date()) {
  return `Tournament, ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
}
