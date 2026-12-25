package library

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"tm-sonder/server/internal/config"
)

// writeBenchLibrary lays out n empty media files in one of the folder shapes
// the scanner meets in practice.
func writeBenchLibrary(tb testing.TB, shape string, n int) config.Library {
	tb.Helper()
	root := tb.TempDir()
	kind := map[string]string{"tv": "tvShow", "flat": "ebook", "books": "ebook", "movies": "movie"}[shape]
	for i := 0; i < n; i++ {
		var p string
		switch shape {
		case "tv": // 10 seasons of 20 episodes per show
			p = fmt.Sprintf("Show %03d/Season %02d/Show %03d - S%02dE%02d.mkv", i/200, i/20%10+1, i/200, i/20%10+1, i%20+1)
		case "flat": // every file in one folder
			p = fmt.Sprintf("Author - Title %05d.epub", i)
		case "books": // one folder per title, no cover
			p = fmt.Sprintf("Author %03d/Title %05d/Title %05d.epub", i/20, i, i)
		case "movies": // one folder per title under one root, with a poster
			p = fmt.Sprintf("Movie %05d (2001)/Movie %05d (2001).mkv", i, i)
		}
		p = filepath.Join(root, p)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			tb.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			tb.Fatal(err)
		}
		if shape == "movies" {
			if err := os.WriteFile(filepath.Join(filepath.Dir(p), "poster.jpg"), []byte("x"), 0o644); err != nil {
				tb.Fatal(err)
			}
		}
	}
	return config.Library{ID: "lib-" + shape, Name: shape, Path: root, Kind: kind}
}

func BenchmarkScan(b *testing.B) {
	for _, shape := range []string{"tv", "flat", "books", "movies"} {
		for _, n := range []int{1000, 5000} {
			lib := writeBenchLibrary(b, shape, n)
			libs := []config.Library{lib}
			b.Run(fmt.Sprintf("first/%s/%d", shape, n), func(b *testing.B) {
				b.ReportAllocs()
				for i := 0; i < b.N; i++ {
					if res, err := NewScanner(New()).ScanAll(libs); err != nil || res.Added != n {
						b.Fatalf("scan: %+v %v", res, err)
					}
				}
			})
			b.Run(fmt.Sprintf("unchanged/%s/%d", shape, n), func(b *testing.B) {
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
			})
		}
	}
}

func BenchmarkScanOneChanged(b *testing.B) {
	lib := writeBenchLibrary(b, "tv", 5000)
	sc := NewScanner(New())
	if _, err := sc.ScanAll([]config.Library{lib}); err != nil {
		b.Fatal(err)
	}
	changed := filepath.Join(lib.Path, "Show 000/Season 01/Show 000 - S01E01.mkv")
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		at := time.Unix(int64(1_000_000+i), 0)
		if err := os.Chtimes(changed, at, at); err != nil {
			b.Fatal(err)
		}
		if res, err := sc.ScanAll([]config.Library{lib}); err != nil || res.Updated != 1 {
			b.Fatalf("scan: %+v %v", res, err)
		}
	}
}
