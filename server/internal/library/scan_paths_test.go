package library

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"tm-sonder/server/internal/config"
)

// The scanner must store the same path CanonicalMediaPath yields, or imported
// and scanned copies of one file would get different IDs.
func TestScanStoresCanonicalPaths(t *testing.T) {
	parent := t.TempDir()
	realRoot := filepath.Join(parent, "real", "library")
	for _, rel := range []string{"One (2001)/One (2001).mkv", "Nested/Two (2002)/Two (2002).mkv", "outside.mkv"} {
		p := filepath.Join(realRoot, rel)
		if rel == "outside.mkv" {
			p = filepath.Join(parent, rel)
		}
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// The root is reached through a linked parent; links inside it are skipped.
	if err := os.Symlink(filepath.Join(parent, "real"), filepath.Join(parent, "link")); err != nil {
		t.Skip(err)
	}
	if err := os.Symlink(filepath.Join(parent, "outside.mkv"), filepath.Join(realRoot, "linked.mkv")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(realRoot, "Nested"), filepath.Join(realRoot, "Nested link")); err != nil {
		t.Fatal(err)
	}

	for _, root := range []string{realRoot, filepath.Join(parent, "link", "library")} {
		store := New()
		if _, err := NewScanner(store).ScanAll([]config.Library{{ID: "m", Name: "M", Path: root, Kind: "movie"}}); err != nil {
			t.Fatal(err)
		}
		items := store.InternalItems()
		if len(items) != 2 {
			t.Fatalf("%s: got %d items, want 2", root, len(items))
		}
		for _, item := range items {
			want := CanonicalMediaPath(item.FilePath)
			if item.FilePath != want || item.ID != StableID(want) || item.SourceRelativePath == "" {
				t.Errorf("%s: path %q id %q rel %q, want path %q", root, item.FilePath, item.ID, item.SourceRelativePath, want)
			}
		}
	}
}

// The common rescan: every file unchanged, each title with its own poster.
func BenchmarkRescanUnchangedMovies(b *testing.B) {
	const n = 5000
	root := b.TempDir()
	for i := 0; i < n; i++ {
		dir := filepath.Join(root, fmt.Sprintf("Movie %05d (2001)", i))
		if err := os.MkdirAll(dir, 0o755); err != nil {
			b.Fatal(err)
		}
		for _, name := range []string{filepath.Base(dir) + ".mkv", "poster.jpg", "fanart.jpg"} {
			if err := os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o644); err != nil {
				b.Fatal(err)
			}
		}
	}
	libs := []config.Library{{ID: "m", Name: "M", Path: root, Kind: "movie"}}
	sc := NewScanner(New())
	if _, err := sc.ScanAll(libs); err != nil {
		b.Fatal(err)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if res, err := sc.ScanAll(libs); err != nil || res.Skipped != n {
			b.Fatalf("scan: %+v %v", res, err)
		}
	}
}
