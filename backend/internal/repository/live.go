package repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/tournament"
)

// Live score: a running +1 / -1 goal tally per match while it is played. It is
// a helper for the people at the table, not a result: it never touches games
// or ratings, so it skips the ratings lock and replay. Each tap bumps the
// tournament version so open pages refetch. Recording or undoing a result
// resets the tally (clearLiveSQL).

// clearLiveSQL resets a match's tally; used when its result changes.
const clearLiveSQL = `live_score_a = 0, live_score_b = 0`

type liveState struct {
	ScoreA int
	ScoreB int
}

// MatchKind says which table a live write is for: bracket and round robin
// matches, or rotating partners games.
type MatchKind string

const (
	KindMatch    MatchKind = "matches"
	KindRotating MatchKind = "rotating"
)

func (k MatchKind) table() string {
	if k == KindRotating {
		return "tournament_rotating_matches"
	}
	return "tournament_matches"
}

// playedSQL is true for a match that already has a result.
func (k MatchKind) playedSQL() string {
	if k == KindRotating {
		return "game_id IS NOT NULL"
	}
	return "winner IS NOT NULL"
}

// beginLiveWrite opens a transaction, locks the tournament row so taps are
// applied one at a time, and loads it. The caller must roll back.
func (r *Repository) beginLiveWrite(ctx context.Context, tournamentID int) (pgx.Tx, *tournamentState, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, nil, err
	}
	fail := func(err error) (pgx.Tx, *tournamentState, error) {
		tx.Rollback(ctx)
		return nil, nil, err
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT TRUE FROM tournaments WHERE id = $1 FOR UPDATE`, tournamentID).Scan(&exists); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return fail(notFound("tournament not found"))
		}
		return fail(err)
	}
	st, err := loadTournament(ctx, tx, tournamentID)
	if err != nil {
		return fail(err)
	}
	if st.ArchivedAt != nil {
		return fail(errArchived)
	}
	return tx, st, nil
}

// liveMatch checks that the match can be played now and returns its state.
func liveMatch(st *tournamentState, kind MatchKind, matchID int) (liveState, error) {
	switch kind {
	case KindRotating:
		if st.Format != tournament.FormatRotatingPartners {
			return liveState{}, conflict("this tournament is not rotating partners")
		}
		i := st.rotatingIndex(matchID)
		if i < 0 {
			return liveState{}, notFound("game not found")
		}
		if st.Stage != tournament.StageRotating {
			return liveState{}, errFinalStarted
		}
		if st.Rotating[i].Played() {
			return liveState{}, conflict("this game already has a result")
		}
		return st.RotatingLive[matchID], nil
	case KindMatch:
		i := st.matchIndex(matchID)
		if i < 0 {
			return liveState{}, notFound("match not found")
		}
		m := st.Matches[i]
		switch {
		case m.Stage != st.Stage:
			return liveState{}, conflict("this match is not in the current stage")
		case m.Bye:
			return liveState{}, invalid("this match is a bye; there is nothing to play")
		case m.Winner != 0:
			return liveState{}, conflict("this match already has a result")
		case m.A == 0 || m.B == 0:
			return liveState{}, conflict("this match is waiting for earlier results")
		}
		return st.Live[matchID], nil
	}
	return liveState{}, invalid("unknown match kind")
}

// LiveScore adds or takes one from a team's running tally.
func (r *Repository) LiveScore(ctx context.Context, tournamentID int, kind MatchKind, matchID int, req models.LiveScoreRequest) (*models.TournamentDetail, error) {
	if req.Delta != 1 && req.Delta != -1 {
		return nil, invalid("delta must be 1 or -1")
	}
	var col string
	switch req.Team {
	case "a":
		col = "live_score_a"
	case "b":
		col = "live_score_b"
	default:
		return nil, invalid("team must be 'a' or 'b'")
	}
	tx, st, err := r.beginLiveWrite(ctx, tournamentID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if _, err := liveMatch(st, kind, matchID); err != nil {
		return nil, err
	}
	q := fmt.Sprintf(`UPDATE %s SET %s = GREATEST(%s + $2, 0) WHERE id = $1 AND tournament_id = $3 AND NOT (%s)`,
		kind.table(), col, col, kind.playedSQL())
	if _, err := tx.Exec(ctx, q, matchID, req.Delta, st.ID); err != nil {
		return nil, err
	}
	return r.finishLiveWrite(ctx, tx, st.ID)
}

func (r *Repository) finishLiveWrite(ctx context.Context, tx pgx.Tx, tournamentID int) (*models.TournamentDetail, error) {
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET version = version + 1 WHERE id = $1`, tournamentID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, tournamentID)
}
