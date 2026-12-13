package repository_test

import (
	"context"
	"errors"
	"testing"

	"github.com/sassoonkuyumcian/foosball-elo/internal/elo"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
	"github.com/sassoonkuyumcian/foosball-elo/internal/testdb"
)

func intp(n int) *int { return &n }

// winResult is a complete result for m: the winner gets 10, the other team 0.
func winResult(m models.TournamentMatch, winner int) models.MatchResultRequest {
	req := models.MatchResultRequest{WinnerEntrantID: winner, ScoreA: intp(0), ScoreB: intp(10)}
	if m.EntrantA != nil && winner == *m.EntrantA {
		req.ScoreA, req.ScoreB = intp(10), intp(0)
	}
	return req
}

func singlesTeams(ids []int) [][]int {
	out := make([][]int, len(ids))
	for i, id := range ids {
		out[i] = []int{id}
	}
	return out
}

func createTournament(t *testing.T, repo *repository.Repository, req models.CreateTournamentRequest) *models.TournamentDetail {
	t.Helper()
	d, err := repo.CreateTournament(context.Background(), req)
	if err != nil {
		t.Fatalf("create tournament: %v", err)
	}
	return d
}

func matchByID(t *testing.T, d *models.TournamentDetail, id int) models.TournamentMatch {
	t.Helper()
	for _, m := range d.Matches {
		if m.ID == id {
			return m
		}
	}
	t.Fatalf("match %d not found", id)
	return models.TournamentMatch{}
}

func matchByLabel(t *testing.T, d *models.TournamentDetail, label string) models.TournamentMatch {
	t.Helper()
	for _, m := range d.Matches {
		if m.Label == label {
			return m
		}
	}
	t.Fatalf("match %q not found", label)
	return models.TournamentMatch{}
}

// record enters a result where side A wins (or B when aWins is false).
func record(t *testing.T, repo *repository.Repository, d *models.TournamentDetail, matchID int, aWins bool) *models.TournamentDetail {
	t.Helper()
	m := matchByID(t, d, matchID)
	w := *m.EntrantB
	if aWins {
		w = *m.EntrantA
	}
	out, err := repo.RecordResult(context.Background(), d.ID, matchID, winResult(m, w))
	if err != nil {
		t.Fatalf("record %s: %v", m.Label, err)
	}
	return out
}

// playAll plays every playable match in the current stage, side A winning.
func playAll(t *testing.T, repo *repository.Repository, d *models.TournamentDetail) *models.TournamentDetail {
	t.Helper()
	for len(d.NextMatchIDs) > 0 {
		d = record(t, repo, d, d.NextMatchIDs[0], true)
	}
	return d
}

// playBySeed plays every playable match, the better seed (lower entrant id) winning.
func playBySeed(t *testing.T, repo *repository.Repository, d *models.TournamentDetail) *models.TournamentDetail {
	t.Helper()
	for len(d.NextMatchIDs) > 0 {
		m := matchByID(t, d, d.NextMatchIDs[0])
		d = record(t, repo, d, m.ID, *m.EntrantA < *m.EntrantB)
	}
	return d
}

// assertRatingsMatchReplay checks stored ratings equal a fresh replay of every game.
func assertRatingsMatchReplay(t *testing.T, repo *repository.Repository, players []int) {
	t.Helper()
	ctx := context.Background()
	games, err := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 200})
	if err != nil {
		t.Fatal(err)
	}
	var ordered []elo.Game
	for i := len(games) - 1; i >= 0; i-- {
		g := elo.Game{ID: games[i].ID}
		for _, p := range games[i].Players {
			g.Participants = append(g.Participants, elo.Participant{PlayerID: p.PlayerID, Team: p.Team, Score: p.Score})
		}
		ordered = append(ordered, g)
	}
	want := elo.Replay(ordered)
	for _, id := range players {
		w, ok := want.Ratings[id]
		if !ok {
			w = elo.InitialRating
		}
		if got := rating(t, repo, id); got != w {
			t.Fatalf("player %d rating = %d, replay says %d", id, got, w)
		}
	}
}

