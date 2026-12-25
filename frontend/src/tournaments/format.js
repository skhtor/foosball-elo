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

const FORMAT_WORDS = {
  knockout: 'knockout',
  round_robin: 'round robin',
  round_robin_knockout: 'round robin then knockout',
  rotating_partners: 'rotating partners',
}

// "Doubles, round robin then knockout": game type and format, written once.
export function formatLine(t) {
  const line = `${t.game_type === 'doubles' ? 'Doubles' : 'Singles'}, ${FORMAT_WORDS[t.format] || t.format}`
  return t.seeding === 'manual' ? `${line} · Seeded manually` : line
}

const isThirdPlaceMatch = (t, m) => Boolean(t.third_place) && m.stage === 'knockout' && m.slot === 1 && m.round === knockoutRounds(t)

// Where the tournament stands, for the line under the title.
//   round robin: "Round robin · 3 of 12 matches played"
//   knockout:    "Knockout · Semifinals"
//   rotating:    "Round 3 of 15", then "Final"
//   finished:    "Finished"
export function stageLine(t) {
  if (t.finished) return 'Finished'
  if (t.stage === 'rotating') return `Round ${t.current_round || 1} of ${t.rounds}`
  if (isRotating(t)) return 'Final'
  const matches = (t.matches || []).filter((m) => !m.bye)
  if (t.stage === 'knockout') {
    const open = matches.filter((m) => m.stage === 'knockout' && !m.winner)
    if (open.length === 0) return 'Knockout'
    const round = Math.min(...open.map((m) => m.round))
    const inRound = open.filter((m) => m.round === round)
    const label = inRound.every((m) => isThirdPlaceMatch(t, m)) ? 'Match for 3rd place' : roundTitle(round, knockoutRounds(t))
    return `Knockout · ${label}`
  }
  const rr = matches.filter((m) => m.stage === 'round_robin')
  return `Round robin · ${rr.filter((m) => m.winner).length} of ${rr.length} matches played`
}

// Who stands on the podium once a tournament is finished: [{ place, name, score }].
// Knockout (and a rotating final): champion, runner-up and, only when the match
// for 3rd place was played, 3rd. Round robin and rotating without a final: the
// top 3 of the final table. "score" is "10–7" (winner first) when it was recorded.
export function podiumPlaces(t) {
  if (!t?.finished) return []
  if (t.stage === 'knockout') {
    const names = namesById(t)
    const last = knockoutRounds(t)
    const ko = (t.matches || []).filter((m) => m.stage === 'knockout')
    const score = (m) => {
      if (!m || !m.score_recorded) return ''
      const aWon = m.winner === m.entrant_a
      return `${aWon ? m.score_a : m.score_b}–${aWon ? m.score_b : m.score_a}`
    }
    const final = ko.find((m) => m.round === last && !isThirdPlaceMatch(t, m))
    const out = []
    if (t.champion_name) out.push({ place: 1, name: t.champion_name, score: score(final) })
    if (final?.winner) {
      const loser = final.winner === final.entrant_a ? final.entrant_b : final.entrant_a
      if (names[loser]) out.push({ place: 2, name: names[loser], score: '' })
    }
    const third = ko.find((m) => isThirdPlaceMatch(t, m))
    if (t.third_place_name && third?.winner) out.push({ place: 3, name: t.third_place_name, score: score(third) })
    return out
  }
  const rows = isRotating(t)
    ? (t.player_standings || []).map((r) => ({ rank: r.rank, name: r.name }))
    : (t.standings || []).map((r) => ({ rank: r.rank, name: namesById(t)[r.entrant_id] }))
  return rows.filter((r) => r.rank <= 3).slice(0, 3).map((r) => ({ place: r.rank, name: r.name, score: '' }))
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
