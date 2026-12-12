package repository

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/sassoonkuyumcian/foosball-elo/internal/elo"
)

type Repository struct {
	db *pgxpool.Pool
}

func New(db *pgxpool.Pool) *Repository {
	return &Repository{db: db}
}

// replayLockKey is the advisory lock that serialises every write that changes
// ratings. cmd/replay takes the same lock.
const replayLockKey int64 = 0x464f4f53 // "FOOS"

// LockRatings takes the ratings lock for the rest of the transaction.
func LockRatings(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, replayLockKey)
	return err
}

// Replay recomputes every rating from the ordered game list and writes the
// results back. Callers must hold the ratings lock (see LockRatings) and run
// inside a transaction.
//
//	games (played_at, id) --> elo.Replay --> game_participants.rating_before/after
//	                                     \-> players.rating / games_played
func Replay(ctx context.Context, tx pgx.Tx) error {
	rows, err := tx.Query(ctx, `
		SELECT gp.id, gp.game_id, gp.player_id, gp.team, gp.score
		FROM game_participants gp
		JOIN games g ON g.id = gp.game_id
		ORDER BY g.played_at, g.id, gp.team, gp.id`)
	if err != nil {
		return err
	}

	var games []elo.Game
	var rowIDs [][]int // participant row ids, parallel to games[i].Participants
	for rows.Next() {
		var rowID, gameID, playerID, team, score int
		if err := rows.Scan(&rowID, &gameID, &playerID, &team, &score); err != nil {
			rows.Close()
			return err
		}
		if len(games) == 0 || games[len(games)-1].ID != gameID {
			games = append(games, elo.Game{ID: gameID})
			rowIDs = append(rowIDs, nil)
		}
		last := len(games) - 1
		games[last].Participants = append(games[last].Participants, elo.Participant{PlayerID: playerID, Team: team, Score: score})
		rowIDs[last] = append(rowIDs[last], rowID)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	res := elo.Replay(games)

	partIDs := make([]int, 0)
	before := make([]int, 0)
	after := make([]int, 0)
	for i, g := range games {
		for j, pr := range res.PerGame[g.ID] {
			partIDs = append(partIDs, rowIDs[i][j])
			before = append(before, pr.RatingBefore)
			after = append(after, pr.RatingAfter)
		}
	}
	if len(partIDs) > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE game_participants gp
			SET rating_before = v.b, rating_after = v.a
			FROM unnest($1::int[], $2::int[], $3::int[]) AS v(id, b, a)
			WHERE gp.id = v.id`, partIDs, before, after); err != nil {
			return err
		}
	}

	playerIDs := make([]int, 0, len(res.Ratings))
	ratings := make([]int, 0, len(res.Ratings))
	played := make([]int, 0, len(res.Ratings))
	for id, rating := range res.Ratings {
		playerIDs = append(playerIDs, id)
		ratings = append(ratings, rating)
		played = append(played, res.GamesPlayed[id])
	}
	if len(playerIDs) > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE players p
			SET rating = v.r, games_played = v.g
			FROM unnest($1::int[], $2::int[], $3::int[]) AS v(id, r, g)
			WHERE p.id = v.id`, playerIDs, ratings, played); err != nil {
			return err
		}
	}

	// Players with no games go back to the starting rating. The array must be
	// non-nil: a nil slice becomes NULL and the NOT would match nothing.
	_, err = tx.Exec(ctx,
		`UPDATE players SET rating = $1, games_played = 0 WHERE NOT (id = ANY($2::int[]))`,
		elo.InitialRating, playerIDs)
	return err
}

// ReplayAll locks, replays and commits in one transaction. It is the entry point
// for the cmd/replay tool.
func (r *Repository) ReplayAll(ctx context.Context) error {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := LockRatings(ctx, tx); err != nil {
		return err
	}
	if err := Replay(ctx, tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
