// Package events fans out "tournament changed" signals to open SSE streams.
//
// The broker is in memory and assumes a single backend instance. With more than
// one replica, a write on one instance would not reach streams held by another;
// that would need Postgres LISTEN/NOTIFY or similar.
package events

import "sync"

// Event names sent on the wire.
const (
	NameChanged = "changed"
	NameDeleted = "deleted"
)

// Event is a signal only. It never carries tournament state; clients refetch
// the tournament through the normal API.
type Event struct {
	Name         string `json:"-"`
	TournamentID int    `json:"tournament_id"`
	Version      int    `json:"version"`
}

// subBuffer is small on purpose: events are signals, so a slow client only
// needs the newest one.
const subBuffer = 4

type Broker struct {
	mu     sync.Mutex
	closed bool
	subs   map[int]map[chan Event]struct{}
}

func NewBroker() *Broker {
	return &Broker{subs: make(map[int]map[chan Event]struct{})}
}

// Subscribe returns a channel of events for one tournament and a function that
// removes the subscription. The channel is closed by Close. After Close,
// Subscribe returns an already closed channel.
func (b *Broker) Subscribe(tournamentID int) (<-chan Event, func()) {
	ch := make(chan Event, subBuffer)
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed {
		close(ch)
		return ch, func() {}
	}
	if b.subs[tournamentID] == nil {
		b.subs[tournamentID] = make(map[chan Event]struct{})
	}
	b.subs[tournamentID][ch] = struct{}{}
	return ch, func() { b.unsubscribe(tournamentID, ch) }
}

func (b *Broker) unsubscribe(tournamentID int, ch chan Event) {
	b.mu.Lock()
	defer b.mu.Unlock()
	set := b.subs[tournamentID]
	if _, ok := set[ch]; !ok {
		return // already removed, or Close got there first
	}
	delete(set, ch)
	close(ch)
	if len(set) == 0 {
		delete(b.subs, tournamentID)
	}
}

// Publish never blocks. If a subscriber's buffer is full, its oldest event is
// dropped so the newest one still arrives.
func (b *Broker) Publish(ev Event) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed {
		return
	}
	for ch := range b.subs[ev.TournamentID] {
		for {
			select {
			case ch <- ev:
			default:
				select {
				case <-ch:
				default:
				}
				continue
			}
			break
		}
	}
}

// Close ends every stream. It is safe to call more than once.
func (b *Broker) Close() {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed {
		return
	}
	b.closed = true
	for _, set := range b.subs {
		for ch := range set {
			close(ch)
		}
	}
	b.subs = nil
}

// Subscribers reports how many streams are open for a tournament.
func (b *Broker) Subscribers(tournamentID int) int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.subs[tournamentID])
}
