package repository_test

import (
	"context"
	"errors"
	"testing"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

func manualReq(players []int) models.CreateTournamentRequest {
	r := rotatingReq(players, 3, nil)
	r.Seeding = "manual"
	return r
}

func TestRotatingManualSeedingDrivesRoundOne(t *testing.T) {
	repo, _ := setup(t)
	p := addPlayers(t, repo, 8)
	// p1 and p2 beat p3 and p4, so by rating they would lead.
	mustCreate(t, repo, doubles(p[0], p[1], p[2], p[3], 10, 0))
	order := []int{p[7], p[2], p[5], p[0], p[4], p[1], p[6], p[3]}
	d := createTournament(t, repo, manualReq(order))

	if d.Seeding != "manual" {
		t.Fatalf("seeding = %q", d.Seeding)
	}
	for i, pl := range d.Players {
		if pl.ID != order[i] || pl.Seed != i+1 {
			t.Fatalf("roster %d = %+v, want player %d seed %d", i, pl, order[i], i+1)
		}
	}
	r1 := roundMatches(d, 1)
	if len(r1) != 2 ||
		teamIDs(r1[0].TeamA) != [2]int{order[0], order[3]} || teamIDs(r1[0].TeamB) != [2]int{order[1], order[2]} ||
		teamIDs(r1[1].TeamA) != [2]int{order[4], order[7]} || teamIDs(r1[1].TeamB) != [2]int{order[5], order[6]} {
		t.Fatalf("round 1 = %+v", r1)
	}
	got, err := repo.GetTournament(context.Background(), d.ID)
	if err != nil || got.Seeding != "manual" {
		t.Fatalf("reload seeding = %q, %v", got.Seeding, err)
	}
}

func TestRotatingManualSeedingDecidesWhoSitsOut(t *testing.T) {
	for _, n := range []int{9, 10} {
		repo, _ := setup(t)
		p := addPlayers(t, repo, n)
		order := make([]int, n)
		for i := range order {
			order[i] = p[n-1-i] // reverse of creation order
		}
		d := createTournament(t, repo, manualReq(order))
		out := map[int]bool{}
		for _, s := range d.RotatingSitsOut {
			if s.Round == 1 {
				for _, id := range s.PlayerIDs {
					out[id] = true
				}
			}
		}
		sitting := n % 4
		if len(out) != sitting {
			t.Fatalf("%d players: %d sit out, want %d", n, len(out), sitting)
		}
		for _, id := range order[n-sitting:] {
			if !out[id] {
				t.Fatalf("%d players: last listed player %d does not sit out (%v)", n, id, out)
			}
		}
	}
}

func TestRotatingRatingSeedingIsDefault(t *testing.T) {
	for _, seeding := range []string{"", "rating"} {
		repo, _ := setup(t)
		p := addPlayers(t, repo, 4)
		mustCreate(t, repo, doubles(p[3], p[2], p[0], p[1], 10, 0))
		req := rotatingReq(p, 1, nil)
		req.Seeding = seeding
		d := createTournament(t, repo, req)
		if d.Seeding != "rating" {
			t.Fatalf("seeding %q stored as %q", seeding, d.Seeding)
		}
		if d.Players[0].ID != p[2] && d.Players[0].ID != p[3] {
			t.Fatalf("seed 1 = %d, want p3 or p4", d.Players[0].ID)
		}
	}
}

func TestSeedingValidation(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 8)

	bad := rotatingReq(p, 3, nil)
	bad.Seeding = "random"
	ko := models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p[:4]), Seeding: "manual"}
	rr := models.CreateTournamentRequest{Name: "RR", GameType: "singles", Format: "round_robin", Teams: singlesTeams(p[:4]), Seeding: "manual"}
	for name, req := range map[string]models.CreateTournamentRequest{"unknown value": bad, "knockout": ko, "round robin": rr} {
		if _, err := repo.CreateTournament(ctx, req); !errors.Is(err, repository.ErrInvalid) {
			t.Fatalf("%s: err = %v, want invalid", name, err)
		}
	}
}
