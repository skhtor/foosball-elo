package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func serve(t *testing.T, method, auth string) int {
	t.Helper()
	handler := RequireWriteToken("s3cret")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	req := httptest.NewRequest(method, "/api/games", nil)
	if auth != "" {
		req.Header.Set("Authorization", auth)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec.Code
}

func TestReadsAreOpen(t *testing.T) {
	for _, m := range []string{http.MethodGet, http.MethodHead, http.MethodOptions} {
		if got := serve(t, m, ""); got != http.StatusOK {
			t.Fatalf("%s without token = %d, want 200", m, got)
		}
	}
}

func TestWritesNeedTheToken(t *testing.T) {
	for _, m := range []string{http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodPatch} {
		if got := serve(t, m, ""); got != http.StatusUnauthorized {
			t.Fatalf("%s without token = %d, want 401", m, got)
		}
		if got := serve(t, m, "Bearer wrong"); got != http.StatusUnauthorized {
			t.Fatalf("%s with wrong token = %d, want 401", m, got)
		}
		if got := serve(t, m, "Bearer s3cret"); got != http.StatusOK {
			t.Fatalf("%s with right token = %d, want 200", m, got)
		}
	}
}

func TestMalformedAuthorizationIsRejected(t *testing.T) {
	for _, h := range []string{"s3cret", "Basic s3cret", "bearer s3cret", "Bearer ", "Bearer  s3cret"} {
		if got := serve(t, http.MethodPost, h); got != http.StatusUnauthorized {
			t.Fatalf("Authorization %q = %d, want 401", h, got)
		}
	}
}

func TestEmptyTokenPanics(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("expected a panic for an empty token")
		}
	}()
	RequireWriteToken("")
}
