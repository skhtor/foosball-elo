package repository

import (
	"errors"
	"strings"
	"testing"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
)

func team(score int, ids ...int) models.CreateGameTeam {
	return models.CreateGameTeam{PlayerIDs: ids, Score: &score}
}

func TestValidateCreateGame(t *testing.T) {
	tests := []struct {
		name    string
		req     models.CreateGameRequest
		wantErr bool
	}{
		{"valid singles", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10, 1), team(3, 2)}}, false},
		{"valid doubles", models.CreateGameRequest{GameType: "doubles", Teams: []models.CreateGameTeam{team(10, 1, 2), team(3, 3, 4)}}, false},
		{"zero score is fine", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10, 1), team(0, 2)}}, false},
		{"unknown type", models.CreateGameRequest{GameType: "x", Teams: []models.CreateGameTeam{team(10, 1), team(3, 2)}}, true},
		{"three teams", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10, 1), team(3, 2), team(1, 3)}}, true},
		{"no teams", models.CreateGameRequest{GameType: "singles"}, true},
		{"empty team", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10), team(3, 2)}}, true},
		{"too few for doubles", models.CreateGameRequest{GameType: "doubles", Teams: []models.CreateGameTeam{team(10, 1), team(3, 2, 3)}}, true},
		{"too many for singles", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10, 1, 2), team(3, 3)}}, true},
		{"duplicate in team", models.CreateGameRequest{GameType: "doubles", Teams: []models.CreateGameTeam{team(10, 1, 1), team(3, 3, 4)}}, true},
		{"duplicate across teams", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10, 1), team(3, 1)}}, true},
		{"non-positive id", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10, 0), team(3, 2)}}, true},
		{"tie", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(5, 1), team(5, 2)}}, true},
		{"negative score", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{team(10, 1), team(-1, 2)}}, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := validateCreateGame(tt.req)
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if err != nil && !errors.Is(err, ErrInvalid) {
				t.Fatalf("err = %v, want ErrInvalid", err)
			}
		})
	}
}

func TestCleanName(t *testing.T) {
	if got, err := cleanName("  Sam  "); err != nil || got != "Sam" {
		t.Fatalf("got (%q, %v)", got, err)
	}
	if _, err := cleanName(" \t "); !errors.Is(err, ErrInvalid) {
		t.Fatalf("blank err = %v", err)
	}
	if _, err := cleanName(strings.Repeat("é", maxNameLength+1)); !errors.Is(err, ErrInvalid) {
		t.Fatalf("long err = %v", err)
	}
	if _, err := cleanName(strings.Repeat("é", maxNameLength)); err != nil {
		t.Fatalf("exactly max length should pass, got %v", err)
	}
}

func TestRequireScores(t *testing.T) {
	n := func(v int) *int { return &v }
	tests := []struct {
		name    string
		a, b    *int
		wantErr string
	}{
		{"nil a", nil, n(3), "enter both scores"},
		{"nil b", n(3), nil, "enter both scores"},
		{"both nil", nil, nil, "enter both scores"},
		{"tie", n(5), n(5), "cannot be tied"},
		{"negative", n(-1), n(5), "cannot be negative"},
		{"ok", n(10), n(0), ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			a, b, err := requireScores(tt.a, tt.b)
			if tt.wantErr == "" {
				if err != nil || a != *tt.a || b != *tt.b {
					t.Fatalf("got %d, %d, %v", a, b, err)
				}
				return
			}
			if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("err = %v, want ErrInvalid containing %q", err, tt.wantErr)
			}
		})
	}
}

func TestCreateGameRequiresBothScores(t *testing.T) {
	ten := 10
	req := models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{
		{PlayerIDs: []int{1}, Score: &ten}, {PlayerIDs: []int{2}},
	}}
	err := validateCreateGame(req)
	if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "enter both scores") {
		t.Fatalf("err = %v", err)
	}
}
