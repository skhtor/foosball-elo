package repository_test

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

func rotatingReq(players []int, rounds int, final *int) models.CreateTournamentRequest {
	return models.CreateTournamentRequest{
		Name: "Mexicano", GameType: "doubles", Format: "rotating_partners",
		Players: players, Rounds: intp(rounds), AdvanceCount: final,
	}
}

func rotatingByID(t *testing.T, d *models.TournamentDetail, id int) models.RotatingMatch {
	t.Helper()
	for _, m := range d.RotatingMatches {
		if m.ID == id {
			return m
		}
	}
	t.Fatalf("rotating match %d not found", id)
	return models.RotatingMatch{}
}

func teamIDs(ps []models.EntrantPlayer) [2]int { return [2]int{ps[0].ID, ps[1].ID} }

func roundMatches(d *models.TournamentDetail, round int) []models.RotatingMatch {
	var out []models.RotatingMatch
	for _, m := range d.RotatingMatches {
		if m.Round == round {
			out = append(out, m)
		}
	}
	return out
}

// playRound enters every game still to play, using score(court) for A-B.
func playRound(t *testing.T, repo *repository.Repository, d *models.TournamentDetail, score func(court int) (int, int)) *models.TournamentDetail {
	t.Helper()
	for _, id := range append([]int(nil), d.NextRotatingMatchIDs...) {
		m := rotatingByID(t, d, id)
		a, b := score(m.Court)
		var err error
		d, err = repo.RecordRotatingResult(context.Background(), d.ID, id, models.RotatingResultRequest{ScoreA: intp(a), ScoreB: intp(b)})
		if err != nil {
			t.Fatalf("record %s: %v", m.Label, err)
		}
	}
	return d
}

func standingByPlayer(d *models.TournamentDetail) map[int]models.PlayerStanding {
	out := map[int]models.PlayerStanding{}
	for _, s := range d.PlayerStandings {
		out[s.PlayerID] = s
	}
	return out
}

func TestRotatingCreateDrawsFirstRoundInBlocksOfFour(t *testing.T) {
	repo, _ := setup(t)
	p := addPlayers(t, repo, 8)
	d := createTournament(t, repo, rotatingReq(p, 4, nil))

	if d.Stage != "rotating" || d.CurrentRound != 1 || *d.Rounds != 4 || d.EntrantCount != 8 || len(d.Players) != 8 {
		t.Fatalf("detail = stage %s round %d rounds %v entrants %d players %d", d.Stage, d.CurrentRound, d.Rounds, d.EntrantCount, len(d.Players))
	}
	// Everyone starts on 1500, so seeding keeps the given order.
	r1 := roundMatches(d, 1)
	if len(r1) != 2 || len(d.NextRotatingMatchIDs) != 2 {
		t.Fatalf("round 1 = %d games, next = %v", len(r1), d.NextRotatingMatchIDs)
	}
	if teamIDs(r1[0].TeamA) != [2]int{p[0], p[3]} || teamIDs(r1[0].TeamB) != [2]int{p[1], p[2]} ||
		teamIDs(r1[1].TeamA) != [2]int{p[4], p[7]} || teamIDs(r1[1].TeamB) != [2]int{p[5], p[6]} {
		t.Fatalf("round 1 = %+v", r1)
	}
	if r1[0].Label != "Round 1, table 1" || r1[1].Label != "Round 1, table 2" {
		t.Fatalf("labels = %q, %q", r1[0].Label, r1[1].Label)
	}
	if len(d.RotatingSitsOut) != 0 || d.FinalPreview != nil || d.Finished {
		t.Fatalf("sits out %v, final %v, finished %v", d.RotatingSitsOut, d.FinalPreview, d.Finished)
	}
}

func TestRotatingCreateSeedsByRating(t *testing.T) {
	repo, _ := setup(t)
	p := addPlayers(t, repo, 4)
	mustCreate(t, repo, doubles(p[3], p[2], p[0], p[1], 10, 0)) // p4 and p3 move above p1 and p2
	d := createTournament(t, repo, rotatingReq(p, 1, nil))
	if d.Players[0].ID != p[2] && d.Players[0].ID != p[3] {
		t.Fatalf("seed 1 = %d, want p3 or p4", d.Players[0].ID)
	}
}