func countGames(t *testing.T, repo *repository.Repository) int {
	t.Helper()
	games, err := repo.ListGames(context.Background(), repository.ListGamesOptions{Limit: 200})
	if err != nil {
		t.Fatal(err)
	}
	return len(games)
}

func TestRoundRobinThenKnockoutFullEvent(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 5)
	d := createTournament(t, repo, models.CreateTournamentRequest{
		Name: "Office Cup", GameType: "singles", Format: "round_robin_knockout",
		AdvanceCount: intp(4), Teams: singlesTeams(ids),
	})

	if d.Stage != "round_robin" || len(d.Entrants) != 5 || len(d.Matches) != 10 {
		t.Fatalf("stage=%s entrants=%d matches=%d", d.Stage, len(d.Entrants), len(d.Matches))
	}
	if d.Entrants[0].Name != "P1" || d.Entrants[0].Seed != 1 {
		t.Fatalf("seeding should follow the given order for round robin: %+v", d.Entrants[0])
	}
	if len(d.SitsOut) != 5 || len(d.NextMatchIDs) != 10 {
		t.Fatalf("sits out=%d next=%d", len(d.SitsOut), len(d.NextMatchIDs))
	}
	if d.KnockoutPreview == nil || d.KnockoutPreview.Ready {
		t.Fatalf("preview before the round robin is done = %+v", d.KnockoutPreview)
	}
	if _, err := repo.StartKnockout(ctx, d.ID); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("start knockout early: err = %v, want conflict", err)
	}

	startVersion := d.Version
	d = playBySeed(t, repo, d)
	if d.Version != startVersion+10 {
		t.Fatalf("version = %d, want %d", d.Version, startVersion+10)
	}
	if d.Finished {
		t.Fatal("round robin of a combined event is not the end")
	}
	for _, s := range d.Standings {
		if s.Played != 4 || s.Wins+s.Losses != 4 || s.Unscored != 0 {
			t.Fatalf("standing = %+v", s)
		}
	}
	if !d.KnockoutPreview.Ready || len(d.KnockoutPreview.Qualifiers) != 4 || len(d.KnockoutPreview.Pairings) != 2 {
		t.Fatalf("preview = %+v", d.KnockoutPreview)
	}
	qualifies := 0
	for _, s := range d.Standings {
		if s.Qualifies {
			qualifies++
		}
	}
	if qualifies != 4 {
		t.Fatalf("qualifying rows = %d, want 4", qualifies)
	}

	d, err := repo.StartKnockout(ctx, d.ID)
	if err != nil {
		t.Fatalf("start knockout: %v", err)
	}
	if d.Stage != "knockout" || d.KnockoutPreview != nil {
		t.Fatalf("stage=%s preview=%v", d.Stage, d.KnockoutPreview)
	}
	if _, err := repo.StartKnockout(ctx, d.ID); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("second start: err = %v", err)
	}

	// Round robin results are locked once the knockout starts.
	rrMatch := d.Matches[0]
	if rrMatch.Stage != "round_robin" {
		t.Fatalf("first match stage = %s", rrMatch.Stage)
	}
	if _, err := repo.CorrectResult(ctx, d.ID, rrMatch.ID, winResult(rrMatch, *rrMatch.Winner), repository.ResultOptions{}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("correct locked round robin: err = %v", err)
	}

	// Seeds come from the final table: 1st v 4th and 2nd v 3rd.
	sf1 := matchByLabel(t, d, "Semifinal 1")
	if *sf1.EntrantA != d.Standings[0].EntrantID || *sf1.EntrantB != d.Standings[3].EntrantID {
		t.Fatalf("SF1 = %d v %d, want table 1st v 4th", *sf1.EntrantA, *sf1.EntrantB)
	}
	d = playAll(t, repo, d)
	if !d.Finished || d.ChampionEntrantID == nil || d.ChampionName == "" {
		t.Fatalf("finished=%v champion=%v %q", d.Finished, d.ChampionEntrantID, d.ChampionName)
	}
	if got := countGames(t, repo); got != 13 {
		t.Fatalf("games = %d, want 10 round robin + 3 knockout", got)
	}
	assertRatingsMatchReplay(t, repo, ids)

	// Games are tagged with the tournament.
	games, _ := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 1})
	if games[0].TournamentID == nil || *games[0].TournamentID != d.ID {
		t.Fatalf("game tournament_id = %v", games[0].TournamentID)
	}

	list, err := repo.ListTournaments(ctx, false)
	if err != nil || len(list) != 1 || !list[0].Finished || list[0].EntrantCount != 5 {
		t.Fatalf("list = %+v (err %v)", list, err)
	}
}

