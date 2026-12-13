package tournament

import (
	"errors"
	"fmt"
	"reflect"
	"testing"
)

// players returns player ids 1..n, best first.
func players(n int) []int {
	out := make([]int, n)
	for i := range out {
		out[i] = i + 1
	}
	return out
}

// playAll gives every unplayed game a result: A wins 10-scoreB.
func playAll(gs []RotatingGame, scoreB int) {
	for i := range gs {
		if !gs[i].Played() {
			gs[i].GameID = 1000 + gs[i].Round*10 + gs[i].Court
			gs[i].ScoreA, gs[i].ScoreB = 10, scoreB
		}
	}
}

// runRounds draws and plays rounds the way the repository does: each draw
// uses the standings after the round before.
func runRounds(roster []int, rounds int) []RotatingGame {
	var all []RotatingGame
	for r := 1; r <= rounds; r++ {
		order := roster
		if r > 1 {
			order = nil
			for _, s := range RotatingStandings(roster, all) {
				order = append(order, s.Player)
			}
		}
		gs, _ := DrawRound(order, all, r)
		for i := range gs {
			gs[i].GameID = r*100 + i + 1
			// A spread of scores so standings move around.
			gs[i].ScoreA, gs[i].ScoreB = 10, (r*3+i*5)%10
		}
		all = append(all, gs...)
	}
	return all
}

func TestDrawRoundFirstRoundBlocksOfFour(t *testing.T) {
	gs, sit := DrawRound(players(8), nil, 1)
	if len(sit) != 0 {
		t.Fatalf("sit out = %v, want none", sit)
	}
	want := []RotatingGame{
		{Round: 1, Court: 0, A: [2]int{1, 4}, B: [2]int{2, 3}},
		{Round: 1, Court: 1, A: [2]int{5, 8}, B: [2]int{6, 7}},
	}
	if !reflect.DeepEqual(gs, want) {
		t.Fatalf("draw = %+v\nwant %+v", gs, want)
	}
}

func TestDrawRoundEveryoneOnceAndRightSitOutCount(t *testing.T) {
	for n := 4; n <= 21; n++ {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			gs, sit := DrawRound(players(n), nil, 1)
			if len(sit) != n%4 {
				t.Fatalf("%d sit out, want %d", len(sit), n%4)
			}
			if len(gs) != n/4 {
				t.Fatalf("%d games, want %d", len(gs), n/4)
			}
			seen := map[int]int{}
			for _, g := range gs {
				for _, p := range g.Players() {
					seen[p]++
				}
			}
			for _, p := range sit {
				seen[p]++
			}
			for _, p := range players(n) {
				if seen[p] != 1 {
					t.Fatalf("player %d appears %d times", p, seen[p])
				}
			}
		})
	}
}

func TestDrawRoundFirstSitOutsAreLowestInOrder(t *testing.T) {
	_, sit := DrawRound(players(6), nil, 1)
	if !reflect.DeepEqual(sit, []int{5, 6}) {
		t.Fatalf("sit out = %v, want [5 6]", sit)
	}
}

func TestDrawRoundSitOutsRotateFairly(t *testing.T) {
	// 5 players: one sits out per round. Over 5 rounds everyone sits out once,
	// and nobody sits out twice before that.
	for _, n := range []int{5, 6, 7, 9, 10, 11} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			roster := players(n)
			all := runRounds(roster, 2*n)
			sits := RotatingSitOuts(roster, all)
			count := map[int]int{}
			for r := 1; r <= 2*n; r++ {
				for _, p := range sits[r] {
					count[p]++
				}
				min, max := 1<<30, 0
				for _, p := range roster {
					if count[p] < min {
						min = count[p]
					}
					if count[p] > max {
						max = count[p]
					}
				}
				if max-min > 1 {
					t.Fatalf("after round %d sit-out counts are uneven: %v", r, count)
				}
			}
		})
	}
}

func TestDrawRoundAvoidsRepeatPartners(t *testing.T) {
	// Same 4 players every round: the 3 rounds must use the 3 different splits,
	// so everyone partners everyone exactly once.
	roster := players(4)
	all := runRounds(roster, 3)
	got := partnerCounts(all)
	for _, a := range roster {
		for _, b := range roster {
			if a < b && got[pairKey(a, b)] != 1 {
				t.Fatalf("%d and %d partnered %d times; partnerships %v", a, b, got[pairKey(a, b)], got)
			}
		}
	}
}

func TestDrawRoundPrefersOneAndFourWhenNoRepeats(t *testing.T) {
	// 1 and 4 have partnered before; 1+3 v 2+4 has no repeat, so it wins.
	prev := []RotatingGame{{Round: 1, A: [2]int{1, 4}, B: [2]int{2, 3}, GameID: 1, ScoreA: 10, ScoreB: 5}}
	gs, _ := DrawRound([]int{1, 2, 3, 4}, prev, 2)
	want := RotatingGame{Round: 2, A: [2]int{1, 3}, B: [2]int{2, 4}}
	if !reflect.DeepEqual(gs[0], want) {
		t.Fatalf("draw = %+v, want %+v", gs[0], want)
	}
}

