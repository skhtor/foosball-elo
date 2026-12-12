package elo

import "testing"

func single(id, a, b, scoreA, scoreB int) Game {
	return Game{ID: id, Participants: []Participant{
		{PlayerID: a, Team: 1, Score: scoreA},
		{PlayerID: b, Team: 2, Score: scoreB},
	}}
}

func doubles(id int, t1 [2]int, t2 [2]int, s1, s2 int) Game {
	return Game{ID: id, Participants: []Participant{
		{PlayerID: t1[0], Team: 1, Score: s1}, {PlayerID: t1[1], Team: 1, Score: s1},
		{PlayerID: t2[0], Team: 2, Score: s2}, {PlayerID: t2[1], Team: 2, Score: s2},
	}}
}

func TestCalculateNewRatings(t *testing.T) {
	tests := []struct {
		name         string
		a, b         float64
		aWon         bool
		wantA, wantB int
	}{
		{"equal, A wins", 1500, 1500, true, 16, -16},
		{"equal, B wins", 1500, 1500, false, -16, 16},
		{"favourite wins", 1700, 1500, true, 8, -8},
		{"upset", 1500, 1700, true, 24, -24},
		{"huge gap favourite wins rounds to zero", 2500, 1500, true, 0, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gotA, gotB := CalculateNewRatings(tt.a, tt.b, tt.aWon)
			if gotA != tt.wantA || gotB != tt.wantB {
				t.Fatalf("got (%d,%d), want (%d,%d)", gotA, gotB, tt.wantA, tt.wantB)
			}
		})
	}
}

func TestReplaySingles(t *testing.T) {
	res := Replay([]Game{single(1, 1, 2, 10, 4)})

	if res.Ratings[1] != 1524 || res.Ratings[2] != 1476 {
		t.Fatalf("ratings = %v", res.Ratings)
	}
	if res.GamesPlayed[1] != 1 || res.GamesPlayed[2] != 1 {
		t.Fatalf("games played = %v", res.GamesPlayed)
	}
	pg := res.PerGame[1]
	if pg[0].RatingBefore != 1500 || pg[0].RatingAfter != 1524 {
		t.Fatalf("player 1 result = %+v", pg[0])
	}
}

func TestReplayDoublesUsesTeamAverage(t *testing.T) {
	// Team 1 averages 1500 (both new). Team 2 is one new player plus one at 1500, so also 1500.
	res := Replay([]Game{doubles(1, [2]int{1, 2}, [2]int{3, 4}, 10, 7)})

	for _, id := range []int{1, 2} {
		if res.Ratings[id] != 1524 {
			t.Fatalf("winner %d rating = %d, want 1524", id, res.Ratings[id])
		}
	}
	for _, id := range []int{3, 4} {
		if res.Ratings[id] != 1476 {
			t.Fatalf("loser %d rating = %d, want 1476", id, res.Ratings[id])
		}
	}
}

func TestReplayOrderMatters(t *testing.T) {
	// 1 beats 2, and 2 beats 3. Who has the higher rating when each game happens depends on order.
	g1 := single(1, 1, 2, 10, 0)
	g2 := single(2, 2, 3, 10, 0)

	a := Replay([]Game{g1, g2})
	b := Replay([]Game{g2, g1})
	if a.Ratings[1] == b.Ratings[1] && a.Ratings[2] == b.Ratings[2] && a.Ratings[3] == b.Ratings[3] {
		t.Fatalf("expected different outcomes for different order, both gave %v", a.Ratings)
	}
}

// Regression: editing a game in the middle must change every later rating.
// The old UpdateGame left players.rating unchanged.
func TestReplayEditInMiddleChangesOutcome(t *testing.T) {
	games := []Game{
		single(1, 1, 2, 10, 0),
		single(2, 1, 3, 10, 0),
		single(3, 2, 3, 10, 0),
	}
	before := Replay(games)

	edited := []Game{
		single(1, 1, 2, 0, 10), // winner flipped
		games[1],
		games[2],
	}
	after := Replay(edited)

	if before.Ratings[1] == after.Ratings[1] {
		t.Fatalf("player 1 rating unchanged after flipping game 1: %d", after.Ratings[1])
	}
	// Later games must be recomputed from the new state, not from stale rating_before.
	if before.PerGame[2][0].RatingBefore == after.PerGame[2][0].RatingBefore {
		t.Fatalf("game 2 rating_before not recomputed: %d", after.PerGame[2][0].RatingBefore)
	}
}

