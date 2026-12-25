package library

import (
	"os"
	"path/filepath"
	"testing"

	"tm-sonder/server/internal/config"
)

func writeTestFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
}

// Listings are shared between the files of one scan, so artwork and subtitles
// that arrive between scans must still be picked up by the next one.
func TestScanNoticesFilesAddedBetweenScans(t *testing.T) {
	root := t.TempDir()
	media := filepath.Join(root, "Author", "Title", "Title.epub")
	writeTestFile(t, media)
	writeTestFile(t, filepath.Join(root, "Author", "Other", "Other.epub"))
	libs := []config.Library{{ID: "books", Name: "Books", Path: root, Kind: "ebook"}}
	store := New()
	sc := NewScanner(store)
	scan := func(wantUpdated int) *Item {
		t.Helper()
		res, err := sc.ScanAll(libs)
		if err != nil || res.Updated != wantUpdated {
			t.Fatalf("scan = %+v, %v; want %d updated", res, err, wantUpdated)
		}
		item, ok := store.Get(StableID(CanonicalMediaPath(media)))
		if !ok {
			t.Fatal("item missing")
		}
		return item
	}

	if item := scan(0); item.PosterPath != "" || len(item.SidecarPaths) != 0 {
		t.Fatalf("unexpected assets: %q %v", item.PosterPath, item.SidecarPaths)
	}
	writeTestFile(t, filepath.Join(filepath.Dir(media), "Cover.JPG"))
	if item := scan(1); item.PosterPath != filepath.Join(filepath.Dir(CanonicalMediaPath(media)), "Cover.JPG") {
		t.Fatal("new cover was not found")
	}
	writeTestFile(t, filepath.Join(filepath.Dir(media), "Title.en.srt"))
	if item := scan(1); len(item.SidecarPaths) != 1 {
		t.Fatalf("sidecars = %v", item.SidecarPaths)
	}
	scan(0)
}

func TestFirstExistingLookupOrder(t *testing.T) {
	cases := []struct {
		name  string
		files []string // relative to the parent; a trailing slash makes a directory
		want  string
	}{
		{"exact beats other casing", []string{"f/Poster.jpg", "f/folder.png"}, "f/folder.png"},
		{"name order", []string{"f/folder.jpg", "f/cover.jpg"}, "f/cover.jpg"},
		{"other casing", []string{"f/FOLDER.JPG"}, "f/FOLDER.JPG"},
		{"own folder beats parent", []string{"poster.jpg", "f/Movie É-poster.png"}, "f/Movie É-poster.png"},
		{"parent", []string{"f/notes.txt", "cover.png"}, "cover.png"},
		{"directory is not artwork", []string{"f/poster.jpg/", "f/cover.png"}, "f/cover.png"},
		{"nothing", []string{"f/notes.txt"}, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			parent := t.TempDir()
			for _, f := range tc.files {
				if f[len(f)-1] == '/' {
					if err := os.MkdirAll(filepath.Join(parent, f), 0o755); err != nil {
						t.Fatal(err)
					}
					continue
				}
				writeTestFile(t, filepath.Join(parent, f))
			}
			want := tc.want
			if want != "" {
				want = filepath.Join(parent, want)
			}
			got := NewScanner(New()).firstExisting(filepath.Join(parent, "f"), parent, artworkPosterNames, "Movie É")
			if got != want {
				t.Fatalf("got %q, want %q", got, want)
			}
		})
	}
}

func TestFirstExistingFollowsSymlinkedArtwork(t *testing.T) {
	folder := t.TempDir()
	target := filepath.Join(t.TempDir(), "art.jpg")
	writeTestFile(t, target)
	link := filepath.Join(folder, "poster.jpg")
	if err := os.Symlink(target, link); err != nil {
		t.Skip(err)
	}
	if got := NewScanner(New()).firstExisting(folder, folder, artworkPosterNames, "Movie"); got != link {
		t.Fatalf("got %q, want %q", got, link)
	}
}