func TestDrawRoundAllowsRepeatWhenUnavoidable(t *testing.T) {
	// 4 players, round 4: every split repeats once. Falls back to 1+4 v 2+3.
	roster := players(4)
	all := runRounds(roster, 3)
	order := []int{1, 2, 3, 4}
	gs, _ := DrawRound(order, all, 4)
	want := RotatingGame{Round: 4, A: [2]int{1, 4}, B: [2]int{2, 3}}
	if !reflect.DeepEqual(gs[0], want) {
		t.Fatalf("draw = %+v, want %+v", gs[0], want)
	}
}

func TestRotatingStandingsPointsAreGoalsScored(t *testing.T) {
	roster := players(4)
	gs := []RotatingGame{
		{Round: 1, A: [2]int{1, 4}, B: [2]int{2, 3}, GameID: 1, ScoreA: 10, ScoreB: 7},
		{Round: 2, A: [2]int{1, 3}, B: [2]int{2, 4}, GameID: 2, ScoreA: 6, ScoreB: 10},
	}
	st := RotatingStandings(roster, gs)
	got := map[int]PlayerStanding{}
	for _, s := range st {
		got[s.Player] = s
	}
	// 1: 10+6=16 (diff +3-4=-1)  2: 7+10=17 (diff -3+4=+1)  3: 7+6=13  4: 10+10=20
	want := map[int][3]int{1: {16, 17, 1}, 2: {17, 16, 1}, 3: {13, 20, 0}, 4: {20, 13, 2}}
	for p, w := range want {
		s := got[p]
		if s.Points != w[0] || s.Against != w[1] || s.Wins != w[2] || s.Played != 2 {
			t.Fatalf("player %d = %+v, want points/against/wins %v", p, s, w)
		}
	}
	order := []int{st[0].Player, st[1].Player, st[2].Player, st[3].Player}
	if !reflect.DeepEqual(order, []int{4, 2, 1, 3}) {
		t.Fatalf("order = %v, want [4 2 1 3]", order)
	}
}

func TestRotatingStandingsTiebreaks(t *testing.T) {
	roster := players(8)
	gs := []RotatingGame{
		// 1,4 and 5,8 both score 10; 1,4 concede 2, 5,8 concede 5: difference decides.
		{Round: 1, Court: 0, A: [2]int{1, 4}, B: [2]int{2, 3}, GameID: 1, ScoreA: 10, ScoreB: 2},
		{Round: 1, Court: 1, A: [2]int{5, 8}, B: [2]int{6, 7}, GameID: 2, ScoreA: 10, ScoreB: 5},
	}
	st := RotatingStandings(roster, gs)
	if st[0].Player != 1 || st[0].Tiebreak != TiebreakTied || st[1].Player != 4 || st[0].Rank != 1 || st[1].Rank != 1 {
		t.Fatalf("top = %+v %+v, want 1 and 4 tied at rank 1", st[0], st[1])
	}
	if st[2].Player != 5 || st[2].Rank != 3 || st[2].Tiebreak != TiebreakTied {
		t.Fatalf("third = %+v, want player 5 rank 3 (tied with 8)", st[2])
	}
	// 1 is clear of 5 on difference among those on 10 points.
	gs = append(gs, RotatingGame{Round: 2, A: [2]int{1, 3}, B: [2]int{2, 4}, GameID: 3, ScoreA: 10, ScoreB: 9})
	st = RotatingStandings(roster, gs)
	if st[0].Player != 1 || st[0].Tiebreak != "" || st[0].Rank != 1 {
		t.Fatalf("leader = %+v, want player 1 clear on 20 points", st[0])
	}
}

func TestRotatingStandingsWinsBreakEqualPointsAndDifference(t *testing.T) {
	roster := players(4)
	// Player 1: wins 10-9, loses 0-1  => 10 for, 10 against, 1 win
	// Player 3: loses 9-10, wins 1-0  => 10 for, 10 against, 1 win -> tied with 1
	gs := []RotatingGame{
		{Round: 1, A: [2]int{1, 4}, B: [2]int{2, 3}, GameID: 1, ScoreA: 10, ScoreB: 9},
		{Round: 2, A: [2]int{1, 2}, B: [2]int{3, 4}, GameID: 2, ScoreA: 0, ScoreB: 1},
	}
	st := RotatingStandings(roster, gs)
	byP := map[int]PlayerStanding{}
	for _, s := range st {
		byP[s.Player] = s
	}
	if byP[1].Rank != byP[3].Rank || byP[1].Tiebreak != TiebreakTied {
		t.Fatalf("1 = %+v, 3 = %+v; want tied", byP[1], byP[3])
	}
	// Player 4: 10+1=11 for, 9+0=9 against, 2 wins. Player 2: 9+0=9 for. 4 leads clearly.
	if st[0].Player != 4 {
		t.Fatalf("leader = %d, want 4", st[0].Player)
	}
}