// Regression: removing a game that is not the latest must not erase later games.
// The old DeleteGame reset players to that game's rating_before.
func TestReplayDeleteInMiddleKeepsLaterGames(t *testing.T) {
	g1 := single(1, 1, 2, 10, 0)
	g2 := single(2, 1, 3, 10, 0)
	g3 := single(3, 1, 4, 10, 0)

	without := Replay([]Game{g1, g3})
	full := Replay([]Game{g1, g2, g3})

	// Old behaviour reset player 1 to game 2's rating_before, dropping game 3's effect.
	naive := full.PerGame[2][0].RatingBefore
	if without.Ratings[1] == naive {
		t.Fatalf("replay equals naive revert (%d), game 3 effect lost", naive)
	}
	// Game 3 still counted for player 1 and player 4.
	if without.GamesPlayed[1] != 2 || without.GamesPlayed[4] != 1 {
		t.Fatalf("games played = %v", without.GamesPlayed)
	}
	// Player 3 only played game 2, so after removing it they are untouched (absent).
	if _, ok := without.Ratings[3]; ok {
		t.Fatalf("player 3 should not appear after their only game is removed")
	}
}

func TestReplayTieCountsAsTeam2Win(t *testing.T) {
	res := Replay([]Game{single(1, 1, 2, 5, 5)})
	if res.Ratings[1] != 1476 || res.Ratings[2] != 1524 {
		t.Fatalf("ratings = %v", res.Ratings)
	}
}

func TestReplayGameWithEmptyTeamChangesNothing(t *testing.T) {
	g := Game{ID: 1, Participants: []Participant{{PlayerID: 1, Team: 1, Score: 10}}}
	res := Replay([]Game{g})
	if res.Ratings[1] != 1500 {
		t.Fatalf("rating = %d, want 1500", res.Ratings[1])
	}
	if res.GamesPlayed[1] != 1 {
		t.Fatalf("games played = %d, want 1", res.GamesPlayed[1])
	}
}

func TestReplayEmpty(t *testing.T) {
	res := Replay(nil)
	if len(res.Ratings) != 0 || len(res.PerGame) != 0 {
		t.Fatalf("expected empty result, got %+v", res)
	}
}

func TestReplayIsDeterministic(t *testing.T) {
	games := []Game{
		single(1, 1, 2, 10, 3),
		doubles(2, [2]int{1, 3}, [2]int{2, 4}, 10, 9),
		single(3, 3, 4, 2, 10),
	}
	a := Replay(games)
	b := Replay(games)
	for id, r := range a.Ratings {
		if b.Ratings[id] != r {
			t.Fatalf("non-deterministic rating for %d: %d vs %d", id, r, b.Ratings[id])
		}
	}
}

// warmup gives player id n games against throwaway opponents, alternating
// wins so the rating stays near 1500. Tests read ratings from the replay.
func warmup(id, n, firstGameID int) []Game {
	var gs []Game
	for i := 0; i < n; i++ {
		a, b := 10, 5
		if i%2 == 1 {
			a, b = 5, 10
		}
		gs = append(gs, single(firstGameID+i, id, 1000+firstGameID+i, a, b))
	}
	return gs
}

func TestFirstGameOfNewPlayerMovesBy24(t *testing.T) {
	res := Replay([]Game{single(1, 1, 2, 10, 0)})
	if res.Ratings[1] != 1500+24 || res.Ratings[2] != 1500-24 {
		t.Fatalf("ratings = %v", res.Ratings)
	}
}

func TestProvisionalBoundary(t *testing.T) {
	if KFor(0) != ProvisionalK || KFor(ProvisionalGames-1) != ProvisionalK {
		t.Fatalf("games 1..%d should use ProvisionalK", ProvisionalGames)
	}
	if KFor(ProvisionalGames) != KFactor {
		t.Fatalf("game %d should use KFactor", ProvisionalGames+1)
	}

	// Player 1 plays 10 games (alternating wins, opponents are all new),
	// then an 11th against a fresh opponent. Check the per-game deltas by
	// recomputing from the recorded ratings before each game.
	games := warmup(1, 10, 1)
	games = append(games, single(11, 1, 5000, 10, 0))
	res := Replay(games)

	tenth := res.PerGame[10][0]
	exp10 := ExpectedScore(float64(tenth.RatingBefore), InitialRating)
	// Game 10 (i=9) is a loss for player 1.
	if got, want := tenth.RatingAfter-tenth.RatingBefore, Delta(ProvisionalK, 0, exp10); got != want {
		t.Fatalf("10th game delta = %d, want %d (K=48)", got, want)
	}

	eleventh := res.PerGame[11][0]
	exp11 := ExpectedScore(float64(eleventh.RatingBefore), InitialRating)
	if got, want := eleventh.RatingAfter-eleventh.RatingBefore, Delta(KFactor, 1, exp11); got != want {
		t.Fatalf("11th game delta = %d, want %d (K=32)", got, want)
	}
	// The fresh opponent is on game 1 and uses K=48.
	opp := res.PerGame[11][1]
	if got, want := opp.RatingAfter-opp.RatingBefore, Delta(ProvisionalK, 0, 1-exp11); got != want {
		t.Fatalf("opponent delta = %d, want %d (K=48)", got, want)
	}
}

