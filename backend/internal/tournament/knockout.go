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

// Advance puts the winner of knockout match i into its next match.
func Advance(ms []Match, i int) {
	if ms[i].Stage != StageKnockout || ms[i].Winner == 0 {
		return
	}
	j, sideA := next(ms, i)
	if j < 0 {
		return
	}
	if sideA {
		ms[j].A = ms[i].Winner
	} else {
		ms[j].B = ms[i].Winner
	}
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
	unwind(ms, i, ms[i].Winner, &cleared)
	return cleared
}

func unwind(ms []Match, i, entrant int, cleared *[]int) {
	if entrant == 0 {
		return
	}
	j, sideA := next(ms, i)
	if j < 0 {
		return
	}
	if sideA && ms[j].A == entrant {
		ms[j].A = 0
	} else if !sideA && ms[j].B == entrant {
		ms[j].B = 0
	} else {
		return // the entrant never reached this match
	}
	if ms[j].Winner == 0 {
		return
	}
	w := ms[j].Winner
	ms[j].Winner = 0
	ms[j].GameID = 0
	ms[j].ScoreA, ms[j].ScoreB = 0, 0
	ms[j].ScoreRecorded = false
	*cleared = append(*cleared, j)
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