func TestRotatingCreateValidation(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 8)
	cases := []struct {
		name string
		req  models.CreateTournamentRequest
	}{
		{"singles", func() models.CreateTournamentRequest { r := rotatingReq(p, 3, nil); r.GameType = "singles"; return r }()},
		{"too few players", rotatingReq(p[:3], 3, nil)},
		{"duplicate player", rotatingReq([]int{p[0], p[1], p[2], p[0]}, 3, nil)},
		{"no rounds", func() models.CreateTournamentRequest { r := rotatingReq(p, 3, nil); r.Rounds = nil; return r }()},
		{"zero rounds", rotatingReq(p, 0, nil)},
		{"too many rounds", rotatingReq(p, 16, nil)},
		{"final of 6", rotatingReq(p, 3, intp(6))},
		{"final bigger than field", rotatingReq(p[:6], 3, intp(8))},
		{"teams given", func() models.CreateTournamentRequest {
			r := rotatingReq(p, 3, nil)
			r.Teams = [][]int{{p[0], p[1]}, {p[2], p[3]}}
			return r
		}()},
		{"unknown player", rotatingReq([]int{p[0], p[1], p[2], 99999}, 3, nil)},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if _, err := repo.CreateTournament(ctx, c.req); !errors.Is(err, repository.ErrInvalid) {
				t.Fatalf("err = %v, want invalid", err)
			}
		})
	}
	// players/rounds on another format are rejected rather than ignored.
	req := models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p[:4]), Rounds: intp(3)}
	if _, err := repo.CreateTournament(ctx, req); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("knockout with rounds: err = %v, want invalid", err)
	}
}

func TestRotatingResultsCountAndDrawNextRound(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 8)
	d := createTournament(t, repo, rotatingReq(p, 3, nil))

	first := d.NextRotatingMatchIDs[0]
	if _, err := repo.RecordRotatingResult(ctx, d.ID, first, models.RotatingResultRequest{ScoreA: intp(10)}); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("one score: err = %v, want invalid", err)
	}
	if _, err := repo.RecordRotatingResult(ctx, d.ID, first, models.RotatingResultRequest{ScoreA: intp(5), ScoreB: intp(5)}); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("draw: err = %v, want invalid", err)
	}

	d, err := repo.RecordRotatingResult(ctx, d.ID, first, models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(7)})
	if err != nil {
		t.Fatal(err)
	}
	if d.CurrentRound != 1 || len(d.NextRotatingMatchIDs) != 1 {
		t.Fatalf("after one result: round %d, next %v", d.CurrentRound, d.NextRotatingMatchIDs)
	}
	if _, err := repo.RecordRotatingResult(ctx, d.ID, first, models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(7)}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("second result: err = %v, want conflict", err)
	}
	if countGames(t, repo) != 1 {
		t.Fatalf("games = %d, want 1", countGames(t, repo))
	}

	d = playRound(t, repo, d, func(int) (int, int) { return 10, 2 })
	if d.CurrentRound != 2 || len(roundMatches(d, 2)) != 2 || len(d.NextRotatingMatchIDs) != 2 {
		t.Fatalf("after round 1: round %d, round 2 games %d, next %v", d.CurrentRound, len(roundMatches(d, 2)), d.NextRotatingMatchIDs)
	}

	// Points are goals scored by the player's team.
	st := standingByPlayer(d)
	if st[p[0]].Points != 10 || st[p[0]].PointsAgainst != 7 || st[p[1]].Points != 7 || st[p[4]].Points != 10 || st[p[5]].Points != 2 {
		t.Fatalf("standings = %+v", d.PlayerStandings)
	}
	// Round 2 is drawn from the standings: the four on 10 points share a table.
	top := map[int]bool{p[0]: true, p[3]: true, p[4]: true, p[7]: true}
	table1 := roundMatches(d, 2)[0]
	for _, pl := range append(table1.TeamA, table1.TeamB...) {
		if !top[pl.ID] {
			t.Fatalf("round 2 table 1 = %+v, want the four leaders", table1)
		}
	}

	d = playRound(t, repo, d, func(int) (int, int) { return 10, 4 })
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 6 })
	if d.CurrentRound != 3 || len(d.NextRotatingMatchIDs) != 0 || !d.Finished {
		t.Fatalf("after 3 rounds: round %d, next %v, finished %v", d.CurrentRound, d.NextRotatingMatchIDs, d.Finished)
	}
	if countGames(t, repo) != 6 {
		t.Fatalf("games = %d, want 6", countGames(t, repo))
	}
	assertRatingsMatchReplay(t, repo, p)
}

