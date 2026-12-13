package models

import "time"

type CreateTournamentRequest struct {
	Name     string `json:"name"`
	GameType string `json:"game_type"` // singles or doubles; rotating_partners is always doubles
	Format   string `json:"format"`    // knockout, round_robin, round_robin_knockout or rotating_partners
	// AdvanceCount is how many go through to the knockout. Required for
	// round_robin_knockout. For rotating_partners it is the optional final
	// (4, 8 or 16 players); leave it out for no final. Ignored otherwise.
	AdvanceCount *int `json:"advance_count"`
	// Teams lists player IDs per entrant: one each for singles, two for doubles.
	// For round robin formats the order is the seeding; knockout seeds by rating.
	// Not used by rotating_partners.
	Teams [][]int `json:"teams"`
	// Players and Rounds are for rotating_partners only: everyone taking part
	// (seeded by rating) and the planned number of rounds (1 to 15).
	Players []int `json:"players"`
	Rounds  *int  `json:"rounds"`
	// GameMinutes is the optional time limit per game, 1 to 60. Any format.
	GameMinutes *int `json:"game_minutes"`
}

// SetGameMinutesRequest changes or removes (null) the time limit per game.
type SetGameMinutesRequest struct {
	Minutes *int `json:"minutes"`
}

// ClockRequest controls a game's clock: start, pause, resume or reset.
type ClockRequest struct {
	Action string `json:"action"`
}

// LiveScoreRequest adds 1 to (delta 1) or takes 1 from (delta -1) a team's
// running tally. Team is "a" or "b". The tally never goes below 0.
type LiveScoreRequest struct {
	Team  string `json:"team"`
	Delta int    `json:"delta"`
}

// MatchClock is a game's clock. ElapsedMS is the playing time (pauses left
// out) at the detail's server_time; while Running, it keeps growing.
type MatchClock struct {
	StartedAt time.Time  `json:"started_at"`
	PausedAt  *time.Time `json:"paused_at"`
	PausedMS  int64      `json:"paused_ms"`
	ElapsedMS int64      `json:"elapsed_ms"`
	Running   bool       `json:"running"`
}

// RotatingResultRequest records or corrects a rotating partners game. Both
// scores are required, because standings are goals scored.
type RotatingResultRequest struct {
	ScoreA *int `json:"score_a"`
	ScoreB *int `json:"score_b"`
}

// SetRoundsRequest changes how many rounds a rotating partners event plays.
type SetRoundsRequest struct {
	Rounds int `json:"rounds"`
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
	// ChampionPlayerID is set when a rotating partners event without a final
	// has a single leader at the end.
	ChampionPlayerID *int `json:"champion_player_id"`
	// Rounds is the planned number of rounds (rotating_partners only).
	Rounds *int `json:"rounds"`
	// GameMinutes is the time limit per game, or null for none.
	GameMinutes *int `json:"game_minutes"`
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

	// Rotating partners only; empty for other formats.
	Players         []RosterPlayer   `json:"players"`
	RotatingMatches []RotatingMatch  `json:"rotating_matches"`
	PlayerStandings []PlayerStanding `json:"player_standings"`
	RotatingSitsOut []RotatingSitOut `json:"rotating_sits_out"`
	// CurrentRound is the latest round drawn so far.
	CurrentRound int `json:"current_round"`
	// NextRotatingMatchIDs are the current round's games still to play.
	NextRotatingMatchIDs []int `json:"next_rotating_match_ids"`
	// FinalPreview is set for rotating events with a final, before it starts.
	FinalPreview *FinalPreview `json:"final_preview"`

	// ServerTime is when this detail was built. Clients compare it with their
	// own clock to show game clocks in step with everyone else.
	ServerTime time.Time `json:"server_time"`
}

type RosterPlayer struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	Seed int    `json:"seed"`
}

// RotatingMatch is one 2v2 game in a rotating partners round.
type RotatingMatch struct {
	ID       int             `json:"id"`
	Round    int             `json:"round"`
	Court    int             `json:"court"`
	Label    string          `json:"label"` // "Round 2, table 1"
	TeamA    []EntrantPlayer `json:"team_a"`
	TeamB    []EntrantPlayer `json:"team_b"`
	GameID   *int            `json:"game_id"`
	ScoreA   *int            `json:"score_a"`
	ScoreB   *int            `json:"score_b"`
	PlayedAt *time.Time      `json:"played_at"`
	// Clock and live score, as for TournamentMatch.
	Clock      *MatchClock `json:"clock"`
	LiveScoreA int         `json:"live_score_a"`
	LiveScoreB int         `json:"live_score_b"`
}

// PlayerStanding is one row of the rotating partners table, best first.
type PlayerStanding struct {
	PlayerID        int    `json:"player_id"`
	Name            string `json:"name"`
	Rank            int    `json:"rank"`
	Played          int    `json:"played"`
	SatOut          int    `json:"sat_out"`
	Wins            int    `json:"wins"`
	Losses          int    `json:"losses"`
	Points          int    `json:"points"` // goals scored by the player's teams
	PointsAgainst   int    `json:"points_against"`
	PointDifference int    `json:"point_difference"`
	Tiebreak        string `json:"tiebreak"` // "", score_difference, wins, tied
	Qualifies       bool   `json:"qualifies"`
}

type RotatingSitOut struct {
	Round     int   `json:"round"`
	PlayerIDs []int `json:"player_ids"`
}

// FinalPreview shows who makes the final and its first games, before the
// organizer starts it. Teams are paired in blocks of 4: 1st+4th v 2nd+3rd,
// 5th+8th v 6th+7th, and so on.
type FinalPreview struct {
	Ready      bool           `json:"ready"`
	Blocked    string         `json:"blocked,omitempty"`
	Tied       []int          `json:"tied_player_ids,omitempty"`
	Qualifiers []int          `json:"qualifier_player_ids,omitempty"`
	Matches    []FinalPairing `json:"matches,omitempty"`
}

type FinalPairing struct {
	TeamA []EntrantPlayer `json:"team_a"`
	TeamB []EntrantPlayer `json:"team_b"`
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
	// Clock is set once the game's clock has been started. LiveScoreA and
	// LiveScoreB are the running tally. Both reset when a result is entered.
	Clock      *MatchClock `json:"clock"`
	LiveScoreA int         `json:"live_score_a"`
	LiveScoreB int         `json:"live_score_b"`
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
