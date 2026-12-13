package tournament

import "fmt"

// Knockout builds a single-elimination bracket. seeded lists entrants best
// first. The bracket size is the next power of two; the top seeds get byes.
// Seeds are placed so the top two can only meet in the final.
//
//	8 entrants:  1v8  4v5  2v7  3v6      5 entrants (size 8):  1 bye, 4v5, 2 bye, 3 bye
//	              \   /      \   /                              round 2: 1 v (4/5), 2 v 3
//	               SF1        SF2
//	                  \      /
//	                   Final
//
// A match in round r, slot s feeds round r+1, slot s/2: even slots fill A,
// odd slots fill B. Byes are decided immediately and advanced.
func Knockout(seeded []int) []Match {
	n := len(seeded)
	if n < 2 {
		return nil
	}
	size := 1
	for size < n {
		size *= 2
	}
	order := seedOrder(size)

	seedEntrant := func(seed int) int {
		if seed > n {
			return 0
		}
		return seeded[seed-1]
	}

	var ms []Match
	for i := 0; i < size/2; i++ {
		m := Match{Stage: StageKnockout, Round: 1, Slot: i, A: seedEntrant(order[2*i]), B: seedEntrant(order[2*i+1])}
		if m.B == 0 {
			m.Bye = true
			m.Winner = m.A
		}
		ms = append(ms, m)
	}
	for r, matches := 2, size/4; matches >= 1; r, matches = r+1, matches/2 {
		for s := 0; s < matches; s++ {
			ms = append(ms, Match{Stage: StageKnockout, Round: r, Slot: s})
		}
	}
	for i := range ms {
		if ms[i].Bye {
			Advance(ms, i)
		}
	}
	return ms
}

// seedOrder lists seeds in bracket order for a power-of-two size. Adjacent
// pairs play each other in round 1. Size 8 gives 1,8,4,5,2,7,3,6.
func seedOrder(size int) []int {
	order := []int{1}
	for len(order) < size {
		n := len(order) * 2
		next := make([]int, 0, n)
		for _, s := range order {
			next = append(next, s, n+1-s)
		}
		order = next
	}
	return order
}

// next returns the index of the match that ms[i]'s winner moves to, and
// whether it fills side A. It returns -1 for the final.
func next(ms []Match, i int) (int, bool) {
	m := ms[i]
	return find(ms, StageKnockout, m.Round+1, m.Slot/2), m.Slot%2 == 0
}

// Advance puts the winner of knockout match i into its next match, and the
// loser of a semifinal into the match for 3rd place when there is one.
func Advance(ms []Match, i int) {
	if ms[i].Stage != StageKnockout || ms[i].Winner == 0 {
		return
	}
	if t, sideA := thirdPlaceSlot(ms, i); t >= 0 {
		setSide(&ms[t], sideA, loser(ms[i]))
	}
	j, sideA := next(ms, i)
	if j < 0 {
		return
	}
	setSide(&ms[j], sideA, ms[i].Winner)
}

func setSide(m *Match, sideA bool, entrant int) {
	if sideA {
		m.A = entrant
	} else {
		m.B = entrant
	}
}

func loser(m Match) int {
	if m.Winner == m.A {
		return m.B
	}
	return m.A
}

// --- match for 3rd place ---
//
// The two semifinal losers play for 3rd. The match sits in the final round
// at slot 1 (the final is slot 0): semifinal 1's loser is side A, semifinal
// 2's side B.
//
//	SF1 ─┬─ winner ─> Final (round R, slot 0)
//	     └─ loser  ─> 3rd place (round R, slot 1), side A
//	SF2 ─┬─ winner ─> Final
//	     └─ loser  ─> 3rd place, side B

// MinThirdPlaceEntrants is the smallest knockout with two semifinals.
const MinThirdPlaceEntrants = 4

// AddThirdPlace adds the match for 3rd place to a bracket that has
// semifinals. It does nothing for smaller brackets.
func AddThirdPlace(ms []Match) []Match {
	r := Rounds(ms)
	if r < 2 || find(ms, StageKnockout, r, 1) >= 0 {
		return ms
	}
	return append(ms, Match{Stage: StageKnockout, Round: r, Slot: 1})
}

// IsThirdPlace reports whether m is the match for 3rd place.
func IsThirdPlace(m Match, knockoutRounds int) bool {
	return m.Stage == StageKnockout && m.Round == knockoutRounds && m.Slot == 1
}

