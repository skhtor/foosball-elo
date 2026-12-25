package handlers

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/sassoonkuyumcian/foosball-elo/internal/events"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
	"github.com/sassoonkuyumcian/foosball-elo/internal/testdb"
)

type liveEnv struct {
	repo   *repository.Repository
	broker *events.Broker
	h      *Handler
	srv    *httptest.Server
}

// newLiveEnv serves the tournament routes through chi's Logger, the same
// wrapper main.go uses, so flushing through middleware is covered.
func newLiveEnv(t *testing.T, heartbeat time.Duration) *liveEnv {
	t.Helper()
	repo := repository.New(testdb.New(t))
	broker := events.NewBroker()
	h := New(repo, broker)
	h.heartbeat = heartbeat

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Get("/tournaments/{id}/events", h.TournamentEvents)
	r.Delete("/tournaments/{id}", h.DeleteTournament)
	r.Post("/tournaments/{id}/knockout", h.StartKnockout)
	r.Post("/tournaments/{id}/archive", h.ArchiveTournament)
	r.Post("/tournaments/{id}/unarchive", h.UnarchiveTournament)
	r.Post("/tournaments/{id}/matches/{matchID}/result", h.RecordResult)
	r.Put("/tournaments/{id}/matches/{matchID}/result", h.CorrectResult)
	r.Delete("/tournaments/{id}/matches/{matchID}/result", h.UndoResult)
	r.Put("/tournaments/{id}/rounds", h.SetRotatingRounds)
	r.Post("/tournaments/{id}/rotating/{matchID}/result", h.RecordRotatingResult)
	r.Put("/tournaments/{id}/rotating/{matchID}/result", h.CorrectRotatingResult)
	r.Delete("/tournaments/{id}/rotating/{matchID}/result", h.UndoRotatingResult)

	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	t.Cleanup(broker.Close)
	return &liveEnv{repo: repo, broker: broker, h: h, srv: srv}
}