func TestKnockoutFormatSeedsByRatingAndGivesByes(t *testing.T) {
	repo, _ := setup(t)
	ids := addPlayers(t, repo, 3)
	mustCreate(t, repo, singles(ids[2], ids[0], 10, 0)) // P3 rated highest, P1 lowest

	d := createTournament(t, repo, models.CreateTournamentRequest{
		Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids),
	})
	if d.Stage != "knockout" || len(d.Matches) != 3 {
		t.Fatalf("stage=%s matches=%d", d.Stage, len(d.Matches))
	}
	if d.Entrants[0].Players[0].ID != ids[2] {
		t.Fatalf("top seed = %+v, want the highest rated player", d.Entrants[0])
	}
	byes := 0
	for _, m := range d.Matches {
		if m.Bye {
			byes++
		}
	}
	if byes != 1 {
		t.Fatalf("byes = %d, want 1", byes)
	}
	// The bye can't be played or undone.
	for _, m := range d.Matches {
		if m.Bye {
			if _, err := repo.RecordResult(context.Background(), d.ID, m.ID, winResult(m, *m.EntrantA)); !errors.Is(err, repository.ErrInvalid) {
				t.Fatalf("record bye: err = %v", err)
			}
			if _, err := repo.UndoResult(context.Background(), d.ID, m.ID, repository.ResultOptions{}); !errors.Is(err, repository.ErrInvalid) {
				t.Fatalf("undo bye: err = %v", err)
			}
		}
	}
	d = playAll(t, repo, d)
	if !d.Finished {
		t.Fatal("expected finished")
	}
}

func TestDoublesTournamentRecordsTeamGames(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{
		Name: "Doubles", GameType: "doubles", Format: "round_robin",
		Teams: [][]int{{ids[0], ids[1]}, {ids[2], ids[3]}},
	})
	if d.Entrants[0].Name != "P1 + P2" {
		t.Fatalf("entrant name = %q", d.Entrants[0].Name)
	}
	d = record(t, repo, d, d.NextMatchIDs[0], true)
	if !d.Finished || d.ChampionEntrantID == nil {
		t.Fatalf("finished=%v champion=%v", d.Finished, d.ChampionEntrantID)
	}
	games, _ := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 5})
	if len(games) != 1 || games[0].GameType != "doubles" || len(games[0].Players) != 4 {
		t.Fatalf("games = %+v", games)
	}
	assertRatingsMatchReplay(t, repo, ids)
}