// ThirdPlace returns the winner of the match for 3rd place, or 0.
func ThirdPlace(ms []Match) int {
	if i := find(ms, StageKnockout, Rounds(ms), 1); i >= 0 {
		return ms[i].Winner
	}
	return 0
}

// thirdPlaceSlot returns the index of the match for 3rd place and the side
// match i's loser takes, or -1 when match i is not a semifinal or there is no
// such match.
func thirdPlaceSlot(ms []Match, i int) (int, bool) {
	r := Rounds(ms)
	m := ms[i]
	if m.Stage != StageKnockout || m.Round != r-1 {
		return -1, false
	}
	return find(ms, StageKnockout, r, 1), m.Slot == 0
}

// Unwind removes match i's winner from every later round. Match i itself is
// left as it is; the caller decides what replaces its result.
//
// A later match that had been played with that winner is cleared too, and its
// own winner is removed from the round after, and so on. The indexes of the
// cleared matches are returned so the caller can delete their games.
//
//	QF2 winner changes:  SF1 (played, QF2 winner in it) -> cleared
//	                     Final (SF1 winner in it)       -> cleared
func Unwind(ms []Match, i int) []int {
	if ms[i].Stage != StageKnockout {
		return nil
	}
	var cleared []int
	unwindLoser(ms, i, &cleared)
	unwind(ms, i, ms[i].Winner, &cleared)
	return cleared
}

// unwindLoser takes semifinal i's loser out of the match for 3rd place, and
// clears that match's result if it was played.
func unwindLoser(ms []Match, i int, cleared *[]int) {
	t, sideA := thirdPlaceSlot(ms, i)
	if t < 0 || ms[i].Winner == 0 {
		return
	}
	l := loser(ms[i])
	if (sideA && ms[t].A != l) || (!sideA && ms[t].B != l) {
		return
	}
	setSide(&ms[t], sideA, 0)
	clearResult(ms, t, cleared)
}

func clearResult(ms []Match, j int, cleared *[]int) {
	if ms[j].Winner == 0 {
		return
	}
	ms[j].Winner = 0
	ms[j].GameID = 0
	ms[j].ScoreA, ms[j].ScoreB = 0, 0
	ms[j].ScoreRecorded = false
	*cleared = append(*cleared, j)
}

func unwind(ms []Match, i, entrant int, cleared *[]int) {
	if entrant == 0 {
		return
	}
	j, sideA := next(ms, i)
	if j < 0 {
		return
	}
	if (sideA && ms[j].A != entrant) || (!sideA && ms[j].B != entrant) {
		return // the entrant never reached this match
	}
	// While both sides are still known: j may be a semifinal, so its loser
	// leaves the 3rd place match.
	unwindLoser(ms, j, cleared)
	setSide(&ms[j], sideA, 0)
	if ms[j].Winner == 0 {
		return
	}
	w := ms[j].Winner
	clearResult(ms, j, cleared)
	unwind(ms, j, w, cleared)
}

// Rounds returns how many knockout rounds there are.
func Rounds(ms []Match) int {
	max := 0
	for _, m := range ms {
		if m.Stage == StageKnockout && m.Round > max {
			max = m.Round
		}
	}
	return max
}

// Champion returns the winner of the knockout final, or 0.
func Champion(ms []Match) int {
	rounds := Rounds(ms)
	if rounds == 0 {
		return 0
	}
	if i := find(ms, StageKnockout, rounds, 0); i >= 0 {
		return ms[i].Winner
	}
	return 0
}

// Label names a match for people: "Final", "Semifinal 2", "Round 3, match 1".
func Label(m Match, knockoutRounds int) string {
	if m.Stage == StageRoundRobin {
		return fmt.Sprintf("Round %d, match %d", m.Round, m.Slot+1)
	}
	if IsThirdPlace(m, knockoutRounds) {
		return "Match for 3rd place"
	}
	switch knockoutRounds - m.Round {
	case 0:
		return "Final"
	case 1:
		return fmt.Sprintf("Semifinal %d", m.Slot+1)
	case 2:
		return fmt.Sprintf("Quarterfinal %d", m.Slot+1)
	default:
		return fmt.Sprintf("Round of %d, match %d", 2<<(knockoutRounds-m.Round), m.Slot+1)
	}
}
