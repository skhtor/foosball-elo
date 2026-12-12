package tournament

import (
	"errors"
	"fmt"
	"reflect"
	"testing"
)

func ids(n int) []int {
	out := make([]int, n)
	for i := range out {
		out[i] = 100 + i + 1 // entrant ids 101..
	}
	return out
}

// --- round robin ---

func TestRoundRobinEveryPairOnceAndNobodyTwiceInARound(t *testing.T) {
	for n := 2; n <= 12; n++ {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			es := ids(n)
			rounds := RoundRobin(es)

			wantRounds := n - 1
			if n%2 == 1 {
				wantRounds = n
			}
			if len(rounds) != wantRounds {
				t.Fatalf("rounds = %d, want %d", len(rounds), wantRounds)
			}

			seen := map[[2]int]int{}
			for r, pairs := range rounds {
				if len(pairs) != n/2 {
					t.Fatalf("round %d has %d matches, want %d", r+1, len(pairs), n/2)
				}
				inRound := map[int]bool{}
				for _, p := range pairs {
					if p[0] == p[1] || p[0] == 0 || p[1] == 0 {
						t.Fatalf("bad pair %v", p)
					}
					if inRound[p[0]] || inRound[p[1]] {
						t.Fatalf("round %d: entrant plays twice: %v", r+1, pairs)
					}
					inRound[p[0]], inRound[p[1]] = true, true
					key := [2]int{min(p[0], p[1]), max(p[0], p[1])}
					seen[key]++
				}
			}
			if len(seen) != n*(n-1)/2 {
				t.Fatalf("distinct pairs = %d, want %d", len(seen), n*(n-1)/2)
			}
			for k, c := range seen {
				if c != 1 {
					t.Fatalf("pair %v played %d times", k, c)
				}
			}
		})
	}
}

func TestRoundRobinTooFewEntrants(t *testing.T) {
	if RoundRobin(nil) != nil || RoundRobin([]int{1}) != nil {
		t.Fatal("expected no rounds for fewer than 2 entrants")
	}
}

func TestSitsOut(t *testing.T) {
	es := ids(5)
	ms := RoundRobinMatches(es)
	out := SitsOut(es, ms)
	if len(out) != 5 {
		t.Fatalf("rounds with a bye = %d, want 5", len(out))
	}
	sat := map[int]bool{}
	for _, e := range out {
		sat[e] = true
	}
	if len(sat) != 5 {
		t.Fatalf("each entrant should sit out exactly once, got %v", out)
	}
	if len(SitsOut(ids(4), RoundRobinMatches(ids(4)))) != 0 {
		t.Fatal("nobody sits out with an even count")
	}
}

// --- knockout ---

func TestSeedOrder(t *testing.T) {
	if got := seedOrder(8); !reflect.DeepEqual(got, []int{1, 8, 4, 5, 2, 7, 3, 6}) {
		t.Fatalf("seedOrder(8) = %v", got)
	}
	if got := seedOrder(2); !reflect.DeepEqual(got, []int{1, 2}) {
		t.Fatalf("seedOrder(2) = %v", got)
	}
}

func TestKnockoutFullBracket(t *testing.T) {
	es := ids(8)
	ms := Knockout(es)
	if len(ms) != 7 || Rounds(ms) != 3 {
		t.Fatalf("matches = %d rounds = %d, want 7 and 3", len(ms), Rounds(ms))
	}
	first := []([2]int){}
	for _, m := range ms {
		if m.Round == 1 {
			first = append(first, [2]int{m.A, m.B})
			if m.Bye {
				t.Fatal("no byes expected with 8 entrants")
			}
		}
	}
	want := [][2]int{{101, 108}, {104, 105}, {102, 107}, {103, 106}}
	if !reflect.DeepEqual(first, want) {
		t.Fatalf("round 1 = %v, want %v", first, want)
	}
}

func TestKnockoutByesGoToTopSeedsAndAdvance(t *testing.T) {
	ms := Knockout(ids(5)) // size 8: seeds 1, 2, 3 get byes
	byes := 0
	for _, m := range ms {
		if m.Bye {
			byes++
			if m.Winner != m.A || m.B != 0 {
				t.Fatalf("bye not decided: %+v", m)
			}
		}
	}
	if byes != 3 {
		t.Fatalf("byes = %d, want 3", byes)
	}
	sf1 := ms[find(ms, StageKnockout, 2, 0)]
	sf2 := ms[find(ms, StageKnockout, 2, 1)]
	if sf1.A != 101 || sf1.B != 0 {
		t.Fatalf("SF1 = %+v, want seed 1 waiting for 4 v 5", sf1)
	}
	if sf2.A != 102 || sf2.B != 103 {
		t.Fatalf("SF2 = %+v, want seed 2 v seed 3", sf2)
	}
	// Only 4 v 5 and SF2 can be played now.
	got := Playable(ms, StageKnockout)
	if len(got) != 2 || ms[got[0]].Round != 1 || ms[got[1]].Round != 2 {
		t.Fatalf("playable = %v", got)
	}
}