func TestRecordResultValidation(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "V", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	sf1 := matchByLabel(t, d, "Semifinal 1")
	final := matchByLabel(t, d, "Final")
	a := *sf1.EntrantA

	tests := []struct {
		name    string
		matchID int
		req     models.MatchResultRequest
		want    error
	}{
		{"winner not in match", sf1.ID, winResult(sf1, *matchByLabel(t, d, "Semifinal 2").EntrantA), repository.ErrInvalid},
		{"one score only", sf1.ID, models.MatchResultRequest{WinnerEntrantID: a, ScoreA: intp(10)}, repository.ErrInvalid},
		{"winner has lower score", sf1.ID, models.MatchResultRequest{WinnerEntrantID: a, ScoreA: intp(3), ScoreB: intp(10)}, repository.ErrInvalid},
		{"tied score", sf1.ID, models.MatchResultRequest{WinnerEntrantID: a, ScoreA: intp(5), ScoreB: intp(5)}, repository.ErrInvalid},
		{"final waits for semis", final.ID, winResult(final, 1), repository.ErrConflict},
		{"unknown match", 99999, winResult(sf1, a), repository.ErrNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := repo.RecordResult(ctx, d.ID, tt.matchID, tt.req); !errors.Is(err, tt.want) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
		})
	}
	if _, err := repo.RecordResult(ctx, 99999, sf1.ID, winResult(sf1, a)); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("unknown tournament: err = %v", err)
	}

	d2, err := repo.RecordResult(ctx, d.ID, sf1.ID, models.MatchResultRequest{WinnerEntrantID: a, ScoreA: intp(10), ScoreB: intp(7)})
	if err != nil {
		t.Fatal(err)
	}
	got := matchByID(t, d2, sf1.ID)
	if !got.ScoreRecorded || *got.ScoreA != 10 || *got.ScoreB != 7 || got.PlayedAt == nil {
		t.Fatalf("recorded match = %+v", got)
	}
	if _, err := repo.RecordResult(ctx, d.ID, sf1.ID, winResult(sf1, a)); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("record twice: err = %v", err)
	}
	if countGames(t, repo) != 1 {
		t.Fatal("rejected results must not create games")
	}
}

