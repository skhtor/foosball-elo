package tournament

import "testing"

// bracket8 is an 8-entrant knockout with a match for 3rd place.
func bracket8() []Match {
	ms := AddThirdPlace(Knockout(ids(8)))
	for i := range ms {
		ms[i].ID = i + 1
	}
	return ms
}

func idx(t *testing.T, ms []Match, label string) int {
	t.Helper()
	r := Rounds(ms)
	for i, m := range ms {
		if Label(m, r) == label {
			return i
		}
	}
	t.Fatalf("no match %q", label)
	return -1
}

func win(ms []Match, i int, aWins bool) {
	ms[i].Winner = ms[i].B
	if aWins {
		ms[i].Winner = ms[i].A
	}
	ms[i].GameID = 900 + i
	Advance(ms, i)
}

func TestAddThirdPlaceOnlyWithSemifinals(t *testing.T) {
	if ms := AddThirdPlace(Knockout(ids(2))); len(ms) != 1 {
		t.Fatalf("2 entrants: %d matches, want just the final", len(ms))
	}
	ms := AddThirdPlace(Knockout(ids(4)))
	if len(ms) != 4 || Label(ms[3], Rounds(ms)) != "Match for 3rd place" || !IsThirdPlace(ms[3], Rounds(ms)) {
		t.Fatalf("4 entrants = %+v", ms)
	}
	if again := AddThirdPlace(ms); len(again) != 4 {
		t.Fatal("adding twice should do nothing")
	}
	// Rounds and the final are unchanged by the extra match.
	if Rounds(ms) != 2 || Label(ms[2], 2) != "Final" {
		t.Fatalf("rounds %d, final label %q", Rounds(ms), Label(ms[2], 2))
	}
}

func TestSemifinalLosersPlayForThird(t *testing.T) {
	ms := bracket8()
	for _, l := range []string{"Quarterfinal 1", "Quarterfinal 2", "Quarterfinal 3", "Quarterfinal 4"} {
		win(ms, idx(t, ms, l), true)
	}
	sf1, sf2, third, final := idx(t, ms, "Semifinal 1"), idx(t, ms, "Semifinal 2"), idx(t, ms, "Match for 3rd place"), idx(t, ms, "Final")
	win(ms, sf1, true) // A wins: B goes to 3rd place side A
	if ms[third].A != ms[sf1].B || ms[third].B != 0 || ms[third].Ready() {
		t.Fatalf("after SF1: third = %+v", ms[third])
	}
	win(ms, sf2, false) // B wins: A goes to 3rd place side B
	if ms[third].B != ms[sf2].A || !ms[third].Ready() {
		t.Fatalf("after SF2: third = %+v", ms[third])
	}
	if ms[final].A != ms[sf1].A || ms[final].B != ms[sf2].B {
		t.Fatalf("final = %+v", ms[final])
	}
	if got := Playable(ms, StageKnockout); len(got) != 2 {
		t.Fatalf("playable = %v, want final and 3rd place", got)
	}
	win(ms, third, true)
	win(ms, final, false)
	if ThirdPlace(ms) != ms[sf1].B || Champion(ms) != ms[sf2].B || !AllDecided(ms, StageKnockout) {
		t.Fatalf("third %d champion %d", ThirdPlace(ms), Champion(ms))
	}
}

func TestChangingSemifinalWinnerClearsThirdPlace(t *testing.T) {
	ms := bracket8()
	for _, l := range []string{"Quarterfinal 1", "Quarterfinal 2", "Quarterfinal 3", "Quarterfinal 4"} {
		win(ms, idx(t, ms, l), true)
	}
	sf1, sf2, third := idx(t, ms, "Semifinal 1"), idx(t, ms, "Semifinal 2"), idx(t, ms, "Match for 3rd place")
	win(ms, sf1, true)
	win(ms, sf2, true)
	win(ms, third, true)

	oldLoser := ms[sf1].B
	cleared := Unwind(ms, sf1)
	if ms[third].A != 0 || ms[third].Winner != 0 {
		t.Fatalf("third after unwind = %+v", ms[third])
	}
	if !containsIdx(cleared, third) {
		t.Fatalf("cleared = %v, want the 3rd place match", cleared)
	}
	// New winner: the old winner is now the loser and drops to 3rd place.
	ms[sf1].Winner = oldLoser
	Advance(ms, sf1)
	if ms[third].A != ms[sf1].A {
		t.Fatalf("third side A = %d, want %d", ms[third].A, ms[sf1].A)
	}
}

func TestQuarterfinalChangeReachesThirdPlace(t *testing.T) {
	// QF1's winner loses SF1 and plays (and wins) the 3rd place match. Then
	// QF1's result changes: SF1 and the 3rd place match both get cleared.
	ms := bracket8()
	for _, l := range []string{"Quarterfinal 1", "Quarterfinal 2", "Quarterfinal 3", "Quarterfinal 4"} {
		win(ms, idx(t, ms, l), true)
	}
	qf1, sf1, sf2, third := idx(t, ms, "Quarterfinal 1"), idx(t, ms, "Semifinal 1"), idx(t, ms, "Semifinal 2"), idx(t, ms, "Match for 3rd place")
	qf1Winner := ms[qf1].Winner
	win(ms, sf1, ms[sf1].B == qf1Winner) // QF1's winner (side A of SF1) loses
	if ms[third].A != qf1Winner {
		t.Fatalf("third side A = %d, want QF1 winner %d", ms[third].A, qf1Winner)
	}
	win(ms, sf2, true)
	win(ms, third, true)

	cleared := Unwind(ms, qf1)
	if !containsIdx(cleared, sf1) || !containsIdx(cleared, third) {
		t.Fatalf("cleared = %v, want SF1 and 3rd place", cleared)
	}
	if ms[third].A != 0 || ms[third].Winner != 0 || ms[third].B != ms[sf2].B {
		t.Fatalf("third = %+v; SF2's loser should stay", ms[third])
	}
}

func TestPairedKnockoutThirdPlace(t *testing.T) {
	ms := AddThirdPlace(PairedKnockout([]int{1, 2, 3, 4}))
	ms[0].Winner, ms[1].Winner = 2, 3
	Advance(ms, 0)
	Advance(ms, 1)
	third := ms[3]
	if third.A != 1 || third.B != 4 {
		t.Fatalf("third = %+v, want 1 v 4", third)
	}
}

func containsIdx(xs []int, x int) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}
