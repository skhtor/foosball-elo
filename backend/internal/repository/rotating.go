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

// Rotating partners events follow the same write steps as other tournaments
// (lock ratings, load, apply rules, write, bump version, replay, commit). The
// next round is drawn in the same transaction as the result that finishes the
// round before, so viewers never see a finished round without the next one.
//
//	create  -> roster + round 1
//	result  -> game; round complete and rounds left? -> draw next round
//	undo    -> remove game; later unplayed rounds are removed (confirm)
//	rounds  -> change the plan; draw or remove unplayed rounds to match
//	final   -> top N -> teams in blocks of 4 -> entrants + knockout matches

const maxRotatingRounds = 15

var errFinalStarted = &Error{Kind: ErrConflict, Message: "the final has started, so round results are locked"}

// --- create ---

func (r *Repository) createRotating(ctx context.Context, name string, req models.CreateTournamentRequest) (*models.TournamentDetail, error) {
	if req.GameType != "doubles" {
		return nil, invalid("rotating partners is played as doubles")
	}
	if len(req.Teams) > 0 {
		return nil, invalid("rotating partners takes a list of players, not teams")
	}
	if len(req.Players) < tournament.MinRotatingPlayers {
		return nil, invalid("rotating partners needs at least %d players", tournament.MinRotatingPlayers)
	}
	if len(req.Players) > maxEntrants {
		return nil, invalid("a tournament can have at most %d players", maxEntrants)
	}
	seen := make(map[int]bool, len(req.Players))
	for _, id := range req.Players {
		if id <= 0 {
			return nil, invalid("invalid player id %d", id)
		}
		if seen[id] {
			return nil, invalid("player %d is listed more than once", id)
		}
		seen[id] = true
	}
	if req.Rounds == nil {
		return nil, invalid("say how many rounds to play")
	}
	if *req.Rounds < 1 || *req.Rounds > maxRotatingRounds {
		return nil, invalid("rounds must be between 1 and %d", maxRotatingRounds)
	}
	var final *int
	if req.AdvanceCount != nil {
		n := *req.AdvanceCount
		if !tournament.ValidFinalSize(n) {
			return nil, invalid("the final can be for the top 4, 8 or 16")
		}
		if n > len(req.Players) {
			return nil, invalid("a final for the top %d needs at least %d players", n, n)
		}
		final = &n
	}

	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if err := LockRatings(ctx, tx); err != nil {
		return nil, err
	}
	if err := checkPlayersAvailable(ctx, tx, req.Players); err != nil {
		return nil, err
	}

	singles := make([][]int, len(req.Players))
	for i, id := range req.Players {
		singles[i] = []int{id}
	}
	seeded, err := seedByRating(ctx, tx, singles)
	if err != nil {
		return nil, err
	}
	order := make([]int, len(seeded))
	for i, t := range seeded {
		order[i] = t[0]
	}

	var id int
	if err := tx.QueryRow(ctx, `
		INSERT INTO tournaments (name, game_type, format, advance_count, stage, rounds, game_minutes)
		VALUES ($1, 'doubles', $2, $3, $4, $5, $6) RETURNING id`,
		name, string(tournament.FormatRotatingPartners), final, string(tournament.StageRotating), *req.Rounds, req.GameMinutes).Scan(&id); err != nil {
		return nil, err
	}
	for i, p := range order {
		if _, err := tx.Exec(ctx,
			`INSERT INTO tournament_roster (tournament_id, player_id, seed) VALUES ($1, $2, $3)`, id, p, i+1); err != nil {
			return nil, err
		}
	}
	games, _ := tournament.DrawRound(order, nil, 1)
	if err := insertRotating(ctx, tx, id, games); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, id)
}