func TestCorrectSameWinnerChangesScoresOnly(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "C", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	d = playAll(t, repo, d)
	sf1 := matchByLabel(t, d, "Semifinal 1")

	change, err := repo.CorrectResult(ctx, d.ID, sf1.ID, models.MatchResultRequest{WinnerEntrantID: *sf1.Winner, ScoreA: intp(10), ScoreB: intp(8)}, repository.ResultOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !change.Applied || len(change.Undone) != 0 {
		t.Fatalf("change = %+v", change)
	}
	got := matchByID(t, change.Tournament, sf1.ID)
	if !got.ScoreRecorded || *got.ScoreB != 8 {
		t.Fatalf("match = %+v", got)
	}
	if !change.Tournament.Finished || countGames(t, repo) != 3 {
		t.Fatal("same-winner correction must not touch later matches")
	}
	assertRatingsMatchReplay(t, repo, ids)
}

// The organizer entered the wrong semifinal winner and the final was played.
func TestCorrectWinnerCascadesWithPreviewAndConfirm(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "X", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	d = playAll(t, repo, d)
	sf1, final := matchByLabel(t, d, "Semifinal 1"), matchByLabel(t, d, "Final")
	newWinner := *sf1.EntrantB
	req := winResult(sf1, newWinner)
	versionBefore := d.Version

	preview, err := repo.CorrectResult(ctx, d.ID, sf1.ID, req, repository.ResultOptions{Preview: true})
	if err != nil {
		t.Fatal(err)
	}
	if preview.Applied || len(preview.Undone) != 1 || preview.Undone[0].MatchID != final.ID || preview.Undone[0].Label != "Final" {
		t.Fatalf("preview = %+v", preview)
	}
	if countGames(t, repo) != 3 {
		t.Fatal("preview must not change anything")
	}

	_, err = repo.CorrectResult(ctx, d.ID, sf1.ID, req, repository.ResultOptions{})
	var re *repository.Error
	if !errors.As(err, &re) || !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("without confirm: err = %v, want conflict", err)
	}
	if details, ok := re.Details.(*models.ResultChange); !ok || len(details.Undone) != 1 {
		t.Fatalf("conflict details = %#v", re.Details)
	}

	change, err := repo.CorrectResult(ctx, d.ID, sf1.ID, req, repository.ResultOptions{Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	d = change.Tournament
	f := matchByID(t, d, final.ID)
	if f.Winner != nil || f.GameID != nil || *f.EntrantA != newWinner {
		t.Fatalf("final after correction = %+v", f)
	}
	if got := matchByID(t, d, sf1.ID); *got.Winner != newWinner || *got.ScoreB != 10 {
		t.Fatalf("SF1 after correction = %+v", got)
	}
	if d.Finished || countGames(t, repo) != 2 {
		t.Fatalf("finished=%v games=%d, want unfinished with the final's game deleted", d.Finished, countGames(t, repo))
	}
	if d.Version <= versionBefore {
		t.Fatal("version must increase")
	}
	if len(d.NextMatchIDs) != 1 || d.NextMatchIDs[0] != final.ID {
		t.Fatalf("next = %v, want the final", d.NextMatchIDs)
	}
	assertRatingsMatchReplay(t, repo, ids)
}

func TestUndoResult(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "U", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	sf1 := matchByLabel(t, d, "Semifinal 1")
	d = record(t, repo, d, sf1.ID, true)

	// Nothing later was played: undo needs no confirmation.
	change, err := repo.UndoResult(ctx, d.ID, sf1.ID, repository.ResultOptions{})
	if err != nil || !change.Applied || len(change.Undone) != 0 {
		t.Fatalf("undo = %+v err %v", change, err)
	}
	if m := matchByID(t, change.Tournament, sf1.ID); m.Winner != nil || m.GameID != nil {
		t.Fatalf("SF1 after undo = %+v", m)
	}
	if f := matchByLabel(t, change.Tournament, "Final"); f.EntrantA != nil {
		t.Fatalf("final still has the undone winner: %+v", f)
	}
	if countGames(t, repo) != 0 {
		t.Fatal("undo must delete the game")
	}
	if _, err := repo.UndoResult(ctx, d.ID, sf1.ID, repository.ResultOptions{}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("undo twice: err = %v", err)
	}

	// With the final played, undoing a semifinal needs confirmation.
	d = playAll(t, repo, change.Tournament)
	if _, err := repo.UndoResult(ctx, d.ID, sf1.ID, repository.ResultOptions{}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("undo with later match played: err = %v", err)
	}
	change, err = repo.UndoResult(ctx, d.ID, sf1.ID, repository.ResultOptions{Confirm: true})
	if err != nil || len(change.Undone) != 1 {
		t.Fatalf("confirmed undo = %+v err %v", change, err)
	}
	if countGames(t, repo) != 1 { // only SF2 remains
		t.Fatalf("games = %d, want 1", countGames(t, repo))
	}
	assertRatingsMatchReplay(t, repo, ids)
}

func TestRoundRobinWinnerChangeHasNoCascade(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 3)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "RR", GameType: "singles", Format: "round_robin", Teams: singlesTeams(ids)})
	d = playAll(t, repo, d)
	m := d.Matches[0]
	change, err := repo.CorrectResult(ctx, d.ID, m.ID, winResult(m, *m.EntrantB), repository.ResultOptions{})
	if err != nil || !change.Applied || len(change.Undone) != 0 {
		t.Fatalf("change = %+v err %v", change, err)
	}
	assertRatingsMatchReplay(t, repo, ids)
}

