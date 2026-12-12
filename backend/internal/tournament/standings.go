package tournament

import (
	"fmt"
	"sort"
)

// Tiebreak explains how an entrant's place among others on the same number of
// wins was decided.
const (
	TiebreakHeadToHead      = "head_to_head"
	TiebreakScoreDifference = "score_difference"
	TiebreakTied            = "tied"
)

// Standing is one row of a round robin table.
type Standing struct {
	Entrant      int
	Rank         int // shared by entrants who are still tied
	Played       int
	Wins         int
	Losses       int
	ScoreFor     int // recorded scores only
	ScoreAgainst int // recorded scores only
	Unscored     int // results entered without a score
	Tiebreak     string

	headToHead int
}

// ScoreDifference is ScoreFor minus ScoreAgainst.
func (s Standing) ScoreDifference() int { return s.ScoreFor - s.ScoreAgainst }

// Standings ranks the round robin. entrants should be in seed order, which is
// used for display order among entrants who stay tied.
//
// Order: wins, then wins in games between the tied entrants (head to head),
// then score difference from recorded scores. Entrants still level share a
// rank and are marked tied; nobody is ordered at random.
func Standings(entrants []int, ms []Match) []Standing {
	rows := make([]Standing, len(entrants))
	at := make(map[int]int, len(entrants))
	for i, e := range entrants {
		rows[i] = Standing{Entrant: e}
		at[e] = i
	}

	for _, m := range ms {
		if m.Stage != StageRoundRobin || m.Winner == 0 {
			continue
		}
		ia, okA := at[m.A]
		ib, okB := at[m.B]
		if !okA || !okB {
			continue
		}
		a, b := &rows[ia], &rows[ib]
		a.Played++
		b.Played++
		if m.Winner == m.A {
			a.Wins++
			b.Losses++
		} else {
			b.Wins++
			a.Losses++
		}
		if m.ScoreRecorded {
			a.ScoreFor += m.ScoreA
			a.ScoreAgainst += m.ScoreB
			b.ScoreFor += m.ScoreB
			b.ScoreAgainst += m.ScoreA
		} else {
			a.Unscored++
			b.Unscored++
		}
	}

	sort.SliceStable(rows, func(i, j int) bool { return rows[i].Wins > rows[j].Wins })

	for i := 0; i < len(rows); {
		j := i
		for j < len(rows) && rows[j].Wins == rows[i].Wins {
			j++
		}
		if j-i > 1 {
			breakTie(rows[i:j], ms)
		}
		i = j
	}

	for i := range rows {
		if i > 0 && sameKey(rows[i], rows[i-1]) {
			rows[i].Rank = rows[i-1].Rank
		} else {
			rows[i].Rank = i + 1
		}
	}
	return rows
}

func sameKey(a, b Standing) bool {
	return a.Wins == b.Wins && a.headToHead == b.headToHead && a.ScoreDifference() == b.ScoreDifference()
}

// breakTie orders entrants who have the same number of wins.
func breakTie(group []Standing, ms []Match) {
	in := make(map[int]bool, len(group))
	for _, r := range group {
		in[r.Entrant] = true
	}
	h2h := make(map[int]int)
	for _, m := range ms {
		if m.Stage == StageRoundRobin && m.Winner != 0 && in[m.A] && in[m.B] {
			h2h[m.Winner]++
		}
	}
	for i := range group {
		group[i].headToHead = h2h[group[i].Entrant]
	}

	sort.SliceStable(group, func(i, j int) bool {
		if group[i].headToHead != group[j].headToHead {
			return group[i].headToHead > group[j].headToHead
		}
		return group[i].ScoreDifference() > group[j].ScoreDifference()
	})

	for i := range group {
		if group[i].Played == 0 {
			continue // nothing to explain yet
		}
		sameH2H, sameBoth := 0, 0
		for k := range group {
			if k == i {
				continue
			}
			if group[k].headToHead == group[i].headToHead {
				sameH2H++
				if group[k].ScoreDifference() == group[i].ScoreDifference() {
					sameBoth++
				}
			}
		}
		switch {
		case sameH2H == 0:
			group[i].Tiebreak = TiebreakHeadToHead
		case sameBoth == 0:
			group[i].Tiebreak = TiebreakScoreDifference
		default:
			group[i].Tiebreak = TiebreakTied
		}
	}
}

// TieError means the last qualifying place can't be decided: the entrants
// listed share it with at least one entrant who would miss out.
type TieError struct {
	Entrants []int
}

func (e *TieError) Error() string {
	return fmt.Sprintf("%d entrants are tied for the last qualifying place", len(e.Entrants))
}

// Qualifiers returns the top n entrants from ranked standings, best first.
func Qualifiers(st []Standing, n int) ([]int, error) {
	if n >= len(st) {
		n = len(st)
	}
	if n < len(st) && st[n-1].Rank == st[n].Rank {
		rank := st[n].Rank
		var tied []int
		for _, s := range st {
			if s.Rank == rank {
				tied = append(tied, s.Entrant)
			}
		}
		return nil, &TieError{Entrants: tied}
	}
	out := make([]int, n)
	for i := 0; i < n; i++ {
		out[i] = st[i].Entrant
	}
	return out, nil
}
