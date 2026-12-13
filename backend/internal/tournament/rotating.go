package tournament

import (
	"fmt"
	"sort"
)

// Rotating partners (Mexicano): every round is 2v2 with new partners, and
// players are ranked on their own. Each player scores the goals their team
// scored. Rounds are drawn one at a time because each draw uses the standings
// after the round before.
//
//	round 1:   players by rating ----+
//	                                 +--> DrawRound --> games --> results
//	round 2+:  RotatingStandings ----+                              |
//	              ^                                                 |
//	              +-------------------------------------------------+
//
//	after the last round (optional): RotatingQualifiers -> FinalTeams -> PairedKnockout

const (
	FormatRotatingPartners Format = "rotating_partners"
	StageRotating          Stage  = "rotating"
)

// Tiebreak values used by RotatingStandings, in addition to TiebreakScoreDifference and TiebreakTied.
const TiebreakWins = "wins"

// MinRotatingPlayers is the fewest players a rotating partners event can have:
// one game of two pairs.
const MinRotatingPlayers = 4

// FinalSizes are the knockout finals a rotating partners event can end with.
var FinalSizes = []int{4, 8, 16}

// ValidFinalSize reports whether n is an allowed final size.
func ValidFinalSize(n int) bool {
	for _, s := range FinalSizes {
		if s == n {
			return true
		}
	}
	return false
}

// RotatingGame is one 2v2 game in a round. Player IDs, not entrants.
type RotatingGame struct {
	ID     int
	Round  int // 1-based
	Court  int // 0-based table number within the round
	A, B   [2]int
	GameID int // 0 until played
	ScoreA int
	ScoreB int
}

// Played reports whether the game has a result.
func (g RotatingGame) Played() bool { return g.GameID != 0 }

// Players returns the four players in the game.
func (g RotatingGame) Players() [4]int { return [4]int{g.A[0], g.A[1], g.B[0], g.B[1]} }

// Has reports whether player p is in the game.
func (g RotatingGame) Has(p int) bool {
	for _, q := range g.Players() {
		if q == p {
			return true
		}
	}
	return false
}

// RotatingLabel names a game for people: "Round 2, table 1".
func RotatingLabel(g RotatingGame) string {
	return fmt.Sprintf("Round %d, table %d", g.Round, g.Court+1)
}

// DrawnRounds is the highest round that has been drawn, or 0.
func DrawnRounds(gs []RotatingGame) int {
	max := 0
	for _, g := range gs {
		if g.Round > max {
			max = g.Round
		}
	}
	return max
}

// RoundComplete reports whether every game in the round has a result. A round
// with no games is not complete.
func RoundComplete(gs []RotatingGame, round int) bool {
	any := false
	for _, g := range gs {
		if g.Round != round {
			continue
		}
		any = true
		if !g.Played() {
			return false
		}
	}
	return any
}

// RoundStarted reports whether any game in the round has a result.
func RoundStarted(gs []RotatingGame, round int) bool {
	for _, g := range gs {
		if g.Round == round && g.Played() {
			return true
		}
	}
	return false
}

// RotatingSitOuts returns, for each drawn round, the roster players with no
// game that round, in roster order. Rounds where everyone plays are left out.
func RotatingSitOuts(roster []int, gs []RotatingGame) map[int][]int {
	playing := make(map[int]map[int]bool)
	for _, g := range gs {
		if playing[g.Round] == nil {
			playing[g.Round] = make(map[int]bool)
		}
		for _, p := range g.Players() {
			playing[g.Round][p] = true
		}
	}
	out := make(map[int][]int)
	for round, in := range playing {
		for _, p := range roster {
			if !in[p] {
				out[round] = append(out[round], p)
			}
		}
	}
	return out
}