func TestTieForLastPlaceBlocksKnockout(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 3)
	d := createTournament(t, repo, models.CreateTournamentRequest{
		Name: "Tie", GameType: "singles", Format: "round_robin_knockout", AdvanceCount: intp(2), Teams: singlesTeams(ids),
	})
	e1, e2, e3 := d.Entrants[0].ID, d.Entrants[1].ID, d.Entrants[2].ID
	// A cycle with no scores: e1 beats e2, e2 beats e3, e3 beats e1.
	beats := map[[2]int]int{{e1, e2}: e1, {e2, e3}: e2, {e1, e3}: e3}
	winnerOf := func(m models.TournamentMatch) int {
		a, b := *m.EntrantA, *m.EntrantB
		if w, ok := beats[[2]int{a, b}]; ok {
			return w
		}
		return beats[[2]int{b, a}]
	}
	for _, m := range d.Matches {
		var err error
		if d, err = repo.RecordResult(ctx, d.ID, m.ID, winResult(m, winnerOf(m))); err != nil {
			t.Fatal(err)
		}
	}
	for _, s := range d.Standings {
		if s.Wins != 1 || s.Rank != 1 || s.Tiebreak != "tied" {
			t.Fatalf("standing = %+v, want a three-way tie", s)
		}
	}
	if d.KnockoutPreview.Ready || len(d.KnockoutPreview.Tied) != 3 {
		t.Fatalf("preview = %+v", d.KnockoutPreview)
	}
	_, err := repo.StartKnockout(ctx, d.ID)
	var re *repository.Error
	if !errors.As(err, &re) || !errors.Is(err, repository.ErrConflict) || re.Details == nil {
		t.Fatalf("start knockout with a tie: err = %v", err)
	}

	// Scores break it: e1 +1 -10, e2 -1 +1, e3 -1 +10, so e3 then e2 go through.
	scores := map[int][2]int{} // winner -> (winner score, loser score)
	scores[e1], scores[e2], scores[e3] = [2]int{10, 9}, [2]int{10, 9}, [2]int{10, 0}
	for _, m := range d.Matches {
		w := winnerOf(m)
		ws, ls := scores[w][0], scores[w][1]
		a, b := ws, ls
		if w == *m.EntrantB {
			a, b = ls, ws
		}
		if _, err := repo.CorrectResult(ctx, d.ID, m.ID, models.MatchResultRequest{WinnerEntrantID: w, ScoreA: &a, ScoreB: &b}, repository.ResultOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	d, err = repo.StartKnockout(ctx, d.ID)
	if err != nil {
		t.Fatalf("start knockout after scores: %v", err)
	}
	final := matchByLabel(t, d, "Final")
	if *final.EntrantA != e3 || *final.EntrantB != e2 {
		t.Fatalf("final = %d v %d, want %d v %d", *final.EntrantA, *final.EntrantB, e3, e2)
	}
}

func TestTournamentGamesCannotBeChangedFromGameHistory(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "G", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	d = playAll(t, repo, d)
	gameID := *d.Matches[0].GameID

	if err := repo.UpdateGame(ctx, gameID, intp(0), intp(10)); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("update: err = %v", err)
	}
	if err := repo.DeleteGame(ctx, gameID); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("delete: err = %v", err)
	}
}

func TestDeleteTournamentRemovesGamesAndReplays(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0)) // a game outside the tournament
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "D", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	playAll(t, repo, d)

	if err := repo.DeleteTournament(ctx, d.ID); err != nil {
		t.Fatal(err)
	}
	if countGames(t, repo) != 1 {
		t.Fatalf("games = %d, want only the standalone game", countGames(t, repo))
	}
	if got := rating(t, repo, ids[0]); got != 1524 {
		t.Fatalf("P1 rating = %d, want 1524 (standalone game only)", got)
	}
	if _, err := repo.GetTournament(ctx, d.ID); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("get deleted: err = %v", err)
	}
	if err := repo.DeleteTournament(ctx, d.ID); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("delete twice: err = %v", err)
	}
	assertRatingsMatchReplay(t, repo, ids)
}

