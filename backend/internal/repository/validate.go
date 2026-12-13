package repository

import (
	"strings"
	"unicode/utf8"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
)

const maxNameLength = 100

// validateCreateGame checks everything that can be checked without the database.
func validateCreateGame(req models.CreateGameRequest) error {
	var perTeam int
	switch req.GameType {
	case "singles":
		perTeam = 1
	case "doubles":
		perTeam = 2
	default:
		return invalid("game type must be 'singles' or 'doubles'")
	}

	if len(req.Teams) != 2 {
		return invalid("exactly 2 teams are required")
	}

	seen := make(map[int]bool)
	for i, team := range req.Teams {
		if len(team.PlayerIDs) != perTeam {
			return invalid("team %d needs %d player(s) for a %s game", i+1, perTeam, req.GameType)
		}
		for _, id := range team.PlayerIDs {
			if id <= 0 {
				return invalid("invalid player id %d", id)
			}
			if seen[id] {
				return invalid("player %d appears more than once", id)
			}
			seen[id] = true
		}
	}

	_, _, err := requireScores(req.Teams[0].Score, req.Teams[1].Score)
	return err
}

// requireScores checks that both scores were sent, then validates them.
func requireScores(a, b *int) (int, int, error) {
	if a == nil || b == nil {
		return 0, 0, invalid("enter both scores")
	}
	if err := validateScores(*a, *b); err != nil {
		return 0, 0, err
	}
	return *a, *b, nil
}

func validateScores(team1, team2 int) error {
	if team1 < 0 || team2 < 0 {
		return invalid("scores cannot be negative")
	}
	if team1 == team2 {
		return invalid("a game needs a winner; scores cannot be tied")
	}
	return nil
}

// cleanName trims a player name and checks it is usable.
func cleanName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", invalid("name is required")
	}
	if utf8.RuneCountInString(name) > maxNameLength {
		return "", invalid("name must be %d characters or fewer", maxNameLength)
	}
	return name, nil
}