func insertRotating(ctx context.Context, tx pgx.Tx, tournamentID int, gs []tournament.RotatingGame) error {
	for _, g := range gs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO tournament_rotating_matches (tournament_id, round, court, a1, a2, b1, b2)
			VALUES ($1, $2, $3, $4, $5, $6, $7)`,
			tournamentID, g.Round, g.Court, g.A[0], g.A[1], g.B[0], g.B[1]); err != nil {
			return err
		}
	}
	return nil
}

// --- read ---

func loadRotating(ctx context.Context, q querier, st *tournamentState) error {
	rows, err := q.Query(ctx, `
		SELECT p.id, p.name, r.seed
		FROM tournament_roster r JOIN players p ON p.id = r.player_id
		WHERE r.tournament_id = $1
		ORDER BY r.seed`, st.ID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var p models.RosterPlayer
		if err := rows.Scan(&p.ID, &p.Name, &p.Seed); err != nil {
			rows.Close()
			return err
		}
		st.Roster = append(st.Roster, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	rows, err = q.Query(ctx, `
		SELECT m.id, m.round, m.court, m.a1, m.a2, m.b1, m.b2, COALESCE(m.game_id, 0),
		       COALESCE(sc.a, 0), COALESCE(sc.b, 0), g.played_at,
		       m.clock_started_at, m.clock_paused_at, m.clock_paused_ms, m.live_score_a, m.live_score_b
		FROM tournament_rotating_matches m
		LEFT JOIN games g ON g.id = m.game_id
		LEFT JOIN LATERAL (
			SELECT MAX(score) FILTER (WHERE team = 1) AS a, MAX(score) FILTER (WHERE team = 2) AS b
			FROM game_participants WHERE game_id = m.game_id
		) sc ON TRUE
		WHERE m.tournament_id = $1
		ORDER BY m.round, m.court`, st.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var g tournament.RotatingGame
		var playedAt *time.Time
		var live liveState
		if err := rows.Scan(&g.ID, &g.Round, &g.Court, &g.A[0], &g.A[1], &g.B[0], &g.B[1], &g.GameID,
			&g.ScoreA, &g.ScoreB, &playedAt,
			&live.StartedAt, &live.PausedAt, &live.PausedMS, &live.ScoreA, &live.ScoreB); err != nil {
			return err
		}
		st.RotatingLive[g.ID] = live
		st.Rotating = append(st.Rotating, g)
		if playedAt != nil {
			st.RotatingPlayedAt[g.ID] = *playedAt
		}
	}
	return rows.Err()
}

func (st *tournamentState) rosterIDs() []int {
	out := make([]int, len(st.Roster))
	for i, p := range st.Roster {
		out[i] = p.ID
	}
	return out
}

func (st *tournamentState) rosterPlayer(id int) models.EntrantPlayer {
	for _, p := range st.Roster {
		if p.ID == id {
			return models.EntrantPlayer{ID: p.ID, Name: p.Name}
		}
	}
	return models.EntrantPlayer{ID: id}
}

func (st *tournamentState) team(ids [2]int) []models.EntrantPlayer {
	return []models.EntrantPlayer{st.rosterPlayer(ids[0]), st.rosterPlayer(ids[1])}
}

func (st *tournamentState) rotatingIndex(matchID int) int {
	for i, g := range st.Rotating {
		if g.ID == matchID {
			return i
		}
	}
	return -1
}

// roundsDone reports whether every planned round has been drawn and played.
func (st *tournamentState) roundsDone() bool {
	drawn := tournament.DrawnRounds(st.Rotating)
	return st.Rounds != nil && drawn >= *st.Rounds && tournament.RoundComplete(st.Rotating, drawn)
}

// standingsOrder lists roster players best first by the current standings.
func standingsOrder(st *tournamentState) []int {
	rows := tournament.RotatingStandings(st.rosterIDs(), st.Rotating)
	out := make([]int, len(rows))
	for i, s := range rows {
		out[i] = s.Player
	}
	return out
}

func buildRotatingDetail(st *tournamentState, d *models.TournamentDetail) {
	d.EntrantCount = len(st.Roster)
	d.Players = append(d.Players, st.Roster...)
	d.CurrentRound = tournament.DrawnRounds(st.Rotating)

	for _, g := range st.Rotating {
		rm := models.RotatingMatch{
			ID: g.ID, Round: g.Round, Court: g.Court, Label: tournament.RotatingLabel(g),
			TeamA: st.team(g.A), TeamB: st.team(g.B), GameID: nullID(g.GameID),
		}
		live := st.RotatingLive[g.ID]
		rm.Clock = live.clock(d.ServerTime)
		rm.LiveScoreA, rm.LiveScoreB = live.ScoreA, live.ScoreB
		if g.Played() {
			a, b := g.ScoreA, g.ScoreB
			rm.ScoreA, rm.ScoreB = &a, &b
			if t, ok := st.RotatingPlayedAt[g.ID]; ok {
				t := t
				rm.PlayedAt = &t
			}
		} else if st.Stage == tournament.StageRotating {
			d.NextRotatingMatchIDs = append(d.NextRotatingMatchIDs, g.ID)
		}
		d.RotatingMatches = append(d.RotatingMatches, rm)
	}

	standings := tournament.RotatingStandings(st.rosterIDs(), st.Rotating)
	for i, s := range standings {
		d.PlayerStandings = append(d.PlayerStandings, models.PlayerStanding{
			PlayerID: s.Player, Name: st.rosterPlayer(s.Player).Name, Rank: s.Rank,
			Played: s.Played, SatOut: s.SatOut, Wins: s.Wins, Losses: s.Losses,
			Points: s.Points, PointsAgainst: s.Against, PointDifference: s.Difference(),
			Tiebreak: s.Tiebreak, Qualifies: st.AdvanceCount != nil && i < *st.AdvanceCount,
		})
	}

	sits := tournament.RotatingSitOuts(st.rosterIDs(), st.Rotating)
	for round := 1; round <= d.CurrentRound; round++ {
		if ps, ok := sits[round]; ok {
			d.RotatingSitsOut = append(d.RotatingSitsOut, models.RotatingSitOut{Round: round, PlayerIDs: ps})
		}
	}

	if st.Stage != tournament.StageRotating {
		return // the final has started; the knockout decides the champion
	}
	if st.AdvanceCount != nil {
		d.FinalPreview = finalPreview(st, standings)
		return
	}
	if st.roundsDone() {
		d.Finished = true
		if len(standings) == 1 || standings[0].Rank != standings[1].Rank {
			c := standings[0].Player
			d.ChampionPlayerID = &c
			d.ChampionName = st.rosterPlayer(c).Name
		}
	}
}

func finalPreview(st *tournamentState, standings []tournament.PlayerStanding) *models.FinalPreview {
	p := &models.FinalPreview{}
	if !st.roundsDone() {
		left := 0
		for _, g := range st.Rotating {
			if !g.Played() {
				left++
			}
		}
		drawn := tournament.DrawnRounds(st.Rotating)
		switch {
		case left > 0 && drawn < *st.Rounds:
			p.Blocked = fmt.Sprintf("round %d of %d is in progress", drawn, *st.Rounds)
		case left > 0:
			p.Blocked = fmt.Sprintf("%d game(s) still to play", left)
		default:
			p.Blocked = fmt.Sprintf("round %d of %d is still to come", drawn+1, *st.Rounds)
		}
		return p
	}
	quals, err := tournament.RotatingQualifiers(standings, *st.AdvanceCount)
	var tie *tournament.RotatingTieError
	if errors.As(err, &tie) {
		p.Blocked = "players are tied for the last place in the final; correct a score or play another round to break the tie"
		p.Tied = tie.Players
		return p
	}
	if err != nil {
		p.Blocked = err.Error()
		return p
	}
	p.Ready = true
	p.Qualifiers = quals
	teams := tournament.FinalTeams(quals)
	for i := 0; i+1 < len(teams); i += 2 {
		p.Matches = append(p.Matches, models.FinalPairing{TeamA: st.team(teams[i]), TeamB: st.team(teams[i+1])})
	}
	return p
}

// --- final ---

// startRotatingFinal turns the top players into teams and builds the bracket.
// The caller owns the transaction and commits it.
func startRotatingFinal(ctx context.Context, tx pgx.Tx, st *tournamentState) error {
	if st.AdvanceCount == nil {
		return conflict("this tournament has no final; add one when creating it")
	}
	if st.Stage != tournament.StageRotating {
		return conflict("the final has already started")
	}
	p := finalPreview(st, tournament.RotatingStandings(st.rosterIDs(), st.Rotating))
	if !p.Ready {
		if len(p.Tied) > 0 {
			return conflictWith(map[string]any{"tied_player_ids": p.Tied}, "%s", p.Blocked)
		}
		return conflict("finish the rounds first: %s", p.Blocked)
	}

	teams := tournament.FinalTeams(p.Qualifiers)
	entrantIDs := make([]int, len(teams))
	for i, team := range teams {
		if err := tx.QueryRow(ctx,
			`INSERT INTO tournament_entrants (tournament_id, seed) VALUES ($1, $2) RETURNING id`, st.ID, i+1).Scan(&entrantIDs[i]); err != nil {
			return err
		}
		for _, playerID := range team {
			if _, err := tx.Exec(ctx,
				`INSERT INTO tournament_entrant_players (entrant_id, tournament_id, player_id) VALUES ($1, $2, $3)`,
				entrantIDs[i], st.ID, playerID); err != nil {
				return err
			}
		}
	}
	if err := insertMatches(ctx, tx, st.ID, tournament.PairedKnockout(entrantIDs)); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE tournaments SET stage = 'knockout', version = version + 1 WHERE id = $1`, st.ID)
	return err
}