func TestKnockoutTwoEntrants(t *testing.T) {
	ms := Knockout(ids(2))
	if len(ms) != 1 || ms[0].A != 101 || ms[0].B != 102 || ms[0].Bye {
		t.Fatalf("bracket = %+v", ms)
	}
	if Knockout(ids(1)) != nil {
		t.Fatal("one entrant should give no bracket")
	}
}

// play records a result for the match at (round, slot) and advances it.
func play(t *testing.T, ms []Match, round, slot int, winA bool, gameID int) {
	t.Helper()
	i := find(ms, StageKnockout, round, slot)
	if !ms[i].Ready() {
		t.Fatalf("match %d/%d not ready: %+v", round, slot, ms[i])
	}
	ms[i].Winner = ms[i].B
	if winA {
		ms[i].Winner = ms[i].A
	}
	ms[i].GameID = gameID
	Advance(ms, i)
}

func TestAdvanceFillsTheRightSide(t *testing.T) {
	ms := Knockout(ids(4)) // SF1: 101 v 104, SF2: 102 v 103
	play(t, ms, 1, 0, false, 1)
	play(t, ms, 1, 1, true, 2)
	final := ms[find(ms, StageKnockout, 2, 0)]
	if final.A != 104 || final.B != 102 {
		t.Fatalf("final = %+v, want 104 v 102", final)
	}
}

func TestUnwindOnlySlotWhenNextNotPlayed(t *testing.T) {
	ms := Knockout(ids(4))
	play(t, ms, 1, 0, true, 1)
	i := find(ms, StageKnockout, 1, 0)

	cleared := Unwind(ms, i)
	if len(cleared) != 0 {
		t.Fatalf("cleared = %v, want none", cleared)
	}
	if f := ms[find(ms, StageKnockout, 2, 0)]; f.A != 0 {
		t.Fatalf("final A = %d, want cleared", f.A)
	}
	if ms[i].Winner != 101 {
		t.Fatal("Unwind must not change the match itself")
	}
}

func TestUnwindTwoLevels(t *testing.T) {
	ms := Knockout(ids(4))
	play(t, ms, 1, 0, true, 1) // 101 through
	play(t, ms, 1, 1, true, 2) // 102 through
	play(t, ms, 2, 0, false, 3)

	cleared := Unwind(ms, find(ms, StageKnockout, 1, 0))
	fi := find(ms, StageKnockout, 2, 0)
	if !reflect.DeepEqual(cleared, []int{fi}) {
		t.Fatalf("cleared = %v, want final", cleared)
	}
	f := ms[fi]
	if f.A != 0 || f.B != 102 || f.Winner != 0 || f.GameID != 0 {
		t.Fatalf("final after unwind = %+v", f)
	}
}

func TestUnwindThreeLevelsFollowsTheWinner(t *testing.T) {
	ms := Knockout(ids(8))
	for slot := 0; slot < 4; slot++ {
		play(t, ms, 1, slot, true, 10+slot) // 101, 104, 102, 103 through
	}
	play(t, ms, 2, 0, false, 20) // 104 beats 101
	play(t, ms, 2, 1, true, 21)  // 102 beats 103
	play(t, ms, 3, 0, true, 30)  // 104 wins the final

	// QF2 (104 v 105) is corrected: 104 should never have reached the semis.
	cleared := Unwind(ms, find(ms, StageKnockout, 1, 1))
	sf1, final := find(ms, StageKnockout, 2, 0), find(ms, StageKnockout, 3, 0)
	if !reflect.DeepEqual(cleared, []int{sf1, final}) {
		t.Fatalf("cleared = %v, want SF1 then final", cleared)
	}
	if ms[sf1].A != 101 || ms[sf1].B != 0 {
		t.Fatalf("SF1 = %+v, want 101 waiting", ms[sf1])
	}
	if ms[final].A != 0 || ms[final].B != 102 {
		t.Fatalf("final = %+v, want waiting v 102", ms[final])
	}
	// SF2 is untouched.
	if sf2 := ms[find(ms, StageKnockout, 2, 1)]; sf2.Winner != 102 || sf2.GameID != 21 {
		t.Fatalf("SF2 changed: %+v", sf2)
	}
}

