package events

import (
	"testing"
	"time"
)

func recv(t *testing.T, ch <-chan Event) (Event, bool) {
	t.Helper()
	select {
	case ev, ok := <-ch:
		return ev, ok
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for event")
		return Event{}, false
	}
}

func expectNone(t *testing.T, ch <-chan Event) {
	t.Helper()
	select {
	case ev := <-ch:
		t.Fatalf("unexpected event %+v", ev)
	case <-time.After(20 * time.Millisecond):
	}
}

func TestPublishReachesOnlySubscribersOfThatTournament(t *testing.T) {
	b := NewBroker()
	a1, _ := b.Subscribe(1)
	a2, _ := b.Subscribe(1)
	other, _ := b.Subscribe(2)

	b.Publish(Event{Name: NameChanged, TournamentID: 1, Version: 5})

	for _, ch := range []<-chan Event{a1, a2} {
		if ev, _ := recv(t, ch); ev.Version != 5 || ev.TournamentID != 1 {
			t.Fatalf("got %+v", ev)
		}
	}
	expectNone(t, other)
}

func TestUnsubscribeCleansUp(t *testing.T) {
	b := NewBroker()
	ch, unsub := b.Subscribe(1)
	if b.Subscribers(1) != 1 {
		t.Fatal("expected one subscriber")
	}
	unsub()
	unsub() // idempotent
	if b.Subscribers(1) != 0 {
		t.Fatal("expected no subscribers")
	}
	if _, ok := <-ch; ok {
		t.Fatal("channel should be closed")
	}
	b.Publish(Event{TournamentID: 1, Version: 1}) // must not panic
}

func TestSlowSubscriberKeepsNewestEvent(t *testing.T) {
	b := NewBroker()
	ch, _ := b.Subscribe(1)
	for v := 1; v <= subBuffer*3; v++ {
		b.Publish(Event{TournamentID: 1, Version: v})
	}
	var last Event
	for len(ch) > 0 {
		last = <-ch
	}
	if last.Version != subBuffer*3 {
		t.Fatalf("last version = %d, want %d", last.Version, subBuffer*3)
	}
}

func TestCloseReleasesEverySubscriber(t *testing.T) {
	b := NewBroker()
	var chans []<-chan Event
	var unsubs []func()
	for _, id := range []int{1, 1, 2} {
		ch, u := b.Subscribe(id)
		chans = append(chans, ch)
		unsubs = append(unsubs, u)
	}
	b.Close()
	b.Close() // idempotent
	for _, ch := range chans {
		if _, ok := recv(t, ch); ok {
			t.Fatal("channel should be closed")
		}
	}
	for _, u := range unsubs {
		u() // must not double close
	}
}

func TestPublishAndSubscribeAfterCloseDoNotPanic(t *testing.T) {
	b := NewBroker()
	b.Close()
	b.Publish(Event{TournamentID: 1, Version: 1})
	ch, unsub := b.Subscribe(1)
	if _, ok := recv(t, ch); ok {
		t.Fatal("subscribe after close should return a closed channel")
	}
	unsub()
}