// --- results ---

// beginRotatingWrite opens a transaction, takes the ratings lock and loads a
// rotating partners event. The caller must roll back the returned transaction.
func (r *Repository) beginRotatingWrite(ctx context.Context, tournamentID int) (pgx.Tx, *tournamentState, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, nil, err
	}
	fail := func(err error) (pgx.Tx, *tournamentState, error) {
		tx.Rollback(ctx)
		return nil, nil, err
	}
	if err := LockRatings(ctx, tx); err != nil {
		return fail(err)
	}
	st, err := loadTournament(ctx, tx, tournamentID)
	if err != nil {
		return fail(err)
	}
	if st.ArchivedAt != nil {
		return fail(errArchived)
	}
	if st.Format != tournament.FormatRotatingPartners {
		return fail(conflict("this tournament is not rotating partners"))
	}
	return tx, st, nil
}

func (r *Repository) beginRotatingMatchWrite(ctx context.Context, tournamentID, matchID int) (pgx.Tx, *tournamentState, int, error) {
	tx, st, err := r.beginRotatingWrite(ctx, tournamentID)
	if err != nil {
		return nil, nil, 0, err
	}
	i := st.rotatingIndex(matchID)
	if i < 0 {
		tx.Rollback(ctx)
		return nil, nil, 0, notFound("game not found")
	}
	if st.Stage != tournament.StageRotating {
		tx.Rollback(ctx)
		return nil, nil, 0, errFinalStarted
	}
	return tx, st, i, nil
}

