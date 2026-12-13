// Package tournament holds the rules of a tournament as pure functions: who
// plays whom, how results move through a knockout bracket, and how a round
// robin table is ranked. It has no database or HTTP code, so every rule can be
// tested directly.
//
//	round robin:  RoundRobin -> matches -> Standings -> Qualifiers --+
//	                                                                  |
//	knockout:     Knockout(seeded) -> Advance / Unwind  <-------------+
//
// Rotating partners (rotating.go) draws a new 2v2 round at a time and ranks
// players on their own, with an optional knockout final.
package tournament

// Format is how a tournament is played.
type Format string

const (
	FormatKnockout           Format = "knockout"
	FormatRoundRobin         Format = "round_robin"
	FormatRoundRobinKnockout Format = "round_robin_knockout"
)

// Valid reports whether f is a known format.
func (f Format) Valid() bool {
	switch f {
	case FormatKnockout, FormatRoundRobin, FormatRoundRobinKnockout, FormatRotatingPartners:
		return true
	}
	return false
}

// FirstStage is the stage a new tournament of this format starts in.
func (f Format) FirstStage() Stage {
	switch f {
	case FormatKnockout:
		return StageKnockout
	case FormatRotatingPartners:
		return StageRotating
	}
	return StageRoundRobin
}

// HasRoundRobin reports whether the format includes a round robin stage.
func (f Format) HasRoundRobin() bool {
	return f == FormatRoundRobin || f == FormatRoundRobinKnockout
}

// Stage is one phase of a tournament.
type Stage string

const (
	StageRoundRobin Stage = "round_robin"
	StageKnockout   Stage = "knockout"
)

// Match is one fixture. Entrant IDs of 0 mean "not decided yet".
type Match struct {
	ID     int
	Stage  Stage
	Round  int // 1-based
	Slot   int // 0-based position within the round
	A, B   int
	Winner int
	Bye    bool // knockout only: B is empty and A goes through without playing
	GameID int  // 0 when no game is recorded

	// Scores of the recorded game, A's first. Only meaningful when GameID != 0.
	ScoreA, ScoreB int
	// ScoreRecorded is false when only the winner was entered.
	ScoreRecorded bool
}

// Decided reports whether the match has a winner (played or a bye).
func (m Match) Decided() bool { return m.Winner != 0 }

// Ready reports whether the match can be played now.
func (m Match) Ready() bool { return !m.Bye && m.A != 0 && m.B != 0 && m.Winner == 0 }

// Has reports whether entrant e is in the match.
func (m Match) Has(e int) bool { return e != 0 && (m.A == e || m.B == e) }

// Playable returns the indexes of matches in the given stage that can be
// played now, in round then slot order.
func Playable(ms []Match, stage Stage) []int {
	var out []int
	for round := 1; ; round++ {
		found := false
		for slot := 0; ; slot++ {
			i := find(ms, stage, round, slot)
			if i < 0 {
				break
			}
			found = true
			if ms[i].Ready() {
				out = append(out, i)
			}
		}
		if !found {
			return out
		}
	}
}

// AllDecided reports whether every match in the stage has a winner.
func AllDecided(ms []Match, stage Stage) bool {
	any := false
	for _, m := range ms {
		if m.Stage != stage {
			continue
		}
		any = true
		if !m.Decided() {
			return false
		}
	}
	return any
}

// Remaining counts undecided matches in the stage.
func Remaining(ms []Match, stage Stage) int {
	n := 0
	for _, m := range ms {
		if m.Stage == stage && !m.Decided() {
			n++
		}
	}
	return n
}

func find(ms []Match, stage Stage, round, slot int) int {
	for i, m := range ms {
		if m.Stage == stage && m.Round == round && m.Slot == slot {
			return i
		}
	}
	return -1
}
