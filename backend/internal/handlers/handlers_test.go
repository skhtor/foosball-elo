package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/events"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
	"github.com/sassoonkuyumcian/foosball-elo/internal/testdb"
)

func TestRespondRepoErrMapsKinds(t *testing.T) {
	tests := []struct {
		name       string
		err        error
		wantStatus int
		wantBody   string
	}{
		{"not found", &repository.Error{Kind: repository.ErrNotFound, Message: "game not found"}, 404, "game not found"},
		{"invalid", &repository.Error{Kind: repository.ErrInvalid, Message: "scores cannot be tied"}, 400, "scores cannot be tied"},
		{"conflict", &repository.Error{Kind: repository.ErrConflict, Message: "player has games"}, 409, "player has games"},
		{"wrapped kind", fmt.Errorf("outer: %w", &repository.Error{Kind: repository.ErrNotFound, Message: "player not found"}), 404, "player not found"},
		{"unexpected error is generic", errors.New("connection refused to 10.0.0.5:5432"), 500, "Internal server error"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			respondRepoErr(rec, tt.err)
			if rec.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tt.wantStatus)
			}
			var body map[string]string
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if body["error"] != tt.wantBody {
				t.Fatalf("error = %q, want %q", body["error"], tt.wantBody)
			}
			if strings.Contains(rec.Body.String(), "10.0.0.5") {
				t.Fatalf("internal detail leaked: %s", rec.Body.String())
			}
		})
	}
}

func TestIDParam(t *testing.T) {
	tests := []struct {
		id     string
		wantOK bool
		want   int
	}{
		{"7", true, 7},
		{"0", false, 0},
		{"-3", false, 0},
		{"abc", false, 0},
		{"1.5", false, 0},
	}
	for _, tt := range tests {
		t.Run(tt.id, func(t *testing.T) {
			rctx := chi.NewRouteContext()
			rctx.URLParams.Add("id", tt.id)
			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req = req.WithContext(withRoute(req, rctx))
			rec := httptest.NewRecorder()

			got, ok := idParam(rec, req)
			if ok != tt.wantOK || got != tt.want {
				t.Fatalf("got (%d,%v), want (%d,%v)", got, ok, tt.want, tt.wantOK)
			}
			if !tt.wantOK && rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", rec.Code)
			}
		})
	}
}

// ListGames rejects bad query parameters before touching the repository, so a
// nil repository is enough here.
func TestListGamesRejectsBadParams(t *testing.T) {
	h := &Handler{}
	for _, q := range []string{
		"limit=0", "limit=abc", "limit=201", "before=yesterday", "player_id=0", "player_id=x",
		"before=2026-01-01T00:00:00Z&before_id=x",
	} {
		t.Run(q, func(t *testing.T) {
			rec := httptest.NewRecorder()
			h.ListGames(rec, httptest.NewRequest(http.MethodGet, "/games?"+q, nil))
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", rec.Code)
			}
		})
	}
}

func TestDecodeJSONRejectsBadBodies(t *testing.T) {
	for name, body := range map[string]string{
		"not json": "nope",
		"empty":    "",
		"too big":  `{"name":"` + strings.Repeat("a", maxBodyBytes+10) + `"}`,
	} {
		t.Run(name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
			var dst struct{ Name string }
			if decodeJSON(rec, req, &dst) {
				t.Fatal("expected decodeJSON to reject the body")
			}
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", rec.Code)
			}
		})
	}
}

