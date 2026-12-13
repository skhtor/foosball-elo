package handlers

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/events"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

const (
	defaultGamesLimit = 50
	maxGamesLimit     = 200
	maxBodyBytes      = 1 << 20
)

type Handler struct {
	repo   *repository.Repository
	broker *events.Broker
	// heartbeat is how often an idle event stream sends a comment line, so
	// proxies and browsers don't drop it. Tests shorten it.
	heartbeat time.Duration
}

func New(repo *repository.Repository, broker *events.Broker) *Handler {
	return &Handler{repo: repo, broker: broker, heartbeat: defaultHeartbeat}
}

func (h *Handler) Health(w http.ResponseWriter, r *http.Request) {
	respondJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// --- players ---

func (h *Handler) CreatePlayer(w http.ResponseWriter, r *http.Request) {
	var req models.CreatePlayerRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	player, err := h.repo.CreatePlayer(r.Context(), req.Name)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusCreated, player)
}

func (h *Handler) ListPlayers(w http.ResponseWriter, r *http.Request) {
	includeArchived := r.URL.Query().Get("include_archived") == "true"
	players, err := h.repo.ListPlayers(r.Context(), includeArchived)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, players)
}

func (h *Handler) GetPlayer(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	player, err := h.repo.GetPlayerByID(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, player)
}

func (h *Handler) UpdatePlayer(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := h.repo.UpdatePlayer(r.Context(), id, req.Name); err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, map[string]string{"message": "Player updated"})
}

func (h *Handler) ArchivePlayer(w http.ResponseWriter, r *http.Request) {
	h.setArchived(w, r, true)
}

func (h *Handler) UnarchivePlayer(w http.ResponseWriter, r *http.Request) {
	h.setArchived(w, r, false)
}

func (h *Handler) setArchived(w http.ResponseWriter, r *http.Request, archived bool) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	if err := h.repo.SetArchived(r.Context(), id, archived); err != nil {
		respondRepoErr(w, err)
		return
	}
	message := "Player archived"
	if !archived {
		message = "Player restored"
	}
	respondJSON(w, http.StatusOK, map[string]string{"message": message})
}

func (h *Handler) DeletePlayer(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	if err := h.repo.DeletePlayer(r.Context(), id); err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, map[string]string{"message": "Player deleted"})
}

func (h *Handler) Leaderboard(w http.ResponseWriter, r *http.Request) {
	entries, err := h.repo.GetLeaderboard(r.Context())
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, entries)
}

// --- games ---

func (h *Handler) CreateGame(w http.ResponseWriter, r *http.Request) {
	var req models.CreateGameRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	game, err := h.repo.CreateGame(r.Context(), req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusCreated, game)
}

// ListGames pages through history, newest first.
//
//	GET /games?limit=50&before=<played_at RFC3339>&before_id=<id>&player_id=<id>
//
// To get the next page, pass the last game's played_at and id as before and before_id.
func (h *Handler) ListGames(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	opts := repository.ListGamesOptions{Limit: defaultGamesLimit}

	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > maxGamesLimit {
			respondError(w, http.StatusBadRequest, "limit must be between 1 and "+strconv.Itoa(maxGamesLimit))
			return
		}
		opts.Limit = n
	}
	if v := q.Get("before"); v != "" {
		t, err := time.Parse(time.RFC3339Nano, v)
		if err != nil {
			respondError(w, http.StatusBadRequest, "before must be an RFC 3339 timestamp")
			return
		}
		opts.BeforePlayedAt = &t
		if idv := q.Get("before_id"); idv != "" {
			id, err := strconv.Atoi(idv)
			if err != nil || id < 0 {
				respondError(w, http.StatusBadRequest, "before_id must be a positive number")
				return
			}
			opts.BeforeID = id
		}
	}
	if v := q.Get("player_id"); v != "" {
		id, err := strconv.Atoi(v)
		if err != nil || id < 1 {
			respondError(w, http.StatusBadRequest, "player_id must be a positive number")
			return
		}
		opts.PlayerID = id
	}

	games, err := h.repo.ListGames(r.Context(), opts)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, games)
}

func (h *Handler) UpdateGame(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	var req struct {
		Team1Score *int `json:"team1_score"`
		Team2Score *int `json:"team2_score"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := h.repo.UpdateGame(r.Context(), id, req.Team1Score, req.Team2Score); err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, map[string]string{"message": "Game updated and ratings recalculated"})
}

func (h *Handler) DeleteGame(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	if err := h.repo.DeleteGame(r.Context(), id); err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, map[string]string{"message": "Game deleted and ratings recalculated"})
}

// --- player stats ---

func (h *Handler) GetPlayerStats(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	stats, err := h.repo.GetPlayerStats(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, stats)
}

func (h *Handler) GetPlayerHeadToHead(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	data, err := h.repo.GetPlayerHeadToHead(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, data)
}

func (h *Handler) GetPlayerRatingHistory(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	history, err := h.repo.GetPlayerRatingHistory(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, history)
}

func (h *Handler) GetPlayerRecentGames(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	games, err := h.repo.GetPlayerRecentGames(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, games)
}

// --- helpers ---

// idParam reads the {id} URL parameter. It writes a 400 and returns false when
// the value is not a positive integer.
func idParam(w http.ResponseWriter, r *http.Request) (int, bool) {
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil || id < 1 {
		respondError(w, http.StatusBadRequest, "Invalid ID")
		return 0, false
	}
	return id, true
}

// decodeJSON reads a request body. It writes a 400 and returns false on bad input.
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		respondError(w, http.StatusBadRequest, "Invalid request body")
		return false
	}
	return true
}

// respondRepoErr maps repository errors to HTTP statuses. Anything unexpected
// becomes a generic 500 and is logged, never sent to the client.
func respondRepoErr(w http.ResponseWriter, err error) {
	var re *repository.Error
	if errors.As(err, &re) {
		switch {
		case errors.Is(err, repository.ErrNotFound):
			respondError(w, http.StatusNotFound, re.Message)
		case errors.Is(err, repository.ErrInvalid):
			respondError(w, http.StatusBadRequest, re.Message)
		case errors.Is(err, repository.ErrConflict):
			if re.Details != nil {
				respondJSON(w, http.StatusConflict, map[string]any{"error": re.Message, "details": re.Details})
				return
			}
			respondError(w, http.StatusConflict, re.Message)
		default:
			log.Printf("unclassified repository error: %v", err)
			respondError(w, http.StatusInternalServerError, "Internal server error")
		}
		return
	}
	log.Printf("internal error: %v", err)
	respondError(w, http.StatusInternalServerError, "Internal server error")
}

func respondJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}

func respondError(w http.ResponseWriter, status int, message string) {
	respondJSON(w, status, map[string]string{"error": message})
}
