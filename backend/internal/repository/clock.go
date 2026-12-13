package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/tournament"
)

// Game clocks and live scores. These are helpers for the people at the table,
// not results: they never touch games or ratings, so they skip the ratings
// lock and replay. Each write bumps the tournament version so open pages
// refetch.
//
//	     start            pause             resume
//	idle ------> running -------> paused --------> running
//	  ^              |                |
//	  +----reset-----+------reset-----+
//
// Times come from the API's clock (now), never the database's, so stored
// times and server_time in responses agree.

const maxGameMinutes = 60

// now is the API clock. Tests replace it.
var now = func() time.Time { return time.Now().UTC() }

// clearClockSQL resets a match's clock and tally; used when its result changes.
const clearClockSQL = `clock_started_at = NULL, clock_paused_at = NULL, clock_paused_ms = 0, live_score_a = 0, live_score_b = 0`

type liveState struct {
	StartedAt *time.Time
	PausedAt  *time.Time
	PausedMS  int64
	ScoreA    int
	ScoreB    int
}

// elapsed is the playing time at t, pauses left out.
func (l liveState) elapsed(t time.Time) time.Duration {
	if l.StartedAt == nil {
		return 0
	}
	end := t
	if l.PausedAt != nil {
		end = *l.PausedAt
	}
	d := end.Sub(*l.StartedAt) - time.Duration(l.PausedMS)*time.Millisecond
	if d < 0 {
		return 0
	}
	return d
}

func (l liveState) clock(at time.Time) *models.MatchClock {
	if l.StartedAt == nil {
		return nil
	}
	return &models.MatchClock{
		StartedAt: *l.StartedAt, PausedAt: l.PausedAt, PausedMS: l.PausedMS,
		ElapsedMS: l.elapsed(at).Milliseconds(), Running: l.PausedAt == nil,
	}
}

func validGameMinutes(m *int) error {
	if m != nil && (*m < 1 || *m > maxGameMinutes) {
		return invalid("the time limit must be between 1 and %d minutes", maxGameMinutes)
	}
	return nil
}

// SetGameMinutes changes or removes the time limit per game. Clocks that are
// running keep their elapsed time and count down to the new limit.
func (r *Repository) SetGameMinutes(ctx context.Context, tournamentID int, req models.SetGameMinutesRequest) (*models.TournamentDetail, error) {
	if err := validGameMinutes(req.Minutes); err != nil {
		return nil, err
	}
	tx, st, err := r.beginLiveWrite(ctx, tournamentID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET game_minutes = $2, version = version + 1 WHERE id = $1`, st.ID, req.Minutes); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, tournamentID)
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

// beginLiveWrite opens a transaction, locks the tournament row so live writes
// are applied one at a time, and loads it. The caller must roll back.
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

// Clock starts, pauses, resumes or resets a game's clock.
func (r *Repository) Clock(ctx context.Context, tournamentID int, kind MatchKind, matchID int, req models.ClockRequest) (*models.TournamentDetail, error) {
	tx, st, err := r.beginLiveWrite(ctx, tournamentID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	live, err := liveMatch(st, kind, matchID)
	if err != nil {
		return nil, err
	}

	t := now()
	var set string
	var args []any
	switch req.Action {
	case "start":
		if live.StartedAt != nil {
			return nil, conflict("the clock is already started; reset it to start again")
		}
		set, args = `clock_started_at = $2, clock_paused_at = NULL, clock_paused_ms = 0`, []any{t}
	case "pause":
		if live.StartedAt == nil || live.PausedAt != nil {
			return nil, conflict("the clock is not running")
		}
		set, args = `clock_paused_at = $2`, []any{t}
	case "resume":
		if live.PausedAt == nil {
			return nil, conflict("the clock is not paused")
		}
		pausedFor := t.Sub(*live.PausedAt).Milliseconds()
		if pausedFor < 0 {
			pausedFor = 0
		}
		set, args = `clock_paused_at = NULL, clock_paused_ms = clock_paused_ms + $2`, []any{pausedFor}
	case "reset":
		set = `clock_started_at = NULL, clock_paused_at = NULL, clock_paused_ms = 0`
	default:
		return nil, invalid("action must be start, pause, resume or reset")
	}
	// A result entered since the load wins: leave that match alone.
	q := fmt.Sprintf(`UPDATE %s SET %s WHERE id = $1 AND NOT (%s)`, kind.table(), set, kind.playedSQL())
	if _, err := tx.Exec(ctx, q, append([]any{matchID}, args...)...); err != nil {
		return nil, err
	}
	return r.finishLiveWrite(ctx, tx, st.ID)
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
