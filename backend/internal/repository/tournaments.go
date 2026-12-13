package repository

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/tournament"
)

// Every tournament write follows the same steps in one transaction:
//
//	lock ratings -> load tournament -> apply tournament rules in memory
//	  -> write changed matches / games -> bump version -> replay ratings -> commit
//
// Results are ordinary games (games.tournament_id is set), so they count
// towards ratings and show in game history.

const maxEntrants = 64

// winnerOnlyScore is what a winner-only result stores: 10-0 to the winner.
const winnerOnlyScore = 10

type tournamentState struct {
	ID           int
	Name         string
	GameType     string
	Format       tournament.Format
	AdvanceCount *int
	Stage        tournament.Stage
	Version      int
	CreatedAt    time.Time
	ArchivedAt   *time.Time
	Rounds       *int // rotating_partners only
	ThirdPlace   bool

	Entrants []tournamentEntrant // seed order
	Matches  []tournament.Match
	PlayedAt map[int]time.Time // by match ID

	// Rotating partners only.
	Roster           []models.RosterPlayer // seed order
	Rotating         []tournament.RotatingGame
	RotatingPlayedAt map[int]time.Time // by rotating match ID
}

type tournamentEntrant struct {
	ID      int
	Seed    int
	Players []models.EntrantPlayer
}

func (st *tournamentState) entrantIDs() []int {
	out := make([]int, len(st.Entrants))
	for i, e := range st.Entrants {
		out[i] = e.ID
	}
	return out
}

func (st *tournamentState) playerIDs(entrantID int) []int {
	for _, e := range st.Entrants {
		if e.ID == entrantID {
			ids := make([]int, len(e.Players))
			for i, p := range e.Players {
				ids[i] = p.ID
			}
			return ids
		}
	}
	return nil
}

func (st *tournamentState) matchIndex(matchID int) int {
	for i, m := range st.Matches {
		if m.ID == matchID {
			return i
		}
	}
	return -1
}

// --- create ---