func (e *liveEnv) tournament(t *testing.T, format string) *models.TournamentDetail {
	t.Helper()
	var teams [][]int
	for i := 0; i < 4; i++ {
		p, err := e.repo.CreatePlayer(context.Background(), fmt.Sprintf("P%d", i+1))
		if err != nil {
			t.Fatal(err)
		}
		teams = append(teams, []int{p.ID})
	}
	req := models.CreateTournamentRequest{Name: "Cup", GameType: "singles", Format: format, Teams: teams}
	if format == "round_robin_knockout" {
		n := 2
		req.AdvanceCount = &n
	}
	d, err := e.repo.CreateTournament(context.Background(), req)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func (e *liveEnv) do(t *testing.T, method, path, body string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(method, e.srv.URL+path, strings.NewReader(body))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func (e *liveEnv) mustDo(t *testing.T, method, path, body string, want int) {
	t.Helper()
	if resp := e.do(t, method, path, body); resp.StatusCode != want {
		t.Fatalf("%s %s = %d, want %d", method, path, resp.StatusCode, want)
	}
}

type stream struct {
	resp  *http.Response
	lines chan string
	done  chan struct{}
}

func (e *liveEnv) open(t *testing.T, id int) *stream {
	return e.openCtx(t, context.Background(), id)
}

func (e *liveEnv) openCtx(t *testing.T, ctx context.Context, id int) *stream {
	t.Helper()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/tournaments/%d/events", e.srv.URL, id), nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	s := &stream{resp: resp, lines: make(chan string, 100), done: make(chan struct{})}
	go func() {
		defer close(s.done)
		defer close(s.lines)
		sc := bufio.NewScanner(resp.Body)
		for sc.Scan() {
			s.lines <- sc.Text()
		}
	}()
	t.Cleanup(func() { resp.Body.Close() })
	return s
}

func (s *stream) next(t *testing.T) string {
	t.Helper()
	select {
	case l, ok := <-s.lines:
		if !ok {
			t.Fatal("stream ended")
		}
		return l
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for stream line")
		return ""
	}
}

// event reads the next non-comment, non-blank event and returns its name and data.
func (s *stream) event(t *testing.T) (string, events.Event) {
	t.Helper()
	var name string
	for {
		l := s.next(t)
		switch {
		case strings.HasPrefix(l, "event: "):
			name = strings.TrimPrefix(l, "event: ")
		case strings.HasPrefix(l, "data: "):
			var ev events.Event
			if err := json.Unmarshal([]byte(strings.TrimPrefix(l, "data: ")), &ev); err != nil {
				t.Fatal(err)
			}
			return name, ev
		}
	}
}

func (s *stream) expectChanged(t *testing.T, id, version int) {
	t.Helper()
	name, ev := s.event(t)
	if name != "changed" || ev.TournamentID != id || ev.Version != version {
		t.Fatalf("got %s %+v, want changed id=%d version=%d", name, ev, id, version)
	}
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestEventsInitialEventAndHeaders(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	d := e.tournament(t, "knockout")
	s := e.open(t, d.ID)

	if s.resp.StatusCode != 200 {
		t.Fatalf("status = %d", s.resp.StatusCode)
	}
	for k, want := range map[string]string{
		"Content-Type":      "text/event-stream",
		"Cache-Control":     "no-cache",
		"Connection":        "keep-alive",
		"X-Accel-Buffering": "no",
	} {
		if got := s.resp.Header.Get(k); got != want {
			t.Errorf("%s = %q, want %q", k, got, want)
		}
	}
	s.expectChanged(t, d.ID, d.Version)
}

func TestEventsPublishedChangeArrives(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	d := e.tournament(t, "knockout")
	s := e.open(t, d.ID)
	s.expectChanged(t, d.ID, d.Version)

	e.broker.Publish(events.Event{Name: events.NameChanged, TournamentID: d.ID, Version: d.Version + 7})
	s.expectChanged(t, d.ID, d.Version+7)
}

func TestEventsHeartbeat(t *testing.T) {
	e := newLiveEnv(t, 10*time.Millisecond)
	d := e.tournament(t, "knockout")
	s := e.open(t, d.ID)
	for {
		if s.next(t) == ": ping" {
			return
		}
	}
}

func TestEventsUnknownTournamentIs404(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	resp := e.do(t, http.MethodGet, "/tournaments/999/events", "")
	if resp.StatusCode != 404 {
		t.Fatalf("status = %d, want 404", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); strings.Contains(ct, "event-stream") {
		t.Fatalf("404 must not start a stream, got %q", ct)
	}
	if n := e.broker.Subscribers(999); n != 0 {
		t.Fatalf("subscribers = %d, want 0", n)
	}
}

func TestEventsClientDisconnectCleansUp(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	d := e.tournament(t, "knockout")
	ctx, cancel := context.WithCancel(context.Background())
	s := e.openCtx(t, ctx, d.ID)
	s.expectChanged(t, d.ID, d.Version)
	if n := e.broker.Subscribers(d.ID); n != 1 {
		t.Fatalf("subscribers = %d, want 1", n)
	}
	cancel()
	waitFor(t, "subscriber cleanup", func() bool { return e.broker.Subscribers(d.ID) == 0 })
}

func TestEventsBrokerCloseEndsStream(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	d := e.tournament(t, "knockout")
	s := e.open(t, d.ID)
	s.expectChanged(t, d.ID, d.Version)

	e.broker.Close()
	select {
	case <-s.done:
	case <-time.After(3 * time.Second):
		t.Fatal("stream did not end after broker.Close")
	}
}

// Shutdown waits for active requests, so an open stream would hold it until the
// timeout unless the broker is closed on shutdown.
func TestShutdownWithOpenStreamIsPrompt(t *testing.T) {
	repo := repository.New(testdb.New(t))
	broker := events.NewBroker()
	h := New(repo, broker)
	d, err := func() (*models.TournamentDetail, error) {
		var teams [][]int
		for i := 0; i < 2; i++ {
			p, err := repo.CreatePlayer(context.Background(), fmt.Sprintf("S%d", i))
			if err != nil {
				return nil, err
			}
			teams = append(teams, []int{p.ID})
		}
		return repo.CreateTournament(context.Background(), models.CreateTournamentRequest{
			Name: "Cup", GameType: "singles", Format: "knockout", Teams: teams,
		})
	}()
	if err != nil {
		t.Fatal(err)
	}

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Get("/tournaments/{id}/events", h.TournamentEvents)
	srv := httptest.NewUnstartedServer(r)
	srv.Config.RegisterOnShutdown(broker.Close)
	srv.Config.WriteTimeout = 15 * time.Second
	srv.Start()
	defer srv.Close()

	resp, err := http.Get(fmt.Sprintf("%s/tournaments/%d/events", srv.URL, d.ID))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	br := bufio.NewReader(resp.Body)
	if _, err := br.ReadString('\n'); err != nil { // stream is live
		t.Fatal(err)
	}
	go func() { _, _ = br.WriteTo(discard{}) }()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	start := time.Now()
	if err := srv.Config.Shutdown(ctx); err != nil {
		t.Fatalf("shutdown: %v", err)
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Fatalf("shutdown took %v", d)
	}
}

type discard struct{}

func (discard) Write(p []byte) (int, error) { return len(p), nil }

func TestEventsPublishedForEveryWritePath(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	d := e.tournament(t, "round_robin_knockout")
	s := e.open(t, d.ID)
	version := d.Version
	s.expectChanged(t, d.ID, version)

	base := fmt.Sprintf("/tournaments/%d", d.ID)
	expectBump := func(what string) {
		t.Helper()
		version++
		s.expectChanged(t, d.ID, version)
		got, err := e.repo.GetTournament(context.Background(), d.ID)
		if err != nil || got.Version != version {
			t.Fatalf("%s: stored version = %v (err %v), event said %d", what, got, err, version)
		}
	}
	winner := func(m models.TournamentMatch) string {
		return fmt.Sprintf(`{"winner_entrant_id":%d,"score_a":10,"score_b":0}`, *m.EntrantA)
	}

	// record result: play the whole round robin
	cur := d
	for len(cur.NextMatchIDs) > 0 {
		mid := cur.NextMatchIDs[0]
		var m models.TournamentMatch
		for _, x := range cur.Matches {
			if x.ID == mid {
				m = x
			}
		}
		e.mustDo(t, "POST", fmt.Sprintf("%s/matches/%d/result", base, mid), winner(m), 201)
		expectBump("record")
		var err error
		if cur, err = e.repo.GetTournament(context.Background(), d.ID); err != nil {
			t.Fatal(err)
		}
	}

	// start knockout
	e.mustDo(t, "POST", base+"/knockout", "", 200)
	expectBump("knockout")
	cur, _ = e.repo.GetTournament(context.Background(), d.ID)

	// correct (same winner, new score) and undo of the first knockout match
	first := cur.NextMatchIDs[0]
	var m models.TournamentMatch
	for _, x := range cur.Matches {
		if x.ID == first {
			m = x
		}
	}
	e.mustDo(t, "POST", fmt.Sprintf("%s/matches/%d/result", base, first), winner(m), 201)
	expectBump("record knockout")
	e.mustDo(t, "PUT", fmt.Sprintf("%s/matches/%d/result", base, first),
		fmt.Sprintf(`{"winner_entrant_id":%d,"score_a":10,"score_b":3}`, *m.EntrantA), 200)
	expectBump("correct")

	// a preview writes nothing, so it must not publish
	e.mustDo(t, "DELETE", fmt.Sprintf("%s/matches/%d/result?preview=true", base, first), "", 200)
	e.mustDo(t, "DELETE", fmt.Sprintf("%s/matches/%d/result", base, first), "", 200)
	expectBump("undo")

	e.mustDo(t, "POST", base+"/archive", "", 200)
	expectBump("archive")
	e.mustDo(t, "POST", base+"/unarchive", "", 200)
	expectBump("unarchive")

	e.mustDo(t, "DELETE", base, "", 200)
	name, ev := s.event(t)
	if name != "deleted" || ev.TournamentID != d.ID || ev.Version != 0 {
		t.Fatalf("got %s %+v, want deleted version 0", name, ev)
	}
}

func TestFailedWriteDoesNotPublish(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	d := e.tournament(t, "knockout")
	ch, unsub := e.broker.Subscribe(d.ID)
	defer unsub()

	e.mustDo(t, "POST", fmt.Sprintf("/tournaments/%d/matches/999/result", d.ID), `{"winner_entrant_id":1}`, 404)
	select {
	case ev := <-ch:
		t.Fatalf("unexpected event %+v", ev)
	case <-time.After(30 * time.Millisecond):
	}
}

func TestEventsRotatingPartnersWrites(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	var players []int
	for i := 0; i < 4; i++ {
		p, err := e.repo.CreatePlayer(context.Background(), fmt.Sprintf("R%d", i+1))
		if err != nil {
			t.Fatal(err)
		}
		players = append(players, p.ID)
	}
	rounds := 1
	d, err := e.repo.CreateTournament(context.Background(), models.CreateTournamentRequest{
		Name: "Mexicano", GameType: "doubles", Format: "rotating_partners", Players: players, Rounds: &rounds,
	})
	if err != nil {
		t.Fatal(err)
	}
	s := e.open(t, d.ID)
	s.expectChanged(t, d.ID, d.Version)

	game := d.NextRotatingMatchIDs[0]
	path := fmt.Sprintf("/tournaments/%d/rotating/%d/result", d.ID, game)
	e.mustDo(t, http.MethodPost, path, `{"score_a":10}`, http.StatusBadRequest)
	e.mustDo(t, http.MethodPost, path, `{"score_a":10,"score_b":6}`, http.StatusCreated)
	s.expectChanged(t, d.ID, d.Version+1)
	e.mustDo(t, http.MethodPut, path, `{"score_a":10,"score_b":8}`, http.StatusOK)
	s.expectChanged(t, d.ID, d.Version+2)

	// Adding a round draws it and signals once.
	e.mustDo(t, http.MethodPut, fmt.Sprintf("/tournaments/%d/rounds", d.ID), `{"rounds":2}`, http.StatusOK)
	s.expectChanged(t, d.ID, d.Version+3)

	// Undoing round 1 would remove round 2's draw: 409 without confirm, nothing published.
	e.mustDo(t, http.MethodDelete, path, "", http.StatusConflict)
	e.mustDo(t, http.MethodDelete, path+"?preview=true", "", http.StatusOK)
	e.mustDo(t, http.MethodDelete, path+"?confirm=true", "", http.StatusOK)
	s.expectChanged(t, d.ID, d.Version+4)

	e.mustDo(t, http.MethodPost, fmt.Sprintf("/tournaments/%d/rotating/abc/result", d.ID), `{}`, http.StatusBadRequest)
	e.mustDo(t, http.MethodPost, fmt.Sprintf("/tournaments/%d/rotating/999999/result", d.ID), `{"score_a":10,"score_b":1}`, http.StatusNotFound)
}

func TestCreateRotatingAcceptsSeeding(t *testing.T) {
	e := newLiveEnv(t, time.Hour)
	r := chi.NewRouter()
	r.Post("/tournaments", e.h.CreateTournament)
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)

	var ids []int
	for i := 0; i < 4; i++ {
		p, err := e.repo.CreatePlayer(context.Background(), fmt.Sprintf("S%d", i+1))
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, p.ID)
	}
	post := func(body string) (int, string) {
		resp, err := http.Post(srv.URL+"/tournaments", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var out struct {
			Seeding string `json:"seeding"`
			Players []struct {
				ID int `json:"id"`
			} `json:"players"`
		}
		json.NewDecoder(resp.Body).Decode(&out)
		if resp.StatusCode == http.StatusCreated && (len(out.Players) != 4 || out.Players[0].ID != ids[3]) {
			t.Fatalf("players = %+v, want seed 1 = %d", out.Players, ids[3])
		}
		return resp.StatusCode, out.Seeding
	}
	base := fmt.Sprintf(`{"name":"M","game_type":"doubles","format":"rotating_partners","rounds":1,"players":[%d,%d,%d,%d]`, ids[3], ids[1], ids[2], ids[0])
	if code, seeding := post(base + `,"seeding":"manual"}`); code != http.StatusCreated || seeding != "manual" {
		t.Fatalf("manual: %d %q", code, seeding)
	}
	if code, _ := post(base + `,"seeding":"random"}`); code != http.StatusBadRequest {
		t.Fatalf("random: %d", code)
	}
	ko := fmt.Sprintf(`{"name":"K","game_type":"singles","format":"knockout","seeding":"manual","teams":[[%d],[%d]]}`, ids[0], ids[1])
	if code, _ := post(ko); code != http.StatusBadRequest {
		t.Fatalf("knockout manual: %d", code)
	}
}