func rotatingScores(req models.RotatingResultRequest) (int, int, error) {
	if req.ScoreA == nil || req.ScoreB == nil {
		return 0, 0, invalid("enter both scores; rotating partners standings are goals scored")
	}
	a, b := *req.ScoreA, *req.ScoreB
	if err := validateScores(a, b); err != nil {
		return 0, 0, err
	}
	return a, b, nil
}

// RecordRotatingResult enters the score of a game. When it finishes the round
// and rounds are left, the next round is drawn from the new standings.
func (r *Repository) RecordRotatingResult(ctx context.Context, tournamentID, matchID int, req models.RotatingResultRequest) (*models.TournamentDetail, error) {
	tx, st, i, err := r.beginRotatingMatchWrite(ctx, tournamentID, matchID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	g := st.Rotating[i]
	if g.Played() {
		return nil, conflict("this game already has a result; correct it instead")
	}
	a, b, err := rotatingScores(req)
	if err != nil {
		return nil, err
	}
	gameID, err := insertGame(ctx, tx, "doubles", []models.CreateGameTeam{
		{PlayerIDs: g.A[:], Score: a},
		{PlayerIDs: g.B[:], Score: b},
	}, nil, &st.ID)
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE tournament_rotating_matches SET game_id = $2, `+clearClockSQL+` WHERE id = $1`, g.ID, gameID); err != nil {
		return nil, err
	}
	st.Rotating[i].GameID, st.Rotating[i].ScoreA, st.Rotating[i].ScoreB = gameID, a, b

	if err := drawIfDue(ctx, tx, st); err != nil {
		return nil, err
	}
	if err := finishRotatingWrite(ctx, tx, st.ID); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, tournamentID)
}

// CorrectRotatingResult changes a recorded score. Rounds already drawn stay
// as they are, even when the correction changes the standings.
func (r *Repository) CorrectRotatingResult(ctx context.Context, tournamentID, matchID int, req models.RotatingResultRequest) (*models.TournamentDetail, error) {
	tx, st, i, err := r.beginRotatingMatchWrite(ctx, tournamentID, matchID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	g := st.Rotating[i]
	if !g.Played() {
		return nil, conflict("this game has no result yet")
	}
	a, b, err := rotatingScores(req)
	if err != nil {
		return nil, err
	}
	if _, err := setGameScores(ctx, tx, g.GameID, a, b); err != nil {
		return nil, err
	}
	if err := finishRotatingWrite(ctx, tx, st.ID); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, tournamentID)
}

// UndoRotatingResult removes a game's result. Results in later rounds must be
// undone first. Later rounds that were drawn but not started are removed too,
// because they were drawn from standings that included this result; that
// needs opts.Confirm (use opts.Preview to see them first).
func (r *Repository) UndoRotatingResult(ctx context.Context, tournamentID, matchID int, opts ResultOptions) (*models.ResultChange, error) {
	tx, st, i, err := r.beginRotatingMatchWrite(ctx, tournamentID, matchID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	g := st.Rotating[i]
	if !g.Played() {
		return nil, conflict("this game has no result to undo")
	}
	drawn := tournament.DrawnRounds(st.Rotating)
	for round := g.Round + 1; round <= drawn; round++ {
		if tournament.RoundStarted(st.Rotating, round) {
			return nil, conflict("round %d already has results; undo those first", round)
		}
	}
	change := &models.ResultChange{Undone: removedRounds(st, g.Round)}
	if opts.Preview {
		return change, nil
	}
	if len(change.Undone) > 0 && !opts.Confirm {
		return nil, conflictWith(change, "undoing this result removes the draw for round %d; confirm to continue", g.Round+1)
	}

	if _, err := tx.Exec(ctx, `DELETE FROM tournament_rotating_matches WHERE tournament_id = $1 AND round > $2`, st.ID, g.Round); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE tournament_rotating_matches SET game_id = NULL, `+clearClockSQL+` WHERE id = $1`, g.ID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM games WHERE id = $1`, g.GameID); err != nil {
		return nil, err
	}
	if err := finishRotatingWrite(ctx, tx, st.ID); err != nil {
		return nil, err
	}

	change.Applied = true
	if change.Tournament, err = r.GetTournament(ctx, tournamentID); err != nil {
		return nil, err
	}
	return change, nil
}

// removedRounds describes the drawn games after round that an undo removes.
func removedRounds(st *tournamentState, round int) []models.UndoneMatch {
	out := []models.UndoneMatch{}
	for _, g := range st.Rotating {
		if g.Round > round {
			out = append(out, models.UndoneMatch{MatchID: g.ID, Label: rotatingTeamsLabel(st, g)})
		}
	}
	return out
}

func rotatingTeamsLabel(st *tournamentState, g tournament.RotatingGame) string {
	names := func(ids [2]int) string {
		return st.rosterPlayer(ids[0]).Name + " + " + st.rosterPlayer(ids[1]).Name
	}
	return fmt.Sprintf("%s: %s v %s", tournament.RotatingLabel(g), names(g.A), names(g.B))
}

// SetRotatingRounds changes the planned number of rounds. Adding rounds after
// the last one finished draws the next round straight away. Removing rounds
// deletes rounds that were drawn but not started; rounds with results can't
// be removed.
func (r *Repository) SetRotatingRounds(ctx context.Context, tournamentID int, req models.SetRoundsRequest) (*models.TournamentDetail, error) {
	tx, st, err := r.beginRotatingWrite(ctx, tournamentID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if st.Stage != tournament.StageRotating {
		return nil, errFinalStarted
	}
	n := req.Rounds
	if n < 1 || n > maxRotatingRounds {
		return nil, invalid("rounds must be between 1 and %d", maxRotatingRounds)
	}
	drawn := tournament.DrawnRounds(st.Rotating)
	for round := n + 1; round <= drawn; round++ {
		if tournament.RoundStarted(st.Rotating, round) {
			return nil, conflict("round %d already has results, so there must be at least %d rounds", round, round)
		}
	}
	if n < drawn {
		if _, err := tx.Exec(ctx, `DELETE FROM tournament_rotating_matches WHERE tournament_id = $1 AND round > $2`, st.ID, n); err != nil {
			return nil, err
		}
		kept := st.Rotating[:0]
		for _, g := range st.Rotating {
			if g.Round <= n {
				kept = append(kept, g)
			}
		}
		st.Rotating = kept
	}
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET rounds = $2 WHERE id = $1`, st.ID, n); err != nil {
		return nil, err
	}
	st.Rounds = &n
	if err := drawIfDue(ctx, tx, st); err != nil {
		return nil, err
	}
	if err := finishRotatingWrite(ctx, tx, st.ID); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, tournamentID)
}

// drawIfDue draws the next round when the latest one is finished and rounds
// are left.
func drawIfDue(ctx context.Context, tx pgx.Tx, st *tournamentState) error {
	drawn := tournament.DrawnRounds(st.Rotating)
	if drawn >= *st.Rounds || !tournament.RoundComplete(st.Rotating, drawn) {
		return nil
	}
	games, _ := tournament.DrawRound(standingsOrder(st), st.Rotating, drawn+1)
	if err := insertRotating(ctx, tx, st.ID, games); err != nil {
		return err
	}
	st.Rotating = append(st.Rotating, games...)
	return nil
}

func finishRotatingWrite(ctx context.Context, tx pgx.Tx, tournamentID int) error {
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET version = version + 1 WHERE id = $1`, tournamentID); err != nil {
		return err
	}
	if err := Replay(ctx, tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