func TestRotatingSitOutsRotate(t *testing.T) {
	repo, _ := setup(t)
	p := addPlayers(t, repo, 5)
	d := createTournament(t, repo, rotatingReq(p, 5, nil))
	for r := 0; r < 5; r++ {
		d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	}
	if len(d.RotatingSitsOut) != 5 {
		t.Fatalf("sit-out rounds = %+v, want 5", d.RotatingSitsOut)
	}
	seen := map[int]bool{}
	for _, s := range d.RotatingSitsOut {
		if len(s.PlayerIDs) != 1 || seen[s.PlayerIDs[0]] {
			t.Fatalf("sit outs = %+v, want everyone once", d.RotatingSitsOut)
		}
		seen[s.PlayerIDs[0]] = true
	}
	for _, s := range d.PlayerStandings {
		if s.SatOut != 1 || s.Played != 4 {
			t.Fatalf("%s: sat out %d, played %d; want 1 and 4", s.Name, s.SatOut, s.Played)
		}
	}
}

func TestRotatingChampionWithoutFinal(t *testing.T) {
	repo, _ := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, rotatingReq(p, 2, nil))
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 }) // p1+p4 beat p2+p3
	if d.Finished {
		t.Fatal("finished after round 1 of 2")
	}
	// Round 2 avoids repeat partners: p1+p3 v p4+p2.
	r2 := roundMatches(d, 2)[0]
	if teamIDs(r2.TeamA) != [2]int{p[0], p[2]} || teamIDs(r2.TeamB) != [2]int{p[3], p[1]} {
		t.Fatalf("round 2 = %+v", r2)
	}
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 5 })
	if !d.Finished || d.ChampionPlayerID == nil || *d.ChampionPlayerID != p[0] || d.ChampionName != "P1" || d.ChampionEntrantID != nil {
		t.Fatalf("finished %v champion %v %q", d.Finished, d.ChampionPlayerID, d.ChampionName)
	}
}

func TestRotatingTiedLeaderHasNoChampion(t *testing.T) {
	repo, _ := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, rotatingReq(p, 1, nil))
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	if !d.Finished || d.ChampionPlayerID != nil || d.PlayerStandings[0].Tiebreak != "tied" {
		t.Fatalf("finished %v champion %v standings %+v", d.Finished, d.ChampionPlayerID, d.PlayerStandings)
	}
}

func TestRotatingCorrectKeepsDraw(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, rotatingReq(p, 2, nil))
	id := d.NextRotatingMatchIDs[0]
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	r2 := roundMatches(d, 2)

	d, err := repo.CorrectRotatingResult(ctx, d.ID, id, models.RotatingResultRequest{ScoreA: intp(4), ScoreB: intp(10)})
	if err != nil {
		t.Fatal(err)
	}
	m := rotatingByID(t, d, id)
	if *m.ScoreA != 4 || *m.ScoreB != 10 {
		t.Fatalf("scores = %d-%d", *m.ScoreA, *m.ScoreB)
	}
	if !reflect.DeepEqual(roundMatches(d, 2), r2) {
		t.Fatalf("round 2 changed after a correction")
	}
	if st := standingByPlayer(d); st[p[1]].Points != 10 || st[p[1]].Wins != 1 {
		t.Fatalf("p2 = %+v, want 10 points and a win", st[p[1]])
	}
	if _, err := repo.CorrectRotatingResult(ctx, d.ID, r2[0].ID, models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(1)}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("correct unplayed: err = %v, want conflict", err)
	}
	assertRatingsMatchReplay(t, repo, p)
}

