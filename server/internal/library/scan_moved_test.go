package library

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"tm-sonder/server/internal/config"
)

// movedLibrary scans n episodes, moves the library to a new path, and scans
// again, returning the scanner and the library at its new path.
func movedLibrary(tb testing.TB, n int) (*Scanner, []config.Library, map[string]bool) {
	tb.Helper()
	parent := tb.TempDir()
	oldRoot, newRoot := filepath.Join(parent, "old"), filepath.Join(parent, "new")
	for i := 0; i < n; i++ {
		p := filepath.Join(oldRoot, fmt.Sprintf("Show %03d/Season 01/Show %03d - S01E%02d.mkv", i/20, i/20, i%20+1))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			tb.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			tb.Fatal(err)
		}
	}
	store := New()
	sc := NewScanner(store)
	if _, err := sc.ScanAll([]config.Library{{ID: "tv", Name: "TV", Path: oldRoot, Kind: "tvShow"}}); err != nil {
		tb.Fatal(err)
	}
	ids := make(map[string]bool, n)
	for _, item := range store.InternalItems() {
		ids[item.ID] = true
	}
	if err := os.Rename(oldRoot, newRoot); err != nil {
		tb.Fatal(err)
	}
	libs := []config.Library{{ID: "tv", Name: "TV", Path: newRoot, Kind: "tvShow"}}
	if res, err := sc.ScanAll(libs); err != nil || res.Updated != n || res.Added != 0 || res.Removed != 0 {
		tb.Fatalf("scan after move = %+v, %v; want %d updated only", res, err, n)
	}
	return sc, libs, ids
}

func TestMovedLibraryKeepsItemIDs(t *testing.T) {
	sc, libs, ids := movedLibrary(t, 45)
	if res, err := sc.ScanAll(libs); err != nil || res.Skipped != 45 {
		t.Fatalf("rescan = %+v, %v; want everything skipped", res, err)
	}
	items := sc.store.InternalItems()
	if len(items) != len(ids) {
		t.Fatalf("items = %d, want %d", len(items), len(ids))
	}
	for _, item := range items {
		if !ids[item.ID] {
			t.Errorf("%s got a new ID", item.FilePath)
		}
		if _, err := os.Stat(item.FilePath); err != nil {
			t.Errorf("stale path: %v", err)
		}
	}
}

// Items at a moved path never match by path ID, so each one is looked up by
// stable key on every scan.
func BenchmarkRescanMovedLibrary(b *testing.B) {
	for _, n := range []int{1000, 10000} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			sc, libs, _ := movedLibrary(b, n)
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if res, err := sc.ScanAll(libs); err != nil || res.Skipped != n {
					b.Fatalf("scan: %+v %v", res, err)
				}
			}
		})
	}
}