func TestEleventhGameUsesK32AtEqualRatings(t *testing.T) {
	// Unrated solo games (empty opposing team) count as games played but leave
	// both players at 1500, so the 11th game is exactly 32 * 0.5.
	var games []Game
	for i := 1; i <= 10; i++ {
		games = append(games,
			Game{ID: i, Participants: []Participant{{PlayerID: 1, Team: 1, Score: 10}}},
			Game{ID: 100 + i, Participants: []Participant{{PlayerID: 2, Team: 1, Score: 10}}},
		)
	}
	games = append(games, single(500, 1, 2, 10, 0))
	g := Replay(games).PerGame[500]
	if d := g[0].RatingAfter - g[0].RatingBefore; d != 16 {
		t.Fatalf("11th game winner delta = %d, want 16", d)
	}
	if d := g[1].RatingAfter - g[1].RatingBefore; d != -16 {
		t.Fatalf("11th game loser delta = %d, want -16", d)
	}
}

func TestDoublesTeammatesWithDifferentGameCountsGetDifferentDeltas(t *testing.T) {
	// Player 1 has 10 games, player 2 is new. Both on team 1 vs two new players.
	games := warmup(1, 10, 1)
	games = append(games, doubles(500, [2]int{1, 2}, [2]int{3, 4}, 10, 5))
	res := Replay(games)
	g := res.PerGame[500]
	if g[0].RatingBefore == g[1].RatingBefore {
		t.Fatalf("expected different starting ratings for a useful test")
	}
	team1 := AverageRating([]int{g[0].RatingBefore, g[1].RatingBefore})
	exp := ExpectedScore(team1, InitialRating)
	if got, want := g[0].RatingAfter-g[0].RatingBefore, Delta(KFactor, 1, exp); got != want {
		t.Fatalf("veteran delta = %d, want %d", got, want)
	}
	if got, want := g[1].RatingAfter-g[1].RatingBefore, Delta(ProvisionalK, 1, exp); got != want {
		t.Fatalf("new teammate delta = %d, want %d", got, want)
	}
	if g[0].RatingAfter-g[0].RatingBefore == g[1].RatingAfter-g[1].RatingBefore {
		t.Fatalf("teammates should have different deltas")
	}
}

func TestDoublesTeammatesFirstGameExactNumbers(t *testing.T) {
	// Everyone new at 1500: all four use K=48, expected 0.5.
	res := Replay([]Game{doubles(1, [2]int{1, 2}, [2]int{3, 4}, 10, 5)})
	want := map[int]int{1: 1524, 2: 1524, 3: 1476, 4: 1476}
	for id, r := range want {
		if res.Ratings[id] != r {
			t.Fatalf("player %d = %d, want %d", id, res.Ratings[id], r)
		}
	}
}

func TestEstablishedVersusNewPlayerEachUsesOwnK(t *testing.T) {
	games := warmup(1, 10, 1)
	games = append(games, single(500, 1, 2, 0, 10)) // new player 2 beats veteran 1
	res := Replay(games)
	g := res.PerGame[500]
	exp1 := ExpectedScore(float64(g[0].RatingBefore), float64(g[1].RatingBefore))
	if got, want := g[0].RatingAfter-g[0].RatingBefore, Delta(KFactor, 0, exp1); got != want {
		t.Fatalf("veteran delta = %d, want %d (K=32)", got, want)
	}
	if got, want := g[1].RatingAfter-g[1].RatingBefore, Delta(ProvisionalK, 1, 1-exp1); got != want {
		t.Fatalf("new player delta = %d, want %d (K=48)", got, want)
	}
	// Not zero-sum: the new player gains more than the veteran loses.
	if g[1].RatingAfter-g[1].RatingBefore <= g[0].RatingBefore-g[0].RatingAfter {
		t.Fatalf("expected new player to gain more than veteran lost")
	}
}

func TestEmptyTeamGameCountsTowardsProvisionalGames(t *testing.T) {
	var games []Game
	for i := 1; i <= 10; i++ {
		games = append(games, Game{ID: i, Participants: []Participant{{PlayerID: 1, Team: 1, Score: 10}}})
	}
	games = append(games, single(11, 1, 2, 10, 0))
	res := Replay(games)
	g := res.PerGame[11]
	// Player 1 has 10 prior games (all unrated) so uses K=32; player 2 is new (K=48).
	if d := g[0].RatingAfter - g[0].RatingBefore; d != 16 {
		t.Fatalf("player 1 delta = %d, want 16", d)
	}
	if d := g[1].RatingAfter - g[1].RatingBefore; d != -24 {
		t.Fatalf("player 2 delta = %d, want -24", d)
	}
}