func TestRotatingUndoRemovesLaterDrawWithConfirm(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, rotatingReq(p, 3, nil))
	r1 := d.NextRotatingMatchIDs[0]
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	r2 := d.NextRotatingMatchIDs[0]

	change, err := repo.UndoRotatingResult(ctx, d.ID, r1, repository.ResultOptions{Preview: true})
	if err != nil || change.Applied || len(change.Undone) != 1 || change.Undone[0].MatchID != r2 {
		t.Fatalf("preview = %+v, %v", change, err)
	}
	if _, err := repo.UndoRotatingResult(ctx, d.ID, r1, repository.ResultOptions{}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("unconfirmed: err = %v, want conflict", err)
	}
	change, err = repo.UndoRotatingResult(ctx, d.ID, r1, repository.ResultOptions{Confirm: true})
	if err != nil || !change.Applied {
		t.Fatalf("undo = %+v, %v", change, err)
	}
	d = change.Tournament
	if d.CurrentRound != 1 || len(d.RotatingMatches) != 1 || len(d.NextRotatingMatchIDs) != 1 || countGames(t, repo) != 0 {
		t.Fatalf("after undo: round %d, matches %d, next %v, games %d", d.CurrentRound, len(d.RotatingMatches), d.NextRotatingMatchIDs, countGames(t, repo))
	}
	assertRatingsMatchReplay(t, repo, p)

	// A later round with results blocks undoing an earlier one.
	for i := 0; i < 3; i++ {
		d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	}
	if !d.Finished {
		t.Fatal("want all 3 rounds played")
	}
	if _, err := repo.UndoRotatingResult(ctx, d.ID, r1, repository.ResultOptions{Confirm: true}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("undo under played round: err = %v, want conflict", err)
	}
	// The latest round's result undoes without confirmation: nothing is drawn after it.
	last := roundMatches(d, 3)[0].ID
	change, err = repo.UndoRotatingResult(ctx, d.ID, last, repository.ResultOptions{})
	if err != nil || !change.Applied || len(change.Undone) != 0 {
		t.Fatalf("undo last = %+v, %v", change, err)
	}
}

func TestRotatingSetRounds(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, rotatingReq(p, 1, nil))
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	if !d.Finished {
		t.Fatal("want finished after its only round")
	}

	// Adding a round after the last one finished draws it straight away.
	d, err := repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: 3})
	if err != nil {
		t.Fatal(err)
	}
	if *d.Rounds != 3 || d.CurrentRound != 2 || d.Finished || len(d.NextRotatingMatchIDs) != 1 {
		t.Fatalf("after adding: rounds %d, current %d, finished %v", *d.Rounds, d.CurrentRound, d.Finished)
	}

	// Ending early removes the unstarted round 2.
	d, err = repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: 1})
	if err != nil {
		t.Fatal(err)
	}
	if *d.Rounds != 1 || d.CurrentRound != 1 || !d.Finished || len(d.RotatingMatches) != 1 {
		t.Fatalf("after ending early: rounds %d, current %d, finished %v, matches %d", *d.Rounds, d.CurrentRound, d.Finished, len(d.RotatingMatches))
	}

	for _, n := range []int{0, 16} {
		if _, err := repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: n}); !errors.Is(err, repository.ErrInvalid) {
			t.Fatalf("rounds %d: err = %v, want invalid", n, err)
		}
	}

	// A round with a result can't be removed.
	d, _ = repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: 2})
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	if _, err := repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: 1}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("remove played round: err = %v, want conflict", err)
	}

	// Other formats have no rounds to change.
	ko := createTournament(t, repo, models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p)})
	if _, err := repo.SetRotatingRounds(ctx, ko.ID, models.SetRoundsRequest{Rounds: 2}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("knockout: err = %v, want conflict", err)
	}
}

