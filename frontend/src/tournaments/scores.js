// Checks two score fields. Both scores are required for every game, whatever
// the type: whole numbers, 0 or more, no tie. The higher score wins.
// Returns { scores: { score_a, score_b } } or { error, field } where field is
// 'a' or 'b' (the one to focus).
export function parseRequiredScores(a, b) {
  const ta = String(a ?? '').trim()
  const tb = String(b ?? '').trim()
  if (ta === '' && tb === '') return { error: 'Enter both scores.', field: 'a' }
  if (ta === '') return { error: 'Enter both scores.', field: 'a' }
  if (tb === '') return { error: 'Enter both scores.', field: 'b' }
  const na = Number(ta)
  const nb = Number(tb)
  if (!Number.isInteger(na) || na < 0) return { error: 'Scores must be whole numbers, 0 or more.', field: 'a' }
  if (!Number.isInteger(nb) || nb < 0) return { error: 'Scores must be whole numbers, 0 or more.', field: 'b' }
  if (na === nb) return { error: 'Scores cannot be tied.', field: 'a' }
  return { scores: { score_a: na, score_b: nb } }
}

// "Ann + Ben win 10–7" once both scores are valid, otherwise ''. Shown under the
// fields so a typo (70 for 7) is visible before saving.
export function scorePreview(nameA, nameB, a, b) {
  const { scores } = parseRequiredScores(a, b)
  if (!scores) return ''
  const aWins = scores.score_a > scores.score_b
  const winner = aWins ? nameA : nameB
  const high = Math.max(scores.score_a, scores.score_b)
  const low = Math.min(scores.score_a, scores.score_b)
  return `${winner} win ${high}–${low}`
}