func (r *Repository) CreateTournament(ctx context.Context, req models.CreateTournamentRequest) (*models.TournamentDetail, error) {
	name, err := cleanName(req.Name)
	if err != nil {
		return nil, err
	}
	format := tournament.Format(req.Format)
	if !format.Valid() {
		return nil, invalid("format must be knockout, round_robin, round_robin_knockout or rotating_partners")
	}
	if format == tournament.FormatRotatingPartners {
		return r.createRotating(ctx, name, req)
	}
	if len(req.Players) > 0 || req.Rounds != nil {
		return nil, invalid("players and rounds are only for rotating_partners; list teams instead")
	}
	var perTeam int
	switch req.GameType {
	case "singles":
		perTeam = 1
	case "doubles":
		perTeam = 2
	default:
		return nil, invalid("game type must be 'singles' or 'doubles'")
	}
	if len(req.Teams) < 2 {
		return nil, invalid("a tournament needs at least 2 teams")
	}
	if len(req.Teams) > maxEntrants {
		return nil, invalid("a tournament can have at most %d teams", maxEntrants)
	}
	seen := make(map[int]bool)
	var allPlayers []int
	for i, team := range req.Teams {
		if len(team) != perTeam {
			return nil, invalid("team %d needs %d player(s) for %s", i+1, perTeam, req.GameType)
		}
		for _, id := range team {
			if id <= 0 {
				return nil, invalid("invalid player id %d", id)
			}
			if seen[id] {
				return nil, invalid("player %d is in more than one team", id)
			}
			seen[id] = true
			allPlayers = append(allPlayers, id)
		}
	}
	var advance *int
	if format == tournament.FormatRoundRobinKnockout {
		if req.AdvanceCount == nil {
			return nil, invalid("say how many teams go through to the knockout")
		}
		if *req.AdvanceCount < 2 || *req.AdvanceCount > len(req.Teams) {
			return nil, invalid("between 2 and %d teams can go through to the knockout", len(req.Teams))
		}
		n := *req.AdvanceCount
		advance = &n
	}
	if req.ThirdPlace {
		koTeams := len(req.Teams)
		switch {
		case format == tournament.FormatRoundRobin:
			return nil, invalid("a round robin has no knockout, so there is no match for 3rd place")
		case format == tournament.FormatRoundRobinKnockout:
			koTeams = *advance
		}
		if koTeams < tournament.MinThirdPlaceEntrants {
			return nil, invalid("a match for 3rd place needs at least %d teams in the knockout", tournament.MinThirdPlaceEntrants)
		}
	}

	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if err := LockRatings(ctx, tx); err != nil {
		return nil, err
	}
	if err := checkPlayersAvailable(ctx, tx, allPlayers); err != nil {
		return nil, err
	}

	teams := req.Teams
	if format == tournament.FormatKnockout {
		if teams, err = seedByRating(ctx, tx, req.Teams); err != nil {
			return nil, err
		}
	}

	var id int
	if err := tx.QueryRow(ctx,
		`INSERT INTO tournaments (name, game_type, format, advance_count, stage, third_place) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
		name, req.GameType, string(format), advance, string(format.FirstStage()), req.ThirdPlace).Scan(&id); err != nil {
		return nil, err
	}

	entrantIDs := make([]int, len(teams))
	for i, team := range teams {
		if err := tx.QueryRow(ctx,
			`INSERT INTO tournament_entrants (tournament_id, seed) VALUES ($1, $2) RETURNING id`, id, i+1).Scan(&entrantIDs[i]); err != nil {
			return nil, err
		}
		for _, playerID := range team {
			if _, err := tx.Exec(ctx,
				`INSERT INTO tournament_entrant_players (entrant_id, tournament_id, player_id) VALUES ($1, $2, $3)`,
				entrantIDs[i], id, playerID); err != nil {
				return nil, err
			}
		}
	}

	var matches []tournament.Match
	if format == tournament.FormatKnockout {
		matches = tournament.Knockout(entrantIDs)
		if req.ThirdPlace {
			matches = tournament.AddThirdPlace(matches)
		}
	} else {
		matches = tournament.RoundRobinMatches(entrantIDs)
	}
	if err := insertMatches(ctx, tx, id, matches); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, id)
}

// seedByRating orders teams by average current rating, best first. Ties keep
// the order they were given in.
func seedByRating(ctx context.Context, tx pgx.Tx, teams [][]int) ([][]int, error) {
	var ids []int
	for _, t := range teams {
		ids = append(ids, t...)
	}
	rows, err := tx.Query(ctx, `SELECT id, rating FROM players WHERE id = ANY($1::int[])`, ids)
	if err != nil {
		return nil, err
	}
	rating := make(map[int]int)
	for rows.Next() {
		var id, r int
		if err := rows.Scan(&id, &r); err != nil {
			rows.Close()
			return nil, err
		}
		rating[id] = r
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	avg := func(t []int) float64 {
		sum := 0
		for _, id := range t {
			sum += rating[id]
		}
		return float64(sum) / float64(len(t))
	}
	out := append([][]int(nil), teams...)
	sort.SliceStable(out, func(i, j int) bool { return avg(out[i]) > avg(out[j]) })
	return out, nil
}

func insertMatches(ctx context.Context, tx pgx.Tx, tournamentID int, ms []tournament.Match) error {
	for i := range ms {
		m := &ms[i]
		if err := tx.QueryRow(ctx, `
			INSERT INTO tournament_matches (tournament_id, stage, round, slot, entrant_a, entrant_b, winner, bye)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
			tournamentID, string(m.Stage), m.Round, m.Slot, nullID(m.A), nullID(m.B), nullID(m.Winner), m.Bye,
		).Scan(&m.ID); err != nil {
			return err
		}
	}
	return nil
}

// --- read ---

func (r *Repository) GetTournament(ctx context.Context, id int) (*models.TournamentDetail, error) {
	st, err := loadTournament(ctx, r.db, id)
	if err != nil {
		return nil, err
	}
	return buildDetail(st), nil
}

// ListTournaments returns tournaments, unfinished ones first, newest first.
// Archived ones are left out unless includeArchived is true.
func (r *Repository) ListTournaments(ctx context.Context, includeArchived bool) ([]models.Tournament, error) {
	rows, err := r.db.Query(ctx,
		`SELECT id FROM tournaments WHERE $1 OR archived_at IS NULL ORDER BY created_at DESC, id DESC`, includeArchived)
	if err != nil {
		return nil, err
	}
	var ids []int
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

	// One load per tournament: simple, and fine for the handful a group runs.
	out := make([]models.Tournament, 0, len(ids))
	for _, id := range ids {
		st, err := loadTournament(ctx, r.db, id)
		if err != nil {
			return nil, err
		}
		out = append(out, buildDetail(st).Tournament)
	}
	sort.SliceStable(out, func(i, j int) bool { return !out[i].Finished && out[j].Finished })
	return out, nil
}