func TestCreateTournamentValidation(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 5)
	if err := repo.SetArchived(ctx, ids[4], true); err != nil {
		t.Fatal(err)
	}
	ok := models.CreateTournamentRequest{Name: "T", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids[:2])}

	tests := []struct {
		name string
		mod  func(r *models.CreateTournamentRequest)
	}{
		{"blank name", func(r *models.CreateTournamentRequest) { r.Name = " " }},
		{"bad format", func(r *models.CreateTournamentRequest) { r.Format = "swiss" }},
		{"bad game type", func(r *models.CreateTournamentRequest) { r.GameType = "triples" }},
		{"one team", func(r *models.CreateTournamentRequest) { r.Teams = singlesTeams(ids[:1]) }},
		{"doubles team of one", func(r *models.CreateTournamentRequest) { r.GameType = "doubles" }},
		{"player twice", func(r *models.CreateTournamentRequest) { r.Teams = [][]int{{ids[0]}, {ids[0]}} }},
		{"unknown player", func(r *models.CreateTournamentRequest) { r.Teams = [][]int{{ids[0]}, {99999}} }},
		{"archived player", func(r *models.CreateTournamentRequest) { r.Teams = [][]int{{ids[0]}, {ids[4]}} }},
		{"combined without advance count", func(r *models.CreateTournamentRequest) { r.Format = "round_robin_knockout" }},
		{"advance count too high", func(r *models.CreateTournamentRequest) {
			r.Format, r.AdvanceCount = "round_robin_knockout", intp(3)
		}},
		{"advance count too low", func(r *models.CreateTournamentRequest) {
			r.Format, r.AdvanceCount = "round_robin_knockout", intp(1)
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := ok
			req.Teams = append([][]int(nil), ok.Teams...)
			tt.mod(&req)
			if _, err := repo.CreateTournament(ctx, req); !errors.Is(err, repository.ErrInvalid) {
				t.Fatalf("err = %v, want invalid", err)
			}
		})
	}
	list, _ := repo.ListTournaments(ctx, false)
	if len(list) != 0 {
		t.Fatalf("rejected requests created %d tournaments", len(list))
	}

	// Advance count is ignored for formats without a knockout stage after a round robin.
	req := ok
	req.AdvanceCount = intp(2)
	d, err := repo.CreateTournament(ctx, req)
	if err != nil || d.AdvanceCount != nil {
		t.Fatalf("knockout with advance count: %+v err %v", d, err)
	}
}

func TestPlayerInATournamentCannotBeDeleted(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)
	createTournament(t, repo, models.CreateTournamentRequest{Name: "P", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	if err := repo.DeletePlayer(ctx, ids[0]); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("err = %v, want conflict", err)
	}
}

func TestArchiveTournamentHidesItAndKeepsRatings(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "Old Cup", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	d = playAll(t, repo, d)
	other := createTournament(t, repo, models.CreateTournamentRequest{Name: "New Cup", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	before := map[int]int{}
	for _, id := range ids {
		before[id] = rating(t, repo, id)
	}

	archived, err := repo.SetTournamentArchived(ctx, d.ID, true)
	if err != nil || archived.ArchivedAt == nil {
		t.Fatalf("archive: %+v err %v", archived, err)
	}
	if archived.Version <= d.Version {
		t.Fatal("archiving must bump the version")
	}

	list, _ := repo.ListTournaments(ctx, false)
	if len(list) != 1 || list[0].ID != other.ID {
		t.Fatalf("default list = %+v, want only the active tournament", list)
	}
	all, _ := repo.ListTournaments(ctx, true)
	if len(all) != 2 {
		t.Fatalf("list with archived = %d, want 2", len(all))
	}

	// Games stay, so ratings don't move.
	if countGames(t, repo) != 3 {
		t.Fatalf("games = %d, want 3", countGames(t, repo))
	}
	for _, id := range ids {
		if got := rating(t, repo, id); got != before[id] {
			t.Fatalf("player %d rating changed from %d to %d", id, before[id], got)
		}
	}

	// It can still be opened.
	if got, err := repo.GetTournament(ctx, d.ID); err != nil || got.ArchivedAt == nil {
		t.Fatalf("get archived: %+v err %v", got, err)
	}

	// Archiving twice keeps the first time.
	again, _ := repo.SetTournamentArchived(ctx, d.ID, true)
	if !again.ArchivedAt.Equal(*archived.ArchivedAt) {
		t.Fatal("second archive changed archived_at")
	}

	restored, err := repo.SetTournamentArchived(ctx, d.ID, false)
	if err != nil || restored.ArchivedAt != nil {
		t.Fatalf("restore: %+v err %v", restored, err)
	}
	if list, _ := repo.ListTournaments(ctx, false); len(list) != 2 {
		t.Fatalf("after restore list = %d, want 2", len(list))
	}

	if _, err := repo.SetTournamentArchived(ctx, 99999, true); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("archive unknown: err = %v", err)
	}
}

func TestArchivedTournamentIsReadOnly(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{
		Name: "RO", GameType: "singles", Format: "round_robin_knockout", AdvanceCount: intp(2), Teams: singlesTeams(ids),
	})
	d = record(t, repo, d, d.NextMatchIDs[0], true)
	played := d.Matches[0]
	open := matchByID(t, d, d.NextMatchIDs[0])
	if _, err := repo.SetTournamentArchived(ctx, d.ID, true); err != nil {
		t.Fatal(err)
	}

	if _, err := repo.RecordResult(ctx, d.ID, open.ID, winResult(open, *open.EntrantA)); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("record: err = %v", err)
	}
	if _, err := repo.CorrectResult(ctx, d.ID, played.ID, winResult(played, *played.Winner), repository.ResultOptions{}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("correct: err = %v", err)
	}
	if _, err := repo.UndoResult(ctx, d.ID, played.ID, repository.ResultOptions{}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("undo: err = %v", err)
	}
	if _, err := repo.StartKnockout(ctx, d.ID); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("start knockout: err = %v", err)
	}
	if countGames(t, repo) != 1 {
		t.Fatal("an archived tournament must not change")
	}

	// Deleting still works, so a mistake can be removed from the archive too.
	if err := repo.DeleteTournament(ctx, d.ID); err != nil {
		t.Fatalf("delete archived: %v", err)
	}
	if countGames(t, repo) != 0 {
		t.Fatal("delete must remove the games")
	}
	assertRatingsMatchReplay(t, repo, ids)
}

