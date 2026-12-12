package repository

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/sassoonkuyumcian/foosball-elo/internal/elo"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
)

func (r *Repository) CreatePlayer(ctx context.Context, name string) (*models.Player, error) {
	name, err := cleanName(name)
	if err != nil {
		return nil, err
	}

	var player models.Player
	err = r.db.QueryRow(ctx,
		`INSERT INTO players (name, rating) VALUES ($1, $2)
		 RETURNING id, name, rating, games_played, created_at, archived_at`,
		name, elo.InitialRating,
	).Scan(&player.ID, &player.Name, &player.Rating, &player.GamesPlayed, &player.CreatedAt, &player.ArchivedAt)
	if err != nil {
		return nil, err
	}
	return &player, nil
}

// ListPlayers returns players with their win/loss record, best rating first.
// Wins and losses come from game scores (see the participant_results view), so
// wins + losses always equals games played.
func (r *Repository) ListPlayers(ctx context.Context, includeArchived bool) ([]models.LeaderboardEntry, error) {
	rows, err := r.db.Query(ctx, `
		SELECT p.id, p.name, p.rating, p.games_played, p.created_at, p.archived_at,
		       COUNT(*) FILTER (WHERE pr.won) AS wins,
		       COUNT(*) FILTER (WHERE pr.id IS NOT NULL AND NOT pr.won) AS losses
		FROM players p
		LEFT JOIN participant_results pr ON pr.player_id = p.id
		WHERE $1 OR p.archived_at IS NULL
		GROUP BY p.id
		ORDER BY p.rating DESC, p.name`, includeArchived)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	entries := []models.LeaderboardEntry{}
	for rows.Next() {
		var e models.LeaderboardEntry
		if err := rows.Scan(&e.ID, &e.Name, &e.Rating, &e.GamesPlayed, &e.CreatedAt, &e.ArchivedAt, &e.Wins, &e.Losses); err != nil {
			return nil, err
		}
		entries = append(entries, e)
	}
	return entries, rows.Err()
}

// GetLeaderboard is the ranked list of active players.
func (r *Repository) GetLeaderboard(ctx context.Context) ([]models.LeaderboardEntry, error) {
	return r.ListPlayers(ctx, false)
}

func (r *Repository) GetPlayerByID(ctx context.Context, playerID int) (*models.Player, error) {
	var player models.Player
	err := r.db.QueryRow(ctx,
		`SELECT id, name, rating, games_played, created_at, archived_at FROM players WHERE id = $1`, playerID).
		Scan(&player.ID, &player.Name, &player.Rating, &player.GamesPlayed, &player.CreatedAt, &player.ArchivedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("player not found")
	}
	if err != nil {
		return nil, err
	}
	return &player, nil
}

func (r *Repository) UpdatePlayer(ctx context.Context, playerID int, name string) error {
	name, err := cleanName(name)
	if err != nil {
		return err
	}
	tag, err := r.db.Exec(ctx, `UPDATE players SET name = $1 WHERE id = $2`, name, playerID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return notFound("player not found")
	}
	return nil
}

// SetArchived hides a player from pickers and the leaderboard without touching
// their games, so replayed ratings stay correct.
func (r *Repository) SetArchived(ctx context.Context, playerID int, archived bool) error {
	var tag pgconn.CommandTag
	var err error
	if archived {
		tag, err = r.db.Exec(ctx, `UPDATE players SET archived_at = COALESCE(archived_at, NOW()) WHERE id = $1`, playerID)
	} else {
		tag, err = r.db.Exec(ctx, `UPDATE players SET archived_at = NULL WHERE id = $1`, playerID)
	}
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return notFound("player not found")
	}
	return nil
}

// DeletePlayer removes a player who has no games. A player with games must be
// archived instead, because deleting them would leave one-sided games.
func (r *Repository) DeletePlayer(ctx context.Context, playerID int) error {
	tag, err := r.db.Exec(ctx, `DELETE FROM players WHERE id = $1`, playerID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" { // foreign_key_violation
			return conflict("player has games or tournament entries; archive them instead")
		}
		return err
	}
	if tag.RowsAffected() == 0 {
		return notFound("player not found")
	}
	return nil
}