func TestRotatingFinalTopFourInBlocks(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 8)
	d := createTournament(t, repo, rotatingReq(p, 1, intp(4)))

	if d.FinalPreview == nil || d.FinalPreview.Ready {
		t.Fatalf("preview before playing = %+v", d.FinalPreview)
	}
	if _, err := repo.StartKnockout(ctx, d.ID); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("start early: err = %v, want conflict", err)
	}

	// Table 1: p1+p4 beat p2+p3 10-9. Table 2: p5+p8 beat p6+p7 10-2.
	// Standings: p5, p8 (10, +8), p1, p4 (10, +1), p2, p3 (9), p6, p7 (2).
	d = playRound(t, repo, d, func(court int) (int, int) {
		if court == 0 {
			return 10, 9
		}
		return 10, 2
	})
	if d.Finished {
		t.Fatal("finished before the final")
	}
	fp := d.FinalPreview
	if fp == nil || !fp.Ready || !reflect.DeepEqual(fp.Qualifiers, []int{p[4], p[7], p[0], p[3]}) || len(fp.Matches) != 1 {
		t.Fatalf("preview = %+v", fp)
	}
	// 1st+4th v 2nd+3rd: p5+p4 v p8+p1.
	if teamIDs(fp.Matches[0].TeamA) != [2]int{p[4], p[3]} || teamIDs(fp.Matches[0].TeamB) != [2]int{p[7], p[0]} {
		t.Fatalf("final pairing = %+v", fp.Matches[0])
	}
	for _, s := range d.PlayerStandings {
		want := s.PlayerID == p[4] || s.PlayerID == p[7] || s.PlayerID == p[0] || s.PlayerID == p[3]
		if s.Qualifies != want {
			t.Fatalf("%s qualifies = %v", s.Name, s.Qualifies)
		}
	}

	d, err := repo.StartKnockout(ctx, d.ID)
	if err != nil {
		t.Fatal(err)
	}
	if d.Stage != "knockout" || len(d.Entrants) != 2 || len(d.Matches) != 1 || d.FinalPreview != nil {
		t.Fatalf("after start: stage %s entrants %d matches %d", d.Stage, len(d.Entrants), len(d.Matches))
	}
	final := d.Matches[0]
	if final.Label != "Final" || len(d.NextMatchIDs) != 1 {
		t.Fatalf("final = %+v next %v", final, d.NextMatchIDs)
	}
	if d.Entrants[0].Name != "P4 + P5" || d.Entrants[1].Name != "P1 + P8" {
		t.Fatalf("entrants = %q, %q", d.Entrants[0].Name, d.Entrants[1].Name)
	}

	// Round results are locked once the final starts.
	r1 := d.RotatingMatches[0].ID
	if _, err := repo.CorrectRotatingResult(ctx, d.ID, r1, models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(1)}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("correct after final: err = %v, want conflict", err)
	}
	if _, err := repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: 2}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("add round after final: err = %v, want conflict", err)
	}
	if _, err := repo.StartKnockout(ctx, d.ID); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("start twice: err = %v, want conflict", err)
	}

	d = record(t, repo, d, final.ID, false)
	if !d.Finished || d.ChampionEntrantID == nil || d.ChampionName != "P1 + P8" {
		t.Fatalf("finished %v champion %q", d.Finished, d.ChampionName)
	}
	if countGames(t, repo) != 3 {
		t.Fatalf("games = %d, want 3", countGames(t, repo))
	}
	assertRatingsMatchReplay(t, repo, p)
}

func TestRotatingFinalTopEightBracket(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 8)
	d := createTournament(t, repo, rotatingReq(p, 1, intp(8)))
	d = playRound(t, repo, d, func(court int) (int, int) {
		if court == 0 {
			return 10, 9
		}
		return 10, 2
	})
	d, err := repo.StartKnockout(ctx, d.ID)
	if err != nil {
		t.Fatal(err)
	}
	// Order p5 p8 p1 p4 | p2 p3 p6 p7: teams p5+p4 v p8+p1, p2+p7 v p3+p6.
	if len(d.Matches) != 3 || d.Matches[0].Label != "Semifinal 1" {
		t.Fatalf("matches = %+v", d.Matches)
	}
	names := map[int]string{}
	for _, e := range d.Entrants {
		names[e.ID] = e.Name
	}
	sf1, sf2 := d.Matches[0], d.Matches[1]
	got := [4]string{names[*sf1.EntrantA], names[*sf1.EntrantB], names[*sf2.EntrantA], names[*sf2.EntrantB]}
	want := [4]string{"P4 + P5", "P1 + P8", "P2 + P7", "P3 + P6"}
	if got != want {
		t.Fatalf("semifinals = %v, want %v", got, want)
	}
}