func TestUnwindWhenTheWinnerLostLater(t *testing.T) {
	ms := Knockout(ids(4))
	play(t, ms, 1, 0, true, 1)  // 101
	play(t, ms, 1, 1, true, 2)  // 102
	play(t, ms, 2, 0, false, 3) // 102 beats 101 in the final

	cleared := Unwind(ms, find(ms, StageKnockout, 1, 0))
	if len(cleared) != 1 {
		t.Fatalf("cleared = %v, want the final (it was played with the wrong team)", cleared)
	}
}

func TestChampionAndLabels(t *testing.T) {
	ms := Knockout(ids(4))
	if Champion(ms) != 0 {
		t.Fatal("no champion yet")
	}
	play(t, ms, 1, 0, true, 1)
	play(t, ms, 1, 1, true, 2)
	play(t, ms, 2, 0, true, 3)
	if Champion(ms) != 101 {
		t.Fatalf("champion = %d", Champion(ms))
	}

	tests := []struct {
		m      Match
		rounds int
		want   string
	}{
		{Match{Stage: StageKnockout, Round: 4, Slot: 0}, 4, "Final"},
		{Match{Stage: StageKnockout, Round: 3, Slot: 1}, 4, "Semifinal 2"},
		{Match{Stage: StageKnockout, Round: 2, Slot: 0}, 4, "Quarterfinal 1"},
		{Match{Stage: StageKnockout, Round: 1, Slot: 6}, 4, "Round of 16, match 7"},
		{Match{Stage: StageRoundRobin, Round: 2, Slot: 0}, 0, "Round 2, match 1"},
	}
	for _, tt := range tests {
		if got := Label(tt.m, tt.rounds); got != tt.want {
			t.Fatalf("Label(%+v) = %q, want %q", tt.m, got, tt.want)
		}
	}
}

// --- standings ---

func rr(a, b, winner int) Match {
	return Match{Stage: StageRoundRobin, A: a, B: b, Winner: winner, GameID: 1}
}

func scored(a, b, sa, sb int) Match {
	w := a
	if sb > sa {
		w = b
	}
	return Match{Stage: StageRoundRobin, A: a, B: b, Winner: w, GameID: 1, ScoreA: sa, ScoreB: sb, ScoreRecorded: true}
}

func order(st []Standing) []int {
	out := make([]int, len(st))
	for i, s := range st {
		out[i] = s.Entrant
	}
	return out
}

func TestStandingsByWins(t *testing.T) {
	st := Standings([]int{1, 2, 3}, []Match{rr(1, 2, 2), rr(2, 3, 2), rr(1, 3, 1)})
	if !reflect.DeepEqual(order(st), []int{2, 1, 3}) {
		t.Fatalf("order = %v", order(st))
	}
	if st[0].Wins != 2 || st[0].Played != 2 || st[2].Losses != 2 || st[0].Rank != 1 || st[2].Rank != 3 {
		t.Fatalf("rows = %+v", st)
	}
	if st[0].Unscored != 2 {
		t.Fatalf("unscored = %d, want 2", st[0].Unscored)
	}
}

func TestStandingsHeadToHeadBreaksATwoWayTie(t *testing.T) {
	// 1 and 2 both have 2 wins; 2 beat 1.
	ms := []Match{rr(1, 2, 2), rr(1, 3, 1), rr(1, 4, 1), rr(2, 3, 3), rr(2, 4, 2), rr(3, 4, 4)}
	st := Standings([]int{1, 2, 3, 4}, ms)
	if st[0].Entrant != 2 || st[1].Entrant != 1 {
		t.Fatalf("order = %v, want 2 before 1", order(st))
	}
	if st[0].Tiebreak != TiebreakHeadToHead || st[1].Tiebreak != TiebreakHeadToHead {
		t.Fatalf("tiebreaks = %q %q", st[0].Tiebreak, st[1].Tiebreak)
	}
	if st[0].Rank != 1 || st[1].Rank != 2 {
		t.Fatalf("ranks = %d %d", st[0].Rank, st[1].Rank)
	}
}

