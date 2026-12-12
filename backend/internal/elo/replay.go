package elo

// Replay recomputes every rating from scratch by applying games in order.
//
//	ordered games --> Replay --> per-game before/after + final rating and game count
//
// Ratings are a pure function of the ordered game list, so editing or deleting
// any game and replaying always yields a consistent result.

// Participant is one player's side of a recorded game.
type Participant struct {
	PlayerID int
	Team     int // 1 or 2
	Score    int
}

// Game is one recorded game with its participants. Callers pass games already
// sorted by (played_at, id).
type Game struct {
	ID           int
	Participants []Participant
}

// ParticipantResult is the rating movement for one participant in one game.
type ParticipantResult struct {
	PlayerID     int
	RatingBefore int
	RatingAfter  int
}

// Result is the full output of a replay.
type Result struct {
	// PerGame maps a game ID to its participants' results, in the same order
	// as the input participants.
	PerGame     map[int][]ParticipantResult
	Ratings     map[int]int // final rating per player seen in any game
	GamesPlayed map[int]int // games per player seen in any game
}

// Replay applies games in the order given, starting every player at InitialRating.
//
// Team 1 is treated as the winner only when its score is strictly higher than
// team 2's. This matches the original CreateGame behaviour, so a tied legacy
// game counts as a team 2 win. New writes reject ties before reaching here.
// A game where either team has no participants changes no ratings.
//
// Each player's change uses their own K (see KFor), based on how many games
// they played before this one: delta_i = round(K_i * (actual - expected)).
// Expected score still comes from the team average ratings. Teammates with
// different game counts therefore get different changes, and a game is no
// longer exactly zero-sum when a player on provisional K is involved. This is
// intended: new players move faster while established players move as before.
//
// A game with an empty team changes no ratings but still counts towards each
// participant's games played, and so towards their provisional games. This
// matches GamesPlayed, the number shown to users.
func Replay(games []Game) Result {
	res := Result{
		PerGame:     make(map[int][]ParticipantResult, len(games)),
		Ratings:     make(map[int]int),
		GamesPlayed: make(map[int]int),
	}

	current := func(id int) int {
		if r, ok := res.Ratings[id]; ok {
			return r
		}
		return InitialRating
	}

	for _, g := range games {
		var team1, team2 []int
		var score1, score2 int
		for _, p := range g.Participants {
			r := current(p.PlayerID)
			if p.Team == 1 {
				team1 = append(team1, r)
				score1 = p.Score
			} else {
				team2 = append(team2, r)
				score2 = p.Score
			}
		}

		var actual1, actual2, expected1, expected2 float64
		rated := len(team1) > 0 && len(team2) > 0
		if rated {
			expected1 = ExpectedScore(AverageRating(team1), AverageRating(team2))
			expected2 = 1 - expected1
			if score1 > score2 {
				actual1 = 1
			} else {
				actual2 = 1
			}
		}

		out := make([]ParticipantResult, 0, len(g.Participants))
		for _, p := range g.Participants {
			before := current(p.PlayerID)
			delta := 0
			if rated {
				k := KFor(res.GamesPlayed[p.PlayerID])
				if p.Team == 1 {
					delta = Delta(k, actual1, expected1)
				} else {
					delta = Delta(k, actual2, expected2)
				}
			}
			after := before + delta
			out = append(out, ParticipantResult{PlayerID: p.PlayerID, RatingBefore: before, RatingAfter: after})
			res.Ratings[p.PlayerID] = after
			res.GamesPlayed[p.PlayerID]++
		}
		res.PerGame[g.ID] = out
	}

	return res
}