func TestRotatingTieAtTheCutBlocksFinal(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 5)
	d := createTournament(t, repo, rotatingReq(p, 1, intp(4)))
	// p5 sits out on 0. p2 and p3 lose 10-0: also 0 points, worse difference,
	// and level with each other for 4th place.
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 0 })
	fp := d.FinalPreview
	if fp.Ready || len(fp.Tied) != 2 {
		t.Fatalf("preview = %+v, want blocked by a 2-way tie", fp)
	}
	_, err := repo.StartKnockout(ctx, d.ID)
	var re *repository.Error
	if !errors.As(err, &re) || !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("err = %v, want conflict", err)
	}
	if details, ok := re.Details.(map[string]any); !ok || len(details["tied_player_ids"].([]int)) != 2 {
		t.Fatalf("details = %#v", re.Details)
	}
	// Another round breaks the tie.
	d, err = repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: 2})
	if err != nil {
		t.Fatal(err)
	}
	d = playRound(t, repo, d, func(int) (int, int) { return 10, 4 })
	if d.FinalPreview.Ready != (len(d.FinalPreview.Tied) == 0) {
		t.Fatalf("preview = %+v", d.FinalPreview)
	}
}

func TestRotatingDeleteArchiveAndPlayerDelete(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, rotatingReq(p, 2, nil))

	if err := repo.DeletePlayer(ctx, p[0]); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("delete player in a roster: err = %v, want conflict", err)
	}

	d = playRound(t, repo, d, func(int) (int, int) { return 10, 3 })
	if _, err := repo.SetTournamentArchived(ctx, d.ID, true); err != nil {
		t.Fatal(err)
	}
	next := d.NextRotatingMatchIDs[0]
	if _, err := repo.RecordRotatingResult(ctx, d.ID, next, models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(1)}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("record while archived: err = %v, want conflict", err)
	}
	if _, err := repo.SetRotatingRounds(ctx, d.ID, models.SetRoundsRequest{Rounds: 3}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("set rounds while archived: err = %v, want conflict", err)
	}

	if err := repo.DeleteTournament(ctx, d.ID); err != nil {
		t.Fatal(err)
	}
	if countGames(t, repo) != 0 {
		t.Fatalf("games = %d after delete", countGames(t, repo))
	}
	for _, id := range p {
		if r := rating(t, repo, id); r != 1500 {
			t.Fatalf("player %d rating = %d after delete, want 1500", id, r)
		}
	}
	if _, err := repo.GetTournament(ctx, d.ID); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("get deleted: err = %v", err)
	}
	if err := repo.DeletePlayer(ctx, p[0]); err != nil {
		t.Fatalf("delete player after tournament deleted: %v", err)
	}
}

func TestRotatingWrongTournamentOrMatch(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	ko := createTournament(t, repo, models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p)})
	rot := createTournament(t, repo, rotatingReq(p, 1, nil))
	req := models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(1)}
	if _, err := repo.RecordRotatingResult(ctx, ko.ID, rot.NextRotatingMatchIDs[0], req); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("rotating result on knockout: err = %v, want conflict", err)
	}
	if _, err := repo.RecordRotatingResult(ctx, rot.ID, 999999, req); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("unknown game: err = %v, want not found", err)
	}
	// The list shows the rotating event with its player count.
	list, err := repo.ListTournaments(ctx, false)
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range list {
		if tt.ID == rot.ID && (tt.EntrantCount != 4 || tt.Format != "rotating_partners" || *tt.Rounds != 1) {
			t.Fatalf("list entry = %+v", tt)
		}
	}
}
