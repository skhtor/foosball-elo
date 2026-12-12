package models

import "time"

type CreateTournamentRequest struct {
	Name     string `json:"name"`
	GameType string `json:"game_type"` // singles or doubles
	Format   string `json:"format"`    // knockout, round_robin or round_robin_knockout
	// AdvanceCount is how many go from the round robin to the knockout.
	// Required for round_robin_knockout, ignored otherwise.
	AdvanceCount *int `json:"advance_count"`
	// Teams lists player IDs per entrant: one each for singles, two for doubles.
	// For round robin formats the order is the seeding; knockout seeds by rating.
	Teams [][]int `json:"teams"`
}

// MatchResultRequest records or corrects a result. Scores are optional; send
// both or neither. With neither, the game is stored as 10-0 to the winner.
type MatchResultRequest struct {
	WinnerEntrantID int  `json:"winner_entrant_id"`
	ScoreA          *int `json:"score_a"`
	ScoreB          *int `json:"score_b"`
}

type Tournament struct {
	ID                int       `json:"id"`
	Name              string    `json:"name"`
	GameType          string    `json:"game_type"`
	Format            string    `json:"format"`
	AdvanceCount      *int      `json:"advance_count"`
	Stage             string    `json:"stage"`
	Version           int       `json:"version"`
	CreatedAt         time.Time `json:"created_at"`
	EntrantCount      int       `json:"entrant_count"`
	Finished          bool      `json:"finished"`
	ChampionEntrantID *int      `json:"champion_entrant_id"`
	ChampionName      string    `json:"champion_name"`
	// ArchivedAt is set when the tournament is archived: hidden from the main
	// list and read-only, with its games still counting towards ratings.
	ArchivedAt *time.Time `json:"archived_at"`
}

type TournamentDetail struct {
	Tournament
	Entrants []TournamentEntrant `json:"entrants"`
	Matches  []TournamentMatch   `json:"matches"`
	// Standings is the round robin table, best first. Empty for knockout-only events.
	Standings []TournamentStanding `json:"standings"`
	// NextMatchIDs are the matches that can be played now, in order.
	NextMatchIDs []int `json:"next_match_ids"`
	// SitsOut lists who has no round robin match in a round (odd entrant counts).
	SitsOut []RoundSitOut `json:"sits_out"`
	// KnockoutPreview is set once a round_robin_knockout event's round robin is complete.
	KnockoutPreview *KnockoutPreview `json:"knockout_preview"`
}

type TournamentEntrant struct {
	ID      int             `json:"id"`
	Seed    int             `json:"seed"`
	Name    string          `json:"name"` // "Alice" or "Alice + Bob"
	Players []EntrantPlayer `json:"players"`
}

type EntrantPlayer struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

type TournamentMatch struct {
	ID            int        `json:"id"`
	Stage         string     `json:"stage"`
	Round         int        `json:"round"`
	Slot          int        `json:"slot"`
	Label         string     `json:"label"`
	EntrantA      *int       `json:"entrant_a"`
	EntrantB      *int       `json:"entrant_b"`
	Winner        *int       `json:"winner"`
	Bye           bool       `json:"bye"`
	GameID        *int       `json:"game_id"`
	ScoreA        *int       `json:"score_a"`
	ScoreB        *int       `json:"score_b"`
	ScoreRecorded bool       `json:"score_recorded"`
	PlayedAt      *time.Time `json:"played_at"`
}

type TournamentStanding struct {
	EntrantID       int    `json:"entrant_id"`
	Rank            int    `json:"rank"`
	Played          int    `json:"played"`
	Wins            int    `json:"wins"`
	Losses          int    `json:"losses"`
	ScoreFor        int    `json:"score_for"`
	ScoreAgainst    int    `json:"score_against"`
	ScoreDifference int    `json:"score_difference"`
	Unscored        int    `json:"unscored"`
	Tiebreak        string `json:"tiebreak"` // "", head_to_head, score_difference, tied
	Qualifies       bool   `json:"qualifies"`
}

type RoundSitOut struct {
	Round     int `json:"round"`
	EntrantID int `json:"entrant_id"`
}

// KnockoutPreview shows who goes through and the first knockout pairings
// before the organizer starts the knockout.
type KnockoutPreview struct {
	Ready      bool      `json:"ready"`
	Blocked    string    `json:"blocked,omitempty"`
	Tied       []int     `json:"tied_entrant_ids,omitempty"`
	Qualifiers []int     `json:"qualifier_entrant_ids,omitempty"`
	Pairings   []Pairing `json:"pairings,omitempty"`
}

type Pairing struct {
	EntrantA *int `json:"entrant_a"`
	EntrantB *int `json:"entrant_b"` // nil is a bye
}

// ResultChange reports what a correction or undo did, or would do.
type ResultChange struct {
	Applied bool `json:"applied"`
	// Undone lists later matches that were (or would be) cleared because they
	// were played with the wrong team.
	Undone     []UndoneMatch     `json:"undone"`
	Tournament *TournamentDetail `json:"tournament,omitempty"`
}

type UndoneMatch struct {
	MatchID  int    `json:"match_id"`
	Label    string `json:"label"`
	EntrantA *int   `json:"entrant_a"`
	EntrantB *int   `json:"entrant_b"`
	Winner   *int   `json:"winner"`
}