func gameRecorded(t *testing.T, repo *repository.Repository, gameID int) bool {
	t.Helper()
	games, err := repo.ListGames(context.Background(), repository.ListGamesOptions{Limit: 200})
	if err != nil {
		t.Fatal(err)
	}
	for _, g := range games {
		if g.ID == gameID {
			return g.ScoreRecorded
		}
	}
	t.Fatalf("game %d not found", gameID)
	return false
}

func TestTournamentResultsRequireScores(t *testing.T) {
	pool := testdb.New(t)
	repo, ctx := repository.New(pool), context.Background()
	ids := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "X", GameType: "singles", Format: "knockout", Teams: singlesTeams(ids)})
	sf1 := matchByLabel(t, d, "Semifinal 1")
	winnerOnly := models.MatchResultRequest{WinnerEntrantID: *sf1.EntrantA}

	if _, err := repo.RecordResult(ctx, d.ID, sf1.ID, winnerOnly); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("record winner only: err = %v, want ErrInvalid", err)
	}
	if countGames(t, repo) != 0 {
		t.Fatal("a rejected result must not create a game")
	}

	d, err := repo.RecordResult(ctx, d.ID, sf1.ID, winResult(sf1, *sf1.EntrantA))
	if err != nil {
		t.Fatal(err)
	}
	sf1 = matchByID(t, d, sf1.ID)
	if !gameRecorded(t, repo, *sf1.GameID) {
		t.Fatal("recorded game: score_recorded = false, want true")
	}

	if _, err := repo.CorrectResult(ctx, d.ID, sf1.ID, winnerOnly, repository.ResultOptions{}); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("correct winner only: err = %v, want ErrInvalid", err)
	}

	// A legacy game (flag false) is flipped by a correction with scores.
	if _, err := pool.Exec(ctx, `UPDATE games SET score_recorded = FALSE WHERE id = $1`, *sf1.GameID); err != nil {
		t.Fatal(err)
	}
	if gameRecorded(t, repo, *sf1.GameID) {
		t.Fatal("setup: flag should be false")
	}
	if _, err := repo.CorrectResult(ctx, d.ID, sf1.ID, winResult(sf1, *sf1.EntrantA), repository.ResultOptions{}); err != nil {
		t.Fatal(err)
	}
	if !gameRecorded(t, repo, *sf1.GameID) {
		t.Fatal("after correction: score_recorded = false, want true")
	}
}