func TestStandingsThreeWayCycleUsesScoreDifference(t *testing.T) {
	ms := []Match{scored(1, 2, 10, 2), scored(2, 3, 10, 5), scored(3, 1, 10, 9)}
	st := Standings([]int{1, 2, 3}, ms)
	// diffs: 1: +8-1=+7, 2: -8+5=-3, 3: -5+1=-4
	if !reflect.DeepEqual(order(st), []int{1, 2, 3}) {
		t.Fatalf("order = %v", order(st))
	}
	for _, s := range st {
		if s.Tiebreak != TiebreakScoreDifference {
			t.Fatalf("%d tiebreak = %q", s.Entrant, s.Tiebreak)
		}
	}
	if st[0].ScoreDifference() != 7 || st[0].Unscored != 0 {
		t.Fatalf("row = %+v", st[0])
	}
}

func TestStandingsThreeWayCycleWithoutScoresStaysTied(t *testing.T) {
	ms := []Match{rr(1, 2, 1), rr(2, 3, 2), rr(3, 1, 3)}
	st := Standings([]int{1, 2, 3}, ms)
	for _, s := range st {
		if s.Rank != 1 || s.Tiebreak != TiebreakTied {
			t.Fatalf("row = %+v, want shared rank 1 and tied", s)
		}
	}
	// Seed order is kept for display.
	if !reflect.DeepEqual(order(st), []int{1, 2, 3}) {
		t.Fatalf("order = %v", order(st))
	}
}

func TestStandingsBeforeAnyGames(t *testing.T) {
	st := Standings([]int{5, 6, 7}, nil)
	for _, s := range st {
		if s.Rank != 1 || s.Tiebreak != "" {
			t.Fatalf("row = %+v", s)
		}
	}
}

func TestStandingsIgnoresKnockoutMatches(t *testing.T) {
	ko := Match{Stage: StageKnockout, A: 1, B: 2, Winner: 1}
	st := Standings([]int{1, 2}, []Match{ko})
	if st[0].Played != 0 || st[1].Played != 0 {
		t.Fatalf("knockout match counted: %+v", st)
	}
}

func TestQualifiers(t *testing.T) {
	st := Standings([]int{1, 2, 3, 4}, []Match{
		rr(1, 2, 1), rr(1, 3, 1), rr(1, 4, 1), rr(2, 3, 2), rr(2, 4, 2), rr(3, 4, 3),
	})
	got, err := Qualifiers(st, 2)
	if err != nil || !reflect.DeepEqual(got, []int{1, 2}) {
		t.Fatalf("qualifiers = %v err %v", got, err)
	}
	if got, err := Qualifiers(st, 10); err != nil || len(got) != 4 {
		t.Fatalf("all qualify: %v err %v", got, err)
	}
}

func TestQualifiersTieAcrossTheCut(t *testing.T) {
	st := Standings([]int{1, 2, 3}, []Match{rr(1, 2, 1), rr(2, 3, 2), rr(3, 1, 3)})
	_, err := Qualifiers(st, 2)
	var tie *TieError
	if !errors.As(err, &tie) || len(tie.Entrants) != 3 {
		t.Fatalf("err = %v, want a tie of 3", err)
	}
	// A tie entirely inside the qualifiers is fine.
	if got, err := Qualifiers(st, 3); err != nil || len(got) != 3 {
		t.Fatalf("all three qualify: %v err %v", got, err)
	}
}

// --- helpers ---

func TestAllDecidedAndRemaining(t *testing.T) {
	ms := RoundRobinMatches(ids(3))
	if AllDecided(ms, StageRoundRobin) || Remaining(ms, StageRoundRobin) != 3 {
		t.Fatal("nothing decided yet")
	}
	for i := range ms {
		ms[i].Winner = ms[i].A
	}
	if !AllDecided(ms, StageRoundRobin) || Remaining(ms, StageRoundRobin) != 0 {
		t.Fatal("all decided")
	}
	if AllDecided(ms, StageKnockout) {
		t.Fatal("no knockout matches, so not decided")
	}
}

func TestFormat(t *testing.T) {
	if !FormatRoundRobinKnockout.Valid() || Format("swiss").Valid() {
		t.Fatal("Valid")
	}
	if FormatKnockout.FirstStage() != StageKnockout || FormatRoundRobinKnockout.FirstStage() != StageRoundRobin {
		t.Fatal("FirstStage")
	}
	if FormatKnockout.HasRoundRobin() || !FormatRoundRobin.HasRoundRobin() {
		t.Fatal("HasRoundRobin")
	}
}
