package repository

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/elo"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
)

// CreateGame records a game and recomputes ratings in one transaction.
func (r *Repository) CreateGame(ctx context.Context, req models.CreateGameRequest) (*models.Game, error) {
	if err := validateCreateGame(req); err != nil {
		return nil, err
	}

	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	if err := LockRatings(ctx, tx); err != nil {
		return nil, err
	}

	var ids []int
	for _, team := range req.Teams {
		ids = append(ids, team.PlayerIDs...)
	}
	if err := checkPlayersAvailable(ctx, tx, ids); err != nil {
		return nil, err
	}

	gameID, err := insertGame(ctx, tx, req.GameType, req.Teams, req.PlayedAt, nil)
	if err != nil {
		return nil, err
	}

	if err := Replay(ctx, tx); err != nil {
		return nil, err
	}

	game, err := getGame(ctx, tx, gameID)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return game, nil
}

// insertGame writes a game and its participants. Team 1 is teams[0]. The
// stored ratings are placeholders until the caller runs Replay.
func insertGame(ctx context.Context, tx pgx.Tx, gameType string, teams []models.CreateGameTeam, playedAt *time.Time, tournamentID *int) (int, error) {
	var gameID int
	err := tx.QueryRow(ctx,
		`INSERT INTO games (game_type, played_at, tournament_id, score_recorded) VALUES ($1, COALESCE($2, NOW()), $3, TRUE) RETURNING id`,
		gameType, playedAt, tournamentID).Scan(&gameID)
	if err != nil {
		return 0, err
	}
	for i, team := range teams {
		for _, playerID := range team.PlayerIDs {
			if _, err := tx.Exec(ctx,
				`INSERT INTO game_participants (game_id, player_id, team, score, rating_before, rating_after)
				 VALUES ($1, $2, $3, $4, $5, $5)`,
				gameID, playerID, i+1, *team.Score, elo.InitialRating); err != nil {
				return 0, err
			}
		}
	}
	return gameID, nil
}

// setGameScores changes both teams' scores on a game and marks the score as
// really entered. Every score correction goes through here.
func setGameScores(ctx context.Context, tx pgx.Tx, gameID, team1Score, team2Score int) (bool, error) {
	tag, err := tx.Exec(ctx,
		`UPDATE game_participants SET score = CASE WHEN team = 1 THEN $2::int ELSE $3::int END WHERE game_id = $1`,
		gameID, team1Score, team2Score)
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() == 0 {
		return false, nil
	}
	if _, err := tx.Exec(ctx, `UPDATE games SET score_recorded = TRUE WHERE id = $1`, gameID); err != nil {
		return false, err
	}
	return true, nil
}

// requireStandaloneGame returns not-found for a missing game, and a conflict
// for a game that belongs to a tournament: those are changed from the
// tournament so the bracket stays consistent.
func requireStandaloneGame(ctx context.Context, tx pgx.Tx, gameID int) error {
	var tournamentID *int
	err := tx.QueryRow(ctx, `SELECT tournament_id FROM games WHERE id = $1`, gameID).Scan(&tournamentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return notFound("game not found")
	}
	if err != nil {
		return err
	}
	if tournamentID != nil {
		return conflict("this game is part of a tournament; change it from the tournament page")
	}
	return nil
}

// checkPlayersAvailable returns an invalid-input error when a player does not
// exist or is archived.
func checkPlayersAvailable(ctx context.Context, tx pgx.Tx, ids []int) error {
	rows, err := tx.Query(ctx, `SELECT id, archived_at IS NOT NULL FROM players WHERE id = ANY($1::int[])`, ids)
	if err != nil {
		return err
	}
	archived := make(map[int]bool)
	for rows.Next() {
		var id int
		var isArchived bool
		if err := rows.Scan(&id, &isArchived); err != nil {
			rows.Close()
			return err
		}
		archived[id] = isArchived
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		isArchived, found := archived[id]
		if !found {
			return invalid("player %d does not exist", id)
		}
		if isArchived {
			return invalid("player %d is archived", id)
		}
	}
	return nil
}