func TestRotatingStandingsCountsSitOuts(t *testing.T) {
	roster := players(5)
	gs, sit := DrawRound(roster, nil, 1)
	playAll(gs, 3)
	st := RotatingStandings(roster, gs)
	for _, s := range st {
		wantSat := 0
		if s.Player == sit[0] {
			wantSat = 1
		}
		if s.SatOut != wantSat {
			t.Fatalf("player %d sat out %d, want %d", s.Player, s.SatOut, wantSat)
		}
	}
	if st[len(st)-1].Player != sit[0] || st[len(st)-1].Points != 0 {
		t.Fatalf("last = %+v, want the sit-out on 0 points", st[len(st)-1])
	}
}

func TestRotatingQualifiersAndTieAtTheCut(t *testing.T) {
	st := []PlayerStanding{{Player: 1, Rank: 1}, {Player: 2, Rank: 2}, {Player: 3, Rank: 3}, {Player: 4, Rank: 4}, {Player: 5, Rank: 5}}
	q, err := RotatingQualifiers(st, 4)
	if err != nil || !reflect.DeepEqual(q, []int{1, 2, 3, 4}) {
		t.Fatalf("qualifiers = %v, %v", q, err)
	}
	st[4].Rank = 4
	_, err = RotatingQualifiers(st, 4)
	var tie *RotatingTieError
	if !errors.As(err, &tie) || !reflect.DeepEqual(tie.Players, []int{4, 5}) {
		t.Fatalf("err = %v, want tie between 4 and 5", err)
	}
	if _, err := RotatingQualifiers(st, 8); err == nil {
		t.Fatal("want an error for a final bigger than the field")
	}
	// A tie inside the top 4 is fine: everyone in it qualifies either way.
	st = []PlayerStanding{{Player: 1, Rank: 1}, {Player: 2, Rank: 1}, {Player: 3, Rank: 3}, {Player: 4, Rank: 4}}
	if q, err := RotatingQualifiers(st, 4); err != nil || len(q) != 4 {
		t.Fatalf("qualifiers = %v, %v", q, err)
	}
}

func TestFinalTeamsBlocksOfFour(t *testing.T) {
	got := FinalTeams(players(8))
	want := [][2]int{{1, 4}, {2, 3}, {5, 8}, {6, 7}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("teams = %v, want %v", got, want)
	}
	if got := FinalTeams(players(4)); !reflect.DeepEqual(got, [][2]int{{1, 4}, {2, 3}}) {
		t.Fatalf("top 4 teams = %v", got)
	}
	if got := FinalTeams(players(16)); len(got) != 8 || got[6] != [2]int{13, 16} || got[7] != [2]int{14, 15} {
		t.Fatalf("top 16 teams = %v", got)
	}
}

func TestPairedKnockoutKeepsOrder(t *testing.T) {
	ms := PairedKnockout([]int{11, 12, 13, 14})
	if len(ms) != 3 {
		t.Fatalf("%d matches, want 3", len(ms))
	}
	if ms[0].A != 11 || ms[0].B != 12 || ms[1].A != 13 || ms[1].B != 14 {
		t.Fatalf("round 1 = %+v %+v, want 11v12 and 13v14", ms[0], ms[1])
	}
	ms[0].Winner, ms[1].Winner = 12, 13
	Advance(ms, 0)
	Advance(ms, 1)
	if ms[2].A != 12 || ms[2].B != 13 || Label(ms[2], Rounds(ms)) != "Final" {
		t.Fatalf("final = %+v", ms[2])
	}

	if ms := PairedKnockout([]int{1, 2}); len(ms) != 1 || Label(ms[0], Rounds(ms)) != "Final" {
		t.Fatalf("2 entrants = %+v, want a single final", ms)
	}
	if ms := PairedKnockout(ids(8)); len(ms) != 7 || Label(ms[0], Rounds(ms)) != "Quarterfinal 1" {
		t.Fatalf("8 entrants = %d matches, first %q", len(ms), Label(ms[0], Rounds(ms)))
	}
	if PairedKnockout([]int{1, 2, 3}) != nil {
		t.Fatal("want nil for a non power of two")
	}
}

func TestRoundCompleteAndStarted(t *testing.T) {
	gs, _ := DrawRound(players(8), nil, 1)
	if RoundComplete(gs, 1) || RoundStarted(gs, 1) || RoundComplete(gs, 2) {
		t.Fatal("fresh round should be neither started nor complete")
	}
	gs[0].GameID = 1
	if !RoundStarted(gs, 1) || RoundComplete(gs, 1) {
		t.Fatal("one result: started, not complete")
	}
	playAll(gs, 4)
	if !RoundComplete(gs, 1) || DrawnRounds(gs) != 1 {
		t.Fatal("all results: complete")
	}
}