func loadTournament(ctx context.Context, q querier, id int) (*tournamentState, error) {
	st := &tournamentState{ID: id, PlayedAt: make(map[int]time.Time), RotatingPlayedAt: make(map[int]time.Time)}
	var format, stage string
	err := q.QueryRow(ctx,
		`SELECT name, game_type, format, advance_count, stage, version, created_at, archived_at, rounds, third_place FROM tournaments WHERE id = $1`, id,
	).Scan(&st.Name, &st.GameType, &format, &st.AdvanceCount, &stage, &st.Version, &st.CreatedAt, &st.ArchivedAt, &st.Rounds, &st.ThirdPlace)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("tournament not found")
	}
	if err != nil {
		return nil, err
	}
	st.Format, st.Stage = tournament.Format(format), tournament.Stage(stage)
	if st.Format == tournament.FormatRotatingPartners {
		if err := loadRotating(ctx, q, st); err != nil {
			return nil, err
		}
	}

	rows, err := q.Query(ctx, `
		SELECT e.id, e.seed, p.id, p.name
		FROM tournament_entrants e
		JOIN tournament_entrant_players ep ON ep.entrant_id = e.id
		JOIN players p ON p.id = ep.player_id
		WHERE e.tournament_id = $1
		ORDER BY e.seed, p.name, p.id`, id)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var eid, seed int
		var p models.EntrantPlayer
		if err := rows.Scan(&eid, &seed, &p.ID, &p.Name); err != nil {
			rows.Close()
			return nil, err
		}
		if n := len(st.Entrants); n == 0 || st.Entrants[n-1].ID != eid {
			st.Entrants = append(st.Entrants, tournamentEntrant{ID: eid, Seed: seed})
		}
		last := &st.Entrants[len(st.Entrants)-1]
		last.Players = append(last.Players, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = q.Query(ctx, `
		SELECT m.id, m.stage, m.round, m.slot,
		       COALESCE(m.entrant_a, 0), COALESCE(m.entrant_b, 0), COALESCE(m.winner, 0),
		       m.bye, COALESCE(m.game_id, 0), m.score_recorded,
		       COALESCE(sc.a, 0), COALESCE(sc.b, 0), g.played_at
		FROM tournament_matches m
		LEFT JOIN games g ON g.id = m.game_id
		LEFT JOIN LATERAL (
			SELECT MAX(score) FILTER (WHERE team = 1) AS a, MAX(score) FILTER (WHERE team = 2) AS b
			FROM game_participants WHERE game_id = m.game_id
		) sc ON TRUE
		WHERE m.tournament_id = $1
		ORDER BY CASE m.stage WHEN 'round_robin' THEN 0 ELSE 1 END, m.round, m.slot`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m tournament.Match
		var stage string
		var playedAt *time.Time
		if err := rows.Scan(&m.ID, &stage, &m.Round, &m.Slot, &m.A, &m.B, &m.Winner,
			&m.Bye, &m.GameID, &m.ScoreRecorded, &m.ScoreA, &m.ScoreB, &playedAt); err != nil {
			return nil, err
		}
		m.Stage = tournament.Stage(stage)
		st.Matches = append(st.Matches, m)
		if playedAt != nil {
			st.PlayedAt[m.ID] = *playedAt
		}
	}
	return st, rows.Err()
}

