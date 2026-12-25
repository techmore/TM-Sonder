package httpapi

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"tm-sonder/server/internal/api"
)

// newActivityStore opens a store with the given accounts, each holding saved
// positions for a number of titles.
func newActivityStore(tb testing.TB, users, positions int) *accountActivityStore {
	tb.Helper()
	store, err := openAccountActivity(filepath.Join(tb.TempDir(), "account-activity.json"))
	if err != nil {
		tb.Fatal(err)
	}
	progress := make([]api.ProgressRecord, positions)
	for i := range progress {
		id := fmt.Sprintf("item-%06d", i)
		progress[i] = api.ProgressRecord{ID: "p-" + id, ItemID: id, Seconds: float64(i), Duration: 3600, UpdatedAt: time.Unix(1_700_000_000, 0).UTC()}
	}
	for u := range users {
		name := fmt.Sprintf("user%d", u)
		if err := store.ensure(name, name, progress, api.ReadingState{}); err != nil {
			tb.Fatal(err)
		}
	}
	return store
}

func TestAccountActivityRejectedSaveDoesNotWrite(t *testing.T) {
	store := newActivityStore(t, 1, 1)
	_, generation := store.progressSnapshotWithGeneration("user0")
	if err := os.Remove(store.path); err != nil {
		t.Fatal(err)
	}
	stale := api.ProgressRecord{ItemID: "item-000000", Seconds: 9, UpdatedAt: time.Unix(1_600_000_000, 0).UTC()}
	if saved, err := store.setProgressIfCurrent("user0", stale, nil); err != nil || saved {
		t.Fatalf("stale save = %v, %v", saved, err)
	}
	if _, err := os.Stat(store.path); !os.IsNotExist(err) {
		t.Fatalf("a rejected save rewrote the file: %v", err)
	}
	if _, after := store.progressSnapshotWithGeneration("user0"); after != generation {
		t.Fatalf("a rejected save changed the generation: %d -> %d", generation, after)
	}
}

func TestAccountActivitySaveIsDurableAndIsolated(t *testing.T) {
	store := newActivityStore(t, 2, 1)
	if saved, err := store.setProgressIfCurrent("user0", api.ProgressRecord{ItemID: "item-000000", Seconds: 42}, nil); err != nil || !saved {
		t.Fatalf("save = %v, %v", saved, err)
	}
	reopened, err := openAccountActivity(store.path)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []*accountActivityStore{store, reopened} {
		if rec, _ := s.progressFor("user0", "item-000000"); rec.Seconds != 42 {
			t.Errorf("saved position = %v, want 42", rec.Seconds)
		}
		if rec, _ := s.progressFor("user1", "item-000000"); rec.Seconds != 0 {
			t.Errorf("other account position = %v, want 0", rec.Seconds)
		}
	}
}

// TestAccountActivityReadsDuringSave holds the save lock, as a slow disk would.
func TestAccountActivityReadsDuringSave(t *testing.T) {
	store := newActivityStore(t, 1, 1)
	store.writeMu.Lock()
	defer store.writeMu.Unlock()
	done := make(chan struct{})
	go func() {
		store.progressFor("user0", "item-000000")
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("reading a position waited for a save")
	}
}

func BenchmarkAccountProgressSave(b *testing.B) {
	store := newActivityStore(b, 4, 1000)
	start := time.Now()
	b.ReportAllocs()
	for i := 0; b.Loop(); i++ {
		rec := api.ProgressRecord{ID: "p", ItemID: "item-000001", Seconds: float64(i), UpdatedAt: start.Add(time.Duration(i+1) * time.Second)}
		if _, err := store.setProgressIfCurrent("user0", rec, nil); err != nil {
			b.Fatal(err)
		}
	}
}

// BenchmarkAccountProgressReadDuringSaves is how long a position lookup takes
// while another client keeps saving.
func BenchmarkAccountProgressReadDuringSaves(b *testing.B) {
	store := newActivityStore(b, 4, 1000)
	stop, stopped := make(chan struct{}), make(chan struct{})
	start := time.Now()
	go func() {
		defer close(stopped)
		for i := 0; ; i++ {
			select {
			case <-stop:
				return
			default:
			}
			rec := api.ProgressRecord{ID: "p", ItemID: "item-000001", UpdatedAt: start.Add(time.Duration(i+1) * time.Second)}
			_, _ = store.setProgressIfCurrent("user0", rec, nil)
		}
	}()
	for b.Loop() {
		store.progressFor("user1", "item-000002")
		time.Sleep(100 * time.Microsecond) // a request, not a busy loop
	}
	b.StopTimer()
	close(stop)
	<-stopped
}
