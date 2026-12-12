package handlers

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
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
