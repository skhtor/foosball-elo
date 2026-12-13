// Checks two score fields for a rotating partners game, where both scores are
// needed because standings are goals scored. Returns { scores } or { error }.
export function parseRequiredScores(a, b) {
  const ta = String(a ?? '').trim()
  const tb = String(b ?? '').trim()
  if (ta === '' || tb === '') return { error: 'Enter both scores.' }
  const na = Number(ta)
  const nb = Number(tb)
  if (!Number.isInteger(na) || !Number.isInteger(nb) || na < 0 || nb < 0) return { error: 'Scores must be whole numbers, 0 or more.' }
  if (na === nb) return { error: 'Scores cannot be tied.' }
  return { scores: { score_a: na, score_b: nb } }
}
