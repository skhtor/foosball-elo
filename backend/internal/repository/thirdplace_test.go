package repository_test

import (
	"errors"
	"testing"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

func TestKnockoutWithThirdPlace(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{
		Name: "Cup", GameType: "singles", Format: "knockout", Teams: singlesTeams(p), ThirdPlace: true,
	})
	if !d.ThirdPlace || len(d.Matches) != 4 {
		t.Fatalf("third place %v, %d matches", d.ThirdPlace, len(d.Matches))
	}
	third := matchByLabel(t, d, "Match for 3rd place")
	if third.EntrantA != nil || third.EntrantB != nil {
		t.Fatalf("3rd place before semis = %+v", third)
	}

	sf1, sf2 := matchByLabel(t, d, "Semifinal 1"), matchByLabel(t, d, "Semifinal 2")
	d = record(t, repo, d, sf1.ID, true)
	d = record(t, repo, d, sf2.ID, true)
	third = matchByLabel(t, d, "Match for 3rd place")
	if *third.EntrantA != *sf1.EntrantB || *third.EntrantB != *sf2.EntrantB {
		t.Fatalf("3rd place = %v v %v, want the semifinal losers", *third.EntrantA, *third.EntrantB)
	}
	if len(d.NextMatchIDs) != 2 {
		t.Fatalf("next = %v, want the final and 3rd place", d.NextMatchIDs)
	}

	// Final first: champion known, but not finished until 3rd place is played.
	d = record(t, repo, d, matchByLabel(t, d, "Final").ID, true)
	if d.ChampionEntrantID == nil || d.Finished {
		t.Fatalf("after final: champion %v finished %v", d.ChampionEntrantID, d.Finished)
	}
	d = record(t, repo, d, third.ID, false)
	if !d.Finished || d.ThirdPlaceEntrantID == nil || *d.ThirdPlaceEntrantID != *sf2.EntrantB || d.ThirdPlaceName == "" {
		t.Fatalf("after 3rd place: finished %v third %v %q", d.Finished, d.ThirdPlaceEntrantID, d.ThirdPlaceName)
	}

	// Changing a semifinal winner clears the 3rd place match (confirm needed).
	change, err := repo.CorrectResult(ctx, d.ID, sf1.ID, models.MatchResultRequest{WinnerEntrantID: *sf1.EntrantB}, repository.ResultOptions{Preview: true})
	if err != nil {
		t.Fatal(err)
	}
	labels := map[string]bool{}
	for _, u := range change.Undone {
		labels[u.Label] = true
	}
	if !labels["Final"] || !labels["Match for 3rd place"] || len(change.Undone) != 2 {
		t.Fatalf("undone = %+v", change.Undone)
	}
	change, err = repo.CorrectResult(ctx, d.ID, sf1.ID, models.MatchResultRequest{WinnerEntrantID: *sf1.EntrantB}, repository.ResultOptions{Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	d = change.Tournament
	third = matchByLabel(t, d, "Match for 3rd place")
	if third.Winner != nil || *third.EntrantA != *sf1.EntrantA || d.Finished || d.ThirdPlaceEntrantID != nil {
		t.Fatalf("after correction: 3rd place %+v finished %v", third, d.Finished)
	}
	if countGames(t, repo) != 2 {
		t.Fatalf("games = %d, want the two semifinals", countGames(t, repo))
	}
	assertRatingsMatchReplay(t, repo, p)
}

func TestThirdPlaceAfterRoundRobin(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 5)
	d := createTournament(t, repo, models.CreateTournamentRequest{
		Name: "Cup", GameType: "singles", Format: "round_robin_knockout", AdvanceCount: intp(4), Teams: singlesTeams(p), ThirdPlace: true,
	})
	d = playBySeed(t, repo, d)
	d, err := repo.StartKnockout(ctx, d.ID)
	if err != nil {
		t.Fatal(err)
	}
	ko := 0
	for _, m := range d.Matches {
		if m.Stage == "knockout" {
			ko++
		}
	}
	if ko != 4 {
		t.Fatalf("knockout matches = %d, want 2 semis, final and 3rd place", ko)
	}
	matchByLabel(t, d, "Match for 3rd place")
}

func TestThirdPlaceInRotatingFinal(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 8)
	req := rotatingReq(p, 1, intp(8))
	req.ThirdPlace = true
	d := createTournament(t, repo, req)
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
	if len(d.Matches) != 4 {
		t.Fatalf("final matches = %d, want 2 semis, final and 3rd place", len(d.Matches))
	}
	matchByLabel(t, d, "Match for 3rd place")
}

func TestThirdPlaceValidation(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 8)
	cases := map[string]models.CreateTournamentRequest{
		"3-team knockout": {Name: "x", GameType: "singles", Format: "knockout", Teams: singlesTeams(p[:3]), ThirdPlace: true},
		"round robin":     {Name: "x", GameType: "singles", Format: "round_robin", Teams: singlesTeams(p), ThirdPlace: true},
		"top 2 after rr":  {Name: "x", GameType: "singles", Format: "round_robin_knockout", AdvanceCount: intp(2), Teams: singlesTeams(p), ThirdPlace: true},
		"rotating top 4": func() models.CreateTournamentRequest {
			r := rotatingReq(p, 2, intp(4))
			r.ThirdPlace = true
			return r
		}(),
		"rotating no final": func() models.CreateTournamentRequest {
			r := rotatingReq(p, 2, nil)
			r.ThirdPlace = true
			return r
		}(),
	}
	for name, req := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := repo.CreateTournament(ctx, req); !errors.Is(err, repository.ErrInvalid) {
				t.Fatalf("err = %v, want invalid", err)
			}
		})
	}
}