func TestRespondRepoErrIncludesConflictDetails(t *testing.T) {
	rec := httptest.NewRecorder()
	respondRepoErr(rec, &repository.Error{
		Kind:    repository.ErrConflict,
		Message: "changing the winner undoes 1 later match(es); confirm to continue",
		Details: map[string]any{"undone": []map[string]any{{"match_id": 7, "label": "Final"}}},
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d", rec.Code)
	}
	var body struct {
		Error   string `json:"error"`
		Details struct {
			Undone []struct {
				MatchID int    `json:"match_id"`
				Label   string `json:"label"`
			} `json:"undone"`
		} `json:"details"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Error == "" || len(body.Details.Undone) != 1 || body.Details.Undone[0].Label != "Final" {
		t.Fatalf("body = %s", rec.Body.String())
	}
}

func TestResultOptions(t *testing.T) {
	tests := []struct {
		query         string
		ok            bool
		preview, conf bool
	}{
		{"", true, false, false},
		{"preview=true", true, true, false},
		{"confirm=1", true, false, true},
		{"preview=false&confirm=true", true, false, true},
		{"confirm=yes", false, false, false},
	}
	for _, tt := range tests {
		t.Run(tt.query, func(t *testing.T) {
			rec := httptest.NewRecorder()
			opts, ok := resultOptions(rec, httptest.NewRequest(http.MethodPut, "/x?"+tt.query, nil))
			if ok != tt.ok || (ok && (opts.Preview != tt.preview || opts.Confirm != tt.conf)) {
				t.Fatalf("got %+v ok=%v", opts, ok)
			}
			if !ok && rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d", rec.Code)
			}
		})
	}
}

func TestMatchParams(t *testing.T) {
	for _, tt := range []struct {
		id, match string
		ok        bool
	}{{"3", "9", true}, {"3", "x", false}, {"x", "9", false}, {"3", "0", false}} {
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("id", tt.id)
		rctx.URLParams.Add("matchID", tt.match)
		req := httptest.NewRequest(http.MethodPost, "/", nil)
		req = req.WithContext(withRoute(req, rctx))
		rec := httptest.NewRecorder()
		_, _, ok := matchParams(rec, req)
		if ok != tt.ok {
			t.Fatalf("%s/%s: ok = %v", tt.id, tt.match, ok)
		}
	}
}

func newGamesRouter(t *testing.T) (*repository.Repository, http.Handler) {
	t.Helper()
	repo := repository.New(testdb.New(t))
	broker := events.NewBroker()
	t.Cleanup(broker.Close)
	h := New(repo, broker)
	r := chi.NewRouter()
	r.Get("/games", h.ListGames)
	r.Post("/games", h.CreateGame)
	r.Put("/games/{id}", h.UpdateGame)
	return repo, r
}

func serve(r http.Handler, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestGamesExposeScoreRecordedAndRequireScores(t *testing.T) {
	repo, r := newGamesRouter(t)
	var ids []int
	for _, n := range []string{"A", "B"} {
		p, err := repo.CreatePlayer(context.Background(), n)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, p.ID)
	}

	body := fmt.Sprintf(`{"game_type":"singles","teams":[{"player_ids":[%d],"score":10},{"player_ids":[%d],"score":4}]}`, ids[0], ids[1])
	if w := serve(r, "POST", "/games", body); w.Code != http.StatusCreated {
		t.Fatalf("POST /games = %d %s", w.Code, w.Body)
	}
	w := serve(r, "GET", "/games", "")
	var raw []map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil || len(raw) != 1 {
		t.Fatalf("GET /games = %d %s (%v)", w.Code, w.Body, err)
	}
	if v, ok := raw[0]["score_recorded"]; !ok || v != true {
		t.Fatalf("score_recorded = %v (present %v), want true", v, ok)
	}

	for name, missing := range map[string]string{
		"team 2 score missing": fmt.Sprintf(`{"game_type":"singles","teams":[{"player_ids":[%d],"score":10},{"player_ids":[%d]}]}`, ids[0], ids[1]),
		"team 1 score missing": fmt.Sprintf(`{"game_type":"singles","teams":[{"player_ids":[%d]},{"player_ids":[%d],"score":3}]}`, ids[0], ids[1]),
	} {
		w := serve(r, "POST", "/games", missing)
		if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "enter both scores") {
			t.Fatalf("%s: %d %s", name, w.Code, w.Body)
		}
	}

	id := int(raw[0]["id"].(float64))
	for _, put := range []string{`{"team1_score":5}`, `{"team2_score":5}`, `{}`} {
		w := serve(r, "PUT", fmt.Sprintf("/games/%d", id), put)
		if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "enter both scores") {
			t.Fatalf("PUT %s: %d %s", put, w.Code, w.Body)
		}
	}
	if w := serve(r, "PUT", fmt.Sprintf("/games/%d", id), `{"team1_score":2,"team2_score":10}`); w.Code != http.StatusOK {
		t.Fatalf("PUT with scores = %d %s", w.Code, w.Body)
	}
}
