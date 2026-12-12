// Package middleware holds HTTP middleware specific to this app.
package middleware

import (
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"strings"
)

const bearerPrefix = "Bearer "

// RequireWriteToken lets read-only requests (GET, HEAD, OPTIONS) through and
// requires "Authorization: Bearer <token>" for everything else.
// It panics on an empty token, since an empty token would match "Bearer ".
func RequireWriteToken(token string) func(http.Handler) http.Handler {
	if token == "" {
		panic("middleware: RequireWriteToken called with an empty token")
	}
	want := []byte(token)

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
				next.ServeHTTP(w, r)
				return
			}

			header := r.Header.Get("Authorization")
			if !strings.HasPrefix(header, bearerPrefix) ||
				subtle.ConstantTimeCompare([]byte(header[len(bearerPrefix):]), want) != 1 {
				w.Header().Set("Content-Type", "application/json")
				w.Header().Set("WWW-Authenticate", `Bearer realm="foosball-elo"`)
				w.WriteHeader(http.StatusUnauthorized)
				json.NewEncoder(w).Encode(map[string]string{"error": "Write token required"})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