// DrawRound draws the next round. order lists the players best first: by
// rating for round 1, by RotatingStandings after that. previous holds every
// game drawn so far, played or not.
//
// When the player count isn't a multiple of 4, the extra players sit out. They
// are those who have sat out least, then longest ago, then lowest in order, so
// nobody sits out twice before everyone has sat out once.
//
// The rest are split into blocks of 4 in order, so players of a similar level
// meet. Each block is split into two pairs in whichever of its 3 ways repeats
// the fewest earlier partnerships, preferring 1st+4th v 2nd+3rd, then
// 1st+3rd v 2nd+4th, then 1st+2nd v 3rd+4th. A repeat partner is allowed when
// every split of the block has one.
//
//	order 1..8:  table 1: 1+4 v 2+3     table 2: 5+8 v 6+7
func DrawRound(order []int, previous []RotatingGame, round int) (games []RotatingGame, sitOut []int) {
	satOut := make(map[int]int)
	lastSat := make(map[int]int)
	for r, ps := range RotatingSitOuts(order, previous) {
		for _, p := range ps {
			satOut[p]++
			if r > lastSat[p] {
				lastSat[p] = r
			}
		}
	}

	extra := len(order) % 4
	if extra > 0 {
		pos := make(map[int]int, len(order))
		for i, p := range order {
			pos[p] = i
		}
		cand := append([]int(nil), order...)
		sort.SliceStable(cand, func(i, j int) bool {
			a, b := cand[i], cand[j]
			if satOut[a] != satOut[b] {
				return satOut[a] < satOut[b]
			}
			if lastSat[a] != lastSat[b] {
				return lastSat[a] < lastSat[b]
			}
			return pos[a] > pos[b] // lower in the order sits out first
		})
		out := make(map[int]bool, extra)
		for _, p := range cand[:extra] {
			out[p] = true
		}
		for _, p := range order {
			if out[p] {
				sitOut = append(sitOut, p)
			}
		}
	}

	sitting := make(map[int]bool, len(sitOut))
	for _, p := range sitOut {
		sitting[p] = true
	}
	var playing []int
	for _, p := range order {
		if !sitting[p] {
			playing = append(playing, p)
		}
	}

	partners := partnerCounts(previous)
	splits := [3][4]int{{0, 3, 1, 2}, {0, 2, 1, 3}, {0, 1, 2, 3}}
	for court := 0; court*4+3 < len(playing); court++ {
		block := playing[court*4 : court*4+4]
		best, bestRepeats := 0, -1
		for s, sp := range splits {
			repeats := partners[pairKey(block[sp[0]], block[sp[1]])] + partners[pairKey(block[sp[2]], block[sp[3]])]
			if bestRepeats < 0 || repeats < bestRepeats {
				best, bestRepeats = s, repeats
			}
		}
		sp := splits[best]
		games = append(games, RotatingGame{
			Round: round, Court: court,
			A: [2]int{block[sp[0]], block[sp[1]]},
			B: [2]int{block[sp[2]], block[sp[3]]},
		})
	}
	return games, sitOut
}

func pairKey(a, b int) [2]int {
	if a > b {
		a, b = b, a
	}
	return [2]int{a, b}
}

func partnerCounts(gs []RotatingGame) map[[2]int]int {
	out := make(map[[2]int]int)
	for _, g := range gs {
		out[pairKey(g.A[0], g.A[1])]++
		out[pairKey(g.B[0], g.B[1])]++
	}
	return out
}

// PlayerStanding is one row of a rotating partners table.
type PlayerStanding struct {
	Player   int
	Rank     int // shared by players who are still tied
	Played   int
	SatOut   int // drawn rounds the player had no game in
	Wins     int
	Losses   int
	Points   int // goals their teams scored
	Against  int // goals their teams conceded
	Tiebreak string
}

// Difference is Points minus Against.
func (s PlayerStanding) Difference() int { return s.Points - s.Against }

