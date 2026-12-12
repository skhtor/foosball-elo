package elo

import "math"

const (
	// KFactor is the standard K used once a player has played ProvisionalGames games.
	KFactor = 32
	// ProvisionalK is the higher K used while a player is new, so ratings converge faster.
	ProvisionalK = 48
	// ProvisionalGames is how many games a player plays with ProvisionalK. Games
	// 1..ProvisionalGames use ProvisionalK; game ProvisionalGames+1 onward uses KFactor.
	ProvisionalGames = 10
	InitialRating    = 1500
)

// KFor returns the K-factor for a player who has played gamesBefore games
// before the current one.
func KFor(gamesBefore int) int {
	if gamesBefore < ProvisionalGames {
		return ProvisionalK
	}
	return KFactor
}

// ExpectedScore is the expected score of a team rated a against a team rated b.
func ExpectedScore(a, b float64) float64 {
	return 1.0 / (1.0 + math.Pow(10, (b-a)/400.0))
}

// Delta is one player's rating change: round(k * (actual - expected)).
func Delta(k int, actual, expected float64) int {
	return int(math.Round(float64(k) * (actual - expected)))
}

// CalculateNewRatings returns the rating changes for two teams using the
// standard KFactor for both. Replay does not use it (it applies a per-player K).
func CalculateNewRatings(teamARating, teamBRating float64, teamAWon bool) (deltaA, deltaB int) {
	expectedA := 1.0 / (1.0 + math.Pow(10, (teamBRating-teamARating)/400.0))
	expectedB := 1 - expectedA

	var actualA, actualB float64
	if teamAWon {
		actualA, actualB = 1.0, 0.0
	} else {
		actualA, actualB = 0.0, 1.0
	}

	deltaA = int(math.Round(KFactor * (actualA - expectedA)))
	deltaB = int(math.Round(KFactor * (actualB - expectedB)))
	return
}

func AverageRating(ratings []int) float64 {
	if len(ratings) == 0 {
		return InitialRating
	}
	sum := 0
	for _, r := range ratings {
		sum += r
	}
	return float64(sum) / float64(len(ratings))
}
