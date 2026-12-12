package handlers

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/sassoonkuyumcian/foosball-elo/internal/events"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
)

const defaultHeartbeat = 25 * time.Second

// publish tells open streams that a tournament changed. Call it only after the
// write has committed, so a client that refetches sees the new state.
func (h *Handler) publish(name string, tournamentID, version int) {
	if h.broker == nil {
		return
	}
	h.broker.Publish(events.Event{Name: name, TournamentID: tournamentID, Version: version})
}

func (h *Handler) publishDetail(t *models.TournamentDetail) {
	if t != nil {
		h.publish(events.NameChanged, t.ID, t.Version)
	}
}

// publishChange skips previews and other results that did not write anything.
func (h *Handler) publishChange(c *models.ResultChange) {
	if c != nil && c.Applied {
		h.publishDetail(c.Tournament)
	}
}

// TournamentEvents: GET /tournaments/{id}/events. A server-sent events stream
// of signals only (no tournament state); clients refetch the tournament when
// they see a version newer than the one they hold.
func (h *Handler) TournamentEvents(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(w, r)
	if !ok {
		return
	}
	if h.broker == nil {
		respondError(w, http.StatusServiceUnavailable, "Live updates are not available")
		return
	}

	// Subscribe before reading the version so a write that lands in between is
	// not missed.
	ch, unsubscribe := h.broker.Subscribe(id)
	defer unsubscribe()

	t, err := h.repo.GetTournament(r.Context(), id)
	if err != nil {
		respondRepoErr(w, err)
		return
	}

	// The server's WriteTimeout would otherwise cut the stream after 15s.
	rc := http.NewResponseController(w)
	if err := rc.SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		respondError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	hdr := w.Header()
	hdr.Set("Content-Type", "text/event-stream")
	hdr.Set("Cache-Control", "no-cache")
	hdr.Set("Connection", "keep-alive")
	hdr.Set("X-Accel-Buffering", "no") // stop nginx from buffering the stream
	w.WriteHeader(http.StatusOK)

	send := func(format string, args ...any) bool {
		if _, err := fmt.Fprintf(w, format, args...); err != nil {
			return false
		}
		return rc.Flush() == nil
	}
	sendEvent := func(ev events.Event) bool {
		data, _ := json.Marshal(ev)
		return send("event: %s\ndata: %s\n\n", ev.Name, data)
	}

	// A reconnecting client always refetches once because of this first event.
	if !sendEvent(events.Event{Name: events.NameChanged, TournamentID: id, Version: t.Version}) {
		return
	}

	interval := h.heartbeat
	if interval <= 0 {
		interval = defaultHeartbeat
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case ev, open := <-ch:
			if !open {
				return // broker closed: server is shutting down
			}
			if !sendEvent(ev) {
				return
			}
		case <-ticker.C:
			if !send(": ping\n\n") {
				return
			}
		}
	}
}