// RotatingStandings ranks players. roster is in seed order, which is used for
// display order among players who stay tied.
//
// Order: points (goals scored by the player's teams), then goal difference,
// then wins. Players still level share a rank and are marked tied; nobody is
// ordered at random. Sitting out scores nothing.
func RotatingStandings(roster []int, gs []RotatingGame) []PlayerStanding {
	rows := make([]PlayerStanding, len(roster))
	at := make(map[int]int, len(roster))
	for i, p := range roster {
		rows[i] = PlayerStanding{Player: p}
		at[p] = i
	}
	add := func(p, scored, conceded int, won bool) {
		i, ok := at[p]
		if !ok {
			return
		}
		r := &rows[i]
		r.Played++
		r.Points += scored
		r.Against += conceded
		if won {
			r.Wins++
		} else {
			r.Losses++
		}
	}
	for _, g := range gs {
		if !g.Played() {
			continue
		}
		aWon := g.ScoreA > g.ScoreB
		for _, p := range g.A {
			add(p, g.ScoreA, g.ScoreB, aWon)
		}
		for _, p := range g.B {
			add(p, g.ScoreB, g.ScoreA, !aWon)
		}
	}
	for _, ps := range RotatingSitOuts(roster, gs) {
		for _, p := range ps {
			rows[at[p]].SatOut++
		}
	}

	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.Points != b.Points {
			return a.Points > b.Points
		}
		if a.Difference() != b.Difference() {
			return a.Difference() > b.Difference()
		}
		return a.Wins > b.Wins
	})

	for i := range rows {
		if i > 0 && sameRotatingKey(rows[i], rows[i-1]) {
			rows[i].Rank = rows[i-1].Rank
		} else {
			rows[i].Rank = i + 1
		}
	}

	// Explain places among players level on points.
	for i := range rows {
		if rows[i].Played == 0 {
			continue
		}
		samePoints, sameDiff, sameAll := 0, 0, 0
		for k := range rows {
			if k == i || rows[k].Points != rows[i].Points {
				continue
			}
			samePoints++
			if rows[k].Difference() == rows[i].Difference() {
				sameDiff++
				if rows[k].Wins == rows[i].Wins {
					sameAll++
				}
			}
		}
		switch {
		case samePoints == 0:
			// clear on points
		case sameDiff == 0:
			rows[i].Tiebreak = TiebreakScoreDifference
		case sameAll == 0:
			rows[i].Tiebreak = TiebreakWins
		default:
			rows[i].Tiebreak = TiebreakTied
		}
	}
	return rows
}

func sameRotatingKey(a, b PlayerStanding) bool {
	return a.Points == b.Points && a.Difference() == b.Difference() && a.Wins == b.Wins
}

// RotatingTieError means the last place in the final can't be decided: the
// players listed share it with at least one player who would miss out.
type RotatingTieError struct {
	Players []int
}

func (e *RotatingTieError) Error() string {
	return fmt.Sprintf("%d players are tied for the last place in the final", len(e.Players))
}

// RotatingQualifiers returns the top n players from ranked standings, best first.
func RotatingQualifiers(st []PlayerStanding, n int) ([]int, error) {
	if n > len(st) {
		return nil, fmt.Errorf("a final of %d needs at least %d players", n, n)
	}
	if n < len(st) && st[n-1].Rank == st[n].Rank {
		rank := st[n].Rank
		var tied []int
		for _, s := range st {
			if s.Rank == rank {
				tied = append(tied, s.Player)
			}
		}
		return nil, &RotatingTieError{Players: tied}
	}
	out := make([]int, n)
	for i := range out {
		out[i] = st[i].Player
	}
	return out, nil
}

// FinalTeams pairs the qualifiers (best first) into teams for the final,
// working in blocks of 4: 1st+4th and 2nd+3rd, then 5th+8th and 6th+7th, and so
// on. Teams come back in bracket order: each block's two teams meet in the
// first knockout round.
//
//	top 8:  (1+4) v (2+3)   (5+8) v (6+7)   ->   final
func FinalTeams(qualifiers []int) [][2]int {
	var out [][2]int
	for b := 0; b+3 < len(qualifiers); b += 4 {
		q := qualifiers[b : b+4]
		out = append(out, [2]int{q[0], q[3]}, [2]int{q[1], q[2]})
	}
	return out
}

// PairedKnockout builds a knockout where entrants meet in the order given:
// 0 v 1, 2 v 3, and so on, winners meeting in the next round. The number of
// entrants must be a power of two, 2 or more; otherwise nil is returned.
func PairedKnockout(entrants []int) []Match {
	n := len(entrants)
	if n < 2 || n&(n-1) != 0 {
		return nil
	}
	var ms []Match
	for i := 0; i < n/2; i++ {
		ms = append(ms, Match{Stage: StageKnockout, Round: 1, Slot: i, A: entrants[2*i], B: entrants[2*i+1]})
	}
	for r, matches := 2, n/4; matches >= 1; r, matches = r+1, matches/2 {
		for s := 0; s < matches; s++ {
			ms = append(ms, Match{Stage: StageKnockout, Round: r, Slot: s})
		}
	}
	return ms
}