func buildDetail(st *tournamentState) *models.TournamentDetail {
	d := &models.TournamentDetail{
		Tournament: models.Tournament{
			ID: st.ID, Name: st.Name, GameType: st.GameType, Format: string(st.Format),
			AdvanceCount: st.AdvanceCount, Stage: string(st.Stage), Version: st.Version,
			CreatedAt: st.CreatedAt, EntrantCount: len(st.Entrants), ArchivedAt: st.ArchivedAt,
			Rounds: st.Rounds, ThirdPlace: st.ThirdPlace,
		},
		Entrants:     make([]models.TournamentEntrant, 0, len(st.Entrants)),
		Matches:      make([]models.TournamentMatch, 0, len(st.Matches)),
		Standings:    []models.TournamentStanding{},
		NextMatchIDs: []int{},
		SitsOut:      []models.RoundSitOut{},

		Players:              []models.RosterPlayer{},
		RotatingMatches:      []models.RotatingMatch{},
		PlayerStandings:      []models.PlayerStanding{},
		RotatingSitsOut:      []models.RotatingSitOut{},
		NextRotatingMatchIDs: []int{},
	}

	names := make(map[int]string, len(st.Entrants))
	for _, e := range st.Entrants {
		parts := make([]string, len(e.Players))
		for i, p := range e.Players {
			parts[i] = p.Name
		}
		names[e.ID] = strings.Join(parts, " + ")
		d.Entrants = append(d.Entrants, models.TournamentEntrant{ID: e.ID, Seed: e.Seed, Name: names[e.ID], Players: e.Players})
	}

	koRounds := tournament.Rounds(st.Matches)
	for _, m := range st.Matches {
		tm := models.TournamentMatch{
			ID: m.ID, Stage: string(m.Stage), Round: m.Round, Slot: m.Slot,
			Label:    tournament.Label(m, koRounds),
			EntrantA: nullID(m.A), EntrantB: nullID(m.B), Winner: nullID(m.Winner),
			Bye: m.Bye, GameID: nullID(m.GameID), ScoreRecorded: m.ScoreRecorded,
		}
		if m.GameID != 0 {
			a, b := m.ScoreA, m.ScoreB
			tm.ScoreA, tm.ScoreB = &a, &b
			if t, ok := st.PlayedAt[m.ID]; ok {
				t := t
				tm.PlayedAt = &t
			}
		}
		d.Matches = append(d.Matches, tm)
	}

	var standings []tournament.Standing
	if st.Format.HasRoundRobin() {
		standings = tournament.Standings(st.entrantIDs(), st.Matches)
		for i, s := range standings {
			d.Standings = append(d.Standings, models.TournamentStanding{
				EntrantID: s.Entrant, Rank: s.Rank, Played: s.Played, Wins: s.Wins, Losses: s.Losses,
				ScoreFor: s.ScoreFor, ScoreAgainst: s.ScoreAgainst, ScoreDifference: s.ScoreDifference(),
				Unscored: s.Unscored, Tiebreak: s.Tiebreak,
				Qualifies: st.AdvanceCount != nil && i < *st.AdvanceCount,
			})
		}
		sits := tournament.SitsOut(st.entrantIDs(), st.Matches)
		for round, e := range sits {
			d.SitsOut = append(d.SitsOut, models.RoundSitOut{Round: round, EntrantID: e})
		}
		sort.Slice(d.SitsOut, func(i, j int) bool { return d.SitsOut[i].Round < d.SitsOut[j].Round })
	}

	for _, i := range tournament.Playable(st.Matches, st.Stage) {
		d.NextMatchIDs = append(d.NextMatchIDs, st.Matches[i].ID)
	}

	if st.Format == tournament.FormatRoundRobinKnockout && st.Stage == tournament.StageRoundRobin {
		d.KnockoutPreview = knockoutPreview(st, standings)
	}

	if st.Format == tournament.FormatRotatingPartners {
		buildRotatingDetail(st, d)
	}

	// Finished and champion.
	switch {
	case st.Stage == tournament.StageKnockout:
		if c := tournament.Champion(st.Matches); c != 0 {
			d.ChampionEntrantID = &c
			d.Finished = tournament.AllDecided(st.Matches, tournament.StageKnockout)
		}
		if third := tournament.ThirdPlace(st.Matches); third != 0 {
			d.ThirdPlaceEntrantID = &third
			d.ThirdPlaceName = names[third]
		}
	case st.Format == tournament.FormatRoundRobin && tournament.AllDecided(st.Matches, tournament.StageRoundRobin):
		d.Finished = true
		if len(standings) > 0 && (len(standings) == 1 || standings[0].Rank != standings[1].Rank) {
			c := standings[0].Entrant
			d.ChampionEntrantID = &c
		}
	}
	if d.ChampionEntrantID != nil {
		d.ChampionName = names[*d.ChampionEntrantID]
	}
	return d
}