// UpdateGame changes a game's scores and replays all ratings.
func (r *Repository) UpdateGame(ctx context.Context, gameID int, team1Score, team2Score *int) error {
	a, b, err := requireScores(team1Score, team2Score)
	if err != nil {
		return err
	}

	tx, err := r.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if err := LockRatings(ctx, tx); err != nil {
		return err
	}

	if err := requireStandaloneGame(ctx, tx, gameID); err != nil {
		return err
	}
	if _, err := setGameScores(ctx, tx, gameID, a, b); err != nil {
		return err
	}

	if err := Replay(ctx, tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// DeleteGame removes a game and replays all ratings, so later games keep their effect.
func (r *Repository) DeleteGame(ctx context.Context, gameID int) error {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if err := LockRatings(ctx, tx); err != nil {
		return err
	}

	if err := requireStandaloneGame(ctx, tx, gameID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM games WHERE id = $1`, gameID); err != nil {
		return err
	}

	if err := Replay(ctx, tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ListGamesOptions pages through history, newest first. BeforePlayedAt and
// BeforeID together are the cursor: pass the last game of the previous page.
type ListGamesOptions struct {
	Limit          int
	BeforePlayedAt *time.Time
	BeforeID       int
	PlayerID       int // 0 means all players
}

func (r *Repository) ListGames(ctx context.Context, opts ListGamesOptions) ([]models.Game, error) {
	rows, err := r.db.Query(ctx, `
		SELECT g.id
		FROM games g
		WHERE ($1::timestamptz IS NULL OR (g.played_at, g.id) < ($1::timestamptz, $2::int))
		  AND ($3::int = 0 OR EXISTS (
		        SELECT 1 FROM game_participants x WHERE x.game_id = g.id AND x.player_id = $3::int))
		ORDER BY g.played_at DESC, g.id DESC
		LIMIT $4`,
		opts.BeforePlayedAt, opts.BeforeID, opts.PlayerID, opts.Limit)
	if err != nil {
		return nil, err
	}
	ids := make([]int, 0, opts.Limit)
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return []models.Game{}, nil
	}

	return loadGames(ctx, r.db, ids)
}

// querier is satisfied by both pgx.Tx and *pgxpool.Pool.
type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func getGame(ctx context.Context, q querier, id int) (*models.Game, error) {
	games, err := loadGames(ctx, q, []int{id})
	if err != nil {
		return nil, err
	}
	if len(games) == 0 {
		return nil, notFound("game not found")
	}
	return &games[0], nil
}

// loadGames returns the given games, newest first, with their participants.
func loadGames(ctx context.Context, q querier, ids []int) ([]models.Game, error) {
	rows, err := q.Query(ctx, `
		SELECT g.id, g.game_type, g.played_at, g.tournament_id, g.score_recorded, gp.player_id, p.name, gp.team, gp.score, gp.rating_before, gp.rating_after
		FROM games g
		JOIN game_participants gp ON gp.game_id = g.id
		JOIN players p ON p.id = gp.player_id
		WHERE g.id = ANY($1::int[])
		ORDER BY g.played_at DESC, g.id DESC, gp.team, gp.id`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	games := make([]models.Game, 0, len(ids))
	for rows.Next() {
		var id int
		var gameType string
		var playedAt time.Time
		var tournamentID *int
		var scoreRecorded bool
		var gp models.GamePlayer
		if err := rows.Scan(&id, &gameType, &playedAt, &tournamentID, &scoreRecorded, &gp.PlayerID, &gp.PlayerName, &gp.Team, &gp.Score, &gp.RatingBefore, &gp.RatingAfter); err != nil {
			return nil, err
		}
		if len(games) == 0 || games[len(games)-1].ID != id {
			games = append(games, models.Game{ID: id, GameType: gameType, PlayedAt: playedAt, TournamentID: tournamentID, ScoreRecorded: scoreRecorded, Players: []models.GamePlayer{}})
		}
		last := len(games) - 1
		games[last].Players = append(games[last].Players, gp)
	}
	return games, rows.Err()
}
