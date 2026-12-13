package handlers

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/sassoonkuyumcian/foosball-elo/internal/events"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

func (h *Handler) ListTournaments(w http.ResponseWriter, r *http.Request) {
	list, err := h.repo.ListTournaments(r.Context(), r.URL.Query().Get("include_archived") == "true")
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, list)
}

func (h *Handler) CreateTournament(w http.ResponseWriter, r *http.Request) {
	var req models.CreateTournamentRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.CreateTournament(r.Context(), req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusCreated, t)
}

func (h *Handler) GetTournament(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	t, err := h.repo.GetTournament(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	respondJSON(w, http.StatusOK, t)
}

func (h *Handler) DeleteTournament(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	if err := h.repo.DeleteTournament(r.Context(), id); err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publish(events.NameDeleted, id, 0)
	respondJSON(w, http.StatusOK, map[string]string{"message": "Tournament deleted and ratings recalculated"})
}

func (h *Handler) ArchiveTournament(w http.ResponseWriter, r *http.Request) {
	h.setTournamentArchived(w, r, true)
}

func (h *Handler) UnarchiveTournament(w http.ResponseWriter, r *http.Request) {
	h.setTournamentArchived(w, r, false)
}

func (h *Handler) setTournamentArchived(w http.ResponseWriter, r *http.Request, archived bool) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	t, err := h.repo.SetTournamentArchived(r.Context(), id, archived)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusOK, t)
}

func (h *Handler) StartKnockout(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	t, err := h.repo.StartKnockout(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusOK, t)
}

// RecordResult: POST /tournaments/{id}/matches/{matchID}/result
func (h *Handler) RecordResult(w http.ResponseWriter, r *http.Request) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	var req models.MatchResultRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.RecordResult(r.Context(), tid, mid, req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusCreated, t)
}

// CorrectResult: PUT /tournaments/{id}/matches/{matchID}/result[?preview=true|confirm=true]
func (h *Handler) CorrectResult(w http.ResponseWriter, r *http.Request) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	opts, ok := resultOptions(w, r)
	if !ok {
		return
	}
	var req models.MatchResultRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	change, err := h.repo.CorrectResult(r.Context(), tid, mid, req, opts)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishChange(change)
	respondJSON(w, http.StatusOK, change)
}

// UndoResult: DELETE /tournaments/{id}/matches/{matchID}/result[?preview=true|confirm=true]
func (h *Handler) UndoResult(w http.ResponseWriter, r *http.Request) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	opts, ok := resultOptions(w, r)
	if !ok {
		return
	}
	change, err := h.repo.UndoResult(r.Context(), tid, mid, opts)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishChange(change)
	respondJSON(w, http.StatusOK, change)
}

func matchParams(w http.ResponseWriter, r *http.Request) (int, int, bool) {
	tid, ok := idParam(w, r)
	if !ok {
		return 0, 0, false
	}
	mid, err := strconv.Atoi(chi.URLParam(r, "matchID"))
	if err != nil || mid < 1 {
		respondError(w, http.StatusBadRequest, "Invalid match ID")
		return 0, 0, false
	}
	return tid, mid, true
}

func resultOptions(w http.ResponseWriter, r *http.Request) (repository.ResultOptions, bool) {
	var opts repository.ResultOptions
	for name, dst := range map[string]*bool{"preview": &opts.Preview, "confirm": &opts.Confirm} {
		v := r.URL.Query().Get(name)
		if v == "" {
			continue
		}
		b, err := strconv.ParseBool(v)
		if err != nil {
			respondError(w, http.StatusBadRequest, name+" must be true or false")
			return opts, false
		}
		*dst = b
	}
	return opts, true
}

// RecordRotatingResult: POST /tournaments/{id}/rotating/{matchID}/result
func (h *Handler) RecordRotatingResult(w http.ResponseWriter, r *http.Request) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	var req models.RotatingResultRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.RecordRotatingResult(r.Context(), tid, mid, req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusCreated, t)
}

// CorrectRotatingResult: PUT /tournaments/{id}/rotating/{matchID}/result
func (h *Handler) CorrectRotatingResult(w http.ResponseWriter, r *http.Request) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	var req models.RotatingResultRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.CorrectRotatingResult(r.Context(), tid, mid, req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusOK, t)
}

// UndoRotatingResult: DELETE /tournaments/{id}/rotating/{matchID}/result[?preview=true|confirm=true]
func (h *Handler) UndoRotatingResult(w http.ResponseWriter, r *http.Request) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	opts, ok := resultOptions(w, r)
	if !ok {
		return
	}
	change, err := h.repo.UndoRotatingResult(r.Context(), tid, mid, opts)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishChange(change)
	respondJSON(w, http.StatusOK, change)
}

// SetRotatingRounds: PUT /tournaments/{id}/rounds
func (h *Handler) SetRotatingRounds(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	var req models.SetRoundsRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.SetRotatingRounds(r.Context(), id, req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusOK, t)
}

// SetGameMinutes: PUT /tournaments/{id}/game-minutes {"minutes": 1-60 or null}
func (h *Handler) SetGameMinutes(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	var req models.SetGameMinutesRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.SetGameMinutes(r.Context(), id, req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusOK, t)
}

// MatchClock and RotatingClock: POST /tournaments/{id}/{matches|rotating}/{matchID}/clock
func (h *Handler) MatchClock(w http.ResponseWriter, r *http.Request) {
	h.clock(w, r, repository.KindMatch)
}

func (h *Handler) RotatingClock(w http.ResponseWriter, r *http.Request) {
	h.clock(w, r, repository.KindRotating)
}

func (h *Handler) clock(w http.ResponseWriter, r *http.Request, kind repository.MatchKind) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	var req models.ClockRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.Clock(r.Context(), tid, kind, mid, req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusOK, t)
}

// MatchLiveScore and RotatingLiveScore: POST /tournaments/{id}/{matches|rotating}/{matchID}/live-score
func (h *Handler) MatchLiveScore(w http.ResponseWriter, r *http.Request) {
	h.liveScore(w, r, repository.KindMatch)
}

func (h *Handler) RotatingLiveScore(w http.ResponseWriter, r *http.Request) {
	h.liveScore(w, r, repository.KindRotating)
}

func (h *Handler) liveScore(w http.ResponseWriter, r *http.Request, kind repository.MatchKind) {
	tid, mid, ok := matchParams(w, r)
	if !ok {
		return
	}
	var req models.LiveScoreRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	t, err := h.repo.LiveScore(r.Context(), tid, kind, mid, req)
	if err != nil {
		respondRepoErr(w, err)
		return
	}
	h.publishDetail(t)
	respondJSON(w, http.StatusOK, t)
}