func knockoutPreview(st *tournamentState, standings []tournament.Standing) *models.KnockoutPreview {
	p := &models.KnockoutPreview{}
	if left := tournament.Remaining(st.Matches, tournament.StageRoundRobin); left > 0 {
		p.Blocked = fmt.Sprintf("%d round robin match(es) still to play", left)
		return p
	}
	quals, err := tournament.Qualifiers(standings, *st.AdvanceCount)
	var tie *tournament.TieError
	if errors.As(err, &tie) {
		p.Blocked = "teams are tied for the last knockout place; add scores to their games to break the tie"
		p.Tied = tie.Entrants
		return p
	}
	p.Ready = true
	p.Qualifiers = quals
	for _, m := range tournament.Knockout(quals) {
		if m.Round == 1 {
			p.Pairings = append(p.Pairings, models.Pairing{EntrantA: nullID(m.A), EntrantB: nullID(m.B)})
		}
	}
	return p
}

// --- results ---

// ResultOptions control corrections and undos that would clear later matches.
type ResultOptions struct {
	Preview bool // report what would change, save nothing
	Confirm bool // allow clearing later matches that were already played
}

// RecordResult enters the result of a match that hasn't been played yet.
func (r *Repository) RecordResult(ctx context.Context, tournamentID, matchID int, req models.MatchResultRequest) (*models.TournamentDetail, error) {
	tx, st, i, err := r.beginMatchWrite(ctx, tournamentID, matchID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	m := st.Matches[i]
	if m.Stage != st.Stage {
		return nil, conflict("the knockout has started, so round robin results are locked")
	}
	if m.Bye {
		return nil, invalid("this match is a bye; there is nothing to play")
	}
	if m.Winner != 0 {
		return nil, conflict("this match already has a result; correct it instead")
	}
	if m.A == 0 || m.B == 0 {
		return nil, conflict("this match is waiting for earlier results")
	}
	scoreA, scoreB, recorded, err := resultScores(m, req)
	if err != nil {
		return nil, err
	}

	gameID, err := insertGame(ctx, tx, st.GameType, []models.CreateGameTeam{
		{PlayerIDs: st.playerIDs(m.A), Score: scoreA},
		{PlayerIDs: st.playerIDs(m.B), Score: scoreB},
	}, nil, &st.ID)
	if err != nil {
		return nil, err
	}

	after := cloneMatches(st.Matches)
	after[i].Winner, after[i].GameID, after[i].ScoreRecorded = req.WinnerEntrantID, gameID, recorded
	tournament.Advance(after, i)

	if err := r.finishMatchWrite(ctx, tx, st, after, nil); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, tournamentID)
}

