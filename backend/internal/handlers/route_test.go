package handlers

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"
)

// withRoute attaches a chi route context so chi.URLParam works in tests.
func withRoute(req *http.Request, rctx *chi.Context) context.Context {
	return context.WithValue(req.Context(), chi.RouteCtxKey, rctx)
}