// CorrectResult changes a recorded result. Same winner: only the scores change.
// New winner in a knockout: later matches played with the old winner are
// cleared, which needs opts.Confirm (use opts.Preview to see them first).
func (r *Repository) CorrectResult(ctx context.Context, tournamentID, matchID int, req models.MatchResultRequest, opts ResultOptions) (*models.ResultChange, error) {
	tx, st, i, err := r.beginMatchWrite(ctx, tournamentID, matchID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	m := st.Matches[i]
	if m.Bye {
		return nil, invalid("this match is a bye; there is no result to correct")
	}
	if m.Winner == 0 {
		return nil, conflict("this match has no result yet")
	}
	if m.Stage == tournament.StageRoundRobin && st.Stage == tournament.StageKnockout {
		return nil, conflict("the knockout has started, so round robin results are locked")
	}
	scoreA, scoreB, recorded, err := resultScores(m, req)
	if err != nil {
		return nil, err
	}

	after := cloneMatches(st.Matches)
	var cleared []int
	if req.WinnerEntrantID != m.Winner {
		cleared = tournament.Unwind(after, i)
	}
	change := &models.ResultChange{Undone: describe(st, cleared)}
	if opts.Preview {
		return change, nil
	}
	if len(cleared) > 0 && !opts.Confirm {
		return nil, conflictWith(change, "changing the winner undoes %d later match(es); confirm to continue", len(cleared))
	}

	after[i].Winner, after[i].ScoreRecorded = req.WinnerEntrantID, recorded
	tournament.Advance(after, i)
	if _, err := setGameScores(ctx, tx, m.GameID, scoreA, scoreB); err != nil {
		return nil, err
	}
	if err := r.finishMatchWrite(ctx, tx, st, after, gamesOf(st, cleared)); err != nil {
		return nil, err
	}

	change.Applied = true
	if change.Tournament, err = r.GetTournament(ctx, tournamentID); err != nil {
		return nil, err
	}
	return change, nil
}

// UndoResult removes a match's result and its game. Later matches played with
// that winner are cleared too, which needs opts.Confirm.
func (r *Repository) UndoResult(ctx context.Context, tournamentID, matchID int, opts ResultOptions) (*models.ResultChange, error) {
	tx, st, i, err := r.beginMatchWrite(ctx, tournamentID, matchID)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	m := st.Matches[i]
	if m.Bye {
		return nil, invalid("this match is a bye; there is no result to undo")
	}
	if m.Winner == 0 {
		return nil, conflict("this match has no result to undo")
	}
	if m.Stage == tournament.StageRoundRobin && st.Stage == tournament.StageKnockout {
		return nil, conflict("the knockout has started, so round robin results are locked")
	}

	after := cloneMatches(st.Matches)
	cleared := tournament.Unwind(after, i)
	change := &models.ResultChange{Undone: describe(st, cleared)}
	if opts.Preview {
		return change, nil
	}
	if len(cleared) > 0 && !opts.Confirm {
		return nil, conflictWith(change, "undoing this result also undoes %d later match(es); confirm to continue", len(cleared))
	}

	after[i].Winner, after[i].GameID, after[i].ScoreRecorded = 0, 0, false
	deleteGames := append([]int{m.GameID}, gamesOf(st, cleared)...)
	if err := r.finishMatchWrite(ctx, tx, st, after, deleteGames); err != nil {
		return nil, err
	}

	change.Applied = true
	if change.Tournament, err = r.GetTournament(ctx, tournamentID); err != nil {
		return nil, err
	}
	return change, nil
}

// StartKnockout ends the round robin of a round_robin_knockout event and
// builds the bracket from the top teams. For rotating_partners it starts the
// final once every round is played.
func (r *Repository) StartKnockout(ctx context.Context, tournamentID int) (*models.TournamentDetail, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if err := LockRatings(ctx, tx); err != nil {
		return nil, err
	}
	st, err := loadTournament(ctx, tx, tournamentID)
	if err != nil {
		return nil, err
	}
	if st.ArchivedAt != nil {
		return nil, errArchived
	}
	if st.Format == tournament.FormatRotatingPartners {
		if err := startRotatingFinal(ctx, tx, st); err != nil {
			return nil, err
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, err
		}
		return r.GetTournament(ctx, tournamentID)
	}
	if st.Format != tournament.FormatRoundRobinKnockout {
		return nil, conflict("this tournament has no knockout stage")
	}
	if st.Stage == tournament.StageKnockout {
		return nil, conflict("the knockout has already started")
	}
	p := knockoutPreview(st, tournament.Standings(st.entrantIDs(), st.Matches))
	if !p.Ready {
		if len(p.Tied) > 0 {
			return nil, conflictWith(map[string]any{"tied_entrant_ids": p.Tied}, "%s", p.Blocked)
		}
		return nil, conflict("finish the round robin first: %s", p.Blocked)
	}

	bracket := tournament.Knockout(p.Qualifiers)
	if st.ThirdPlace {
		bracket = tournament.AddThirdPlace(bracket)
	}
	if err := insertMatches(ctx, tx, st.ID, bracket); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET stage = 'knockout', version = version + 1 WHERE id = $1`, st.ID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetTournament(ctx, tournamentID)
}

var errArchived = &Error{Kind: ErrConflict, Message: "this tournament is archived; restore it to make changes"}

// SetTournamentArchived archives or restores a tournament. Its games are not
// touched, so ratings don't change.
func (r *Repository) SetTournamentArchived(ctx context.Context, tournamentID int, archived bool) (*models.TournamentDetail, error) {
	q := `UPDATE tournaments SET archived_at = NULL, version = version + 1 WHERE id = $1`
	if archived {
		q = `UPDATE tournaments SET archived_at = COALESCE(archived_at, NOW()), version = version + 1 WHERE id = $1`
	}
	tag, err := r.db.Exec(ctx, q, tournamentID)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, notFound("tournament not found")
	}
	return r.GetTournament(ctx, tournamentID)
}

// DeleteTournament removes a tournament and its games, then replays ratings.
func (r *Repository) DeleteTournament(ctx context.Context, tournamentID int) error {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := LockRatings(ctx, tx); err != nil {
		return err
	}
	if _, err := loadTournament(ctx, tx, tournamentID); err != nil {
		return err
	}
	// Order matters: matches reference games, games reference the tournament.
	for _, q := range []string{
		`DELETE FROM tournament_rotating_matches WHERE tournament_id = $1`,
		`DELETE FROM tournament_matches WHERE tournament_id = $1`,
		`DELETE FROM games WHERE tournament_id = $1`,
		`DELETE FROM tournaments WHERE id = $1`,
	} {
		if _, err := tx.Exec(ctx, q, tournamentID); err != nil {
			return err
		}
	}
	if err := Replay(ctx, tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// --- helpers ---

// beginMatchWrite opens a transaction, takes the ratings lock and loads the
// tournament. The caller must roll back the returned transaction.
func (r *Repository) beginMatchWrite(ctx context.Context, tournamentID, matchID int) (pgx.Tx, *tournamentState, int, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, nil, 0, err
	}
	fail := func(err error) (pgx.Tx, *tournamentState, int, error) {
		tx.Rollback(ctx)
		return nil, nil, 0, err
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
	i := st.matchIndex(matchID)
	if i < 0 {
		return fail(notFound("match not found"))
	}
	return tx, st, i, nil
}

// finishMatchWrite saves changed matches, deletes the given games, bumps the
// version, replays ratings and commits.
func (r *Repository) finishMatchWrite(ctx context.Context, tx pgx.Tx, st *tournamentState, after []tournament.Match, deleteGames []int) error {
	for i := range after {
		b, a := st.Matches[i], after[i]
		if b.A == a.A && b.B == a.B && b.Winner == a.Winner && b.GameID == a.GameID && b.ScoreRecorded == a.ScoreRecorded {
			continue
		}
		if _, err := tx.Exec(ctx, `
			UPDATE tournament_matches
			SET entrant_a = $2, entrant_b = $3, winner = $4, game_id = $5, score_recorded = $6
			WHERE id = $1`,
			a.ID, nullID(a.A), nullID(a.B), nullID(a.Winner), nullID(a.GameID), a.ScoreRecorded); err != nil {
			return err
		}
	}
	// Games go after the matches stop pointing at them.
	if len(deleteGames) > 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM games WHERE id = ANY($1::int[])`, deleteGames); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE tournaments SET version = version + 1 WHERE id = $1`, st.ID); err != nil {
		return err
	}
	if err := Replay(ctx, tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// resultScores validates a result and returns the scores to store for the
// game (A's first) and whether they were entered.
func resultScores(m tournament.Match, req models.MatchResultRequest) (int, int, bool, error) {
	if !m.Has(req.WinnerEntrantID) {
		return 0, 0, false, invalid("the winner must be one of the two teams in this match")
	}
	winnerIsA := req.WinnerEntrantID == m.A
	switch {
	case req.ScoreA == nil && req.ScoreB == nil:
		if winnerIsA {
			return winnerOnlyScore, 0, false, nil
		}
		return 0, winnerOnlyScore, false, nil
	case req.ScoreA == nil || req.ScoreB == nil:
		return 0, 0, false, invalid("enter both scores, or neither")
	}
	a, b := *req.ScoreA, *req.ScoreB
	if err := validateScores(a, b); err != nil {
		return 0, 0, false, err
	}
	if (a > b) != winnerIsA {
		return 0, 0, false, invalid("the winner must have the higher score")
	}
	return a, b, true, nil
}

func describe(st *tournamentState, cleared []int) []models.UndoneMatch {
	out := []models.UndoneMatch{}
	rounds := tournament.Rounds(st.Matches)
	for _, i := range cleared {
		m := st.Matches[i] // state before the change
		out = append(out, models.UndoneMatch{
			MatchID: m.ID, Label: tournament.Label(m, rounds),
			EntrantA: nullID(m.A), EntrantB: nullID(m.B), Winner: nullID(m.Winner),
		})
	}
	return out
}

func gamesOf(st *tournamentState, idx []int) []int {
	var out []int
	for _, i := range idx {
		if g := st.Matches[i].GameID; g != 0 {
			out = append(out, g)
		}
	}
	return out
}

func cloneMatches(ms []tournament.Match) []tournament.Match {
	return append([]tournament.Match(nil), ms...)
}

func nullID(id int) *int {
	if id == 0 {
		return nil
	}
	return &id
}
