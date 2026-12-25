package httpapi

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"tm-sonder/server/internal/api"
	"tm-sonder/server/internal/config"
	"tm-sonder/server/internal/library"
)

func newUserLibraryBench(b *testing.B, users, items int) *Server {
	b.Helper()
	cfg := config.Default()
	cfg.DataDir = b.TempDir()
	store := library.New()
	batch := make([]*library.Item, 0, items)
	for i := range items {
		id := fmt.Sprintf("item-%06d", i)
		batch = append(batch, &library.Item{
			MediaItem: api.MediaItem{
				ID: id, Title: "Title " + id, Kind: api.KindMovie, Format: api.FormatMP4,
				Summary: fmt.Sprintf("A two sentence summary for film number %d. It is here so the body has a realistic size.", i),
				Tags:    []string{"bench"},
			},
			FilePath: "/media/" + id + ".mp4",
		})
	}
	store.Upsert(batch...)
	srv := New(&cfg, store, library.NewScanner(store), nil)
	srv.logger.SetOutput(io.Discard)
	for u := range users {
		if err := srv.accountActivity.ensure(fmt.Sprintf("user%d", u), "", nil, api.ReadingState{}); err != nil {
			b.Fatal(err)
		}
	}
	return srv
}

// BenchmarkUserLibraryAfterCheckpoint is one signed-in client saving progress
// and then loading the library again.
func BenchmarkUserLibraryAfterCheckpoint(b *testing.B) {
	srv := newUserLibraryBench(b, 1, 10000)
	srv.libraryPayloadForUser("user0", true, "")
	start := time.Now()
	b.ReportAllocs()
	for i := 0; b.Loop(); i++ {
		b.StopTimer()
		rec := api.ProgressRecord{ID: "p", ItemID: "item-000001", Seconds: float64(i), UpdatedAt: start.Add(time.Duration(i+1) * time.Second)}
		if _, err := srv.accountActivity.setProgressIfCurrent("user0", rec, nil); err != nil {
			b.Fatal(err)
		}
		b.StartTimer()
		srv.libraryPayloadForUser("user0", true, "")
	}
}

// BenchmarkUserLibraryRevalidate is several signed-in clients checking a
// library copy that is already current.
func BenchmarkUserLibraryRevalidate(b *testing.B) {
	const users = 4
	srv := newUserLibraryBench(b, users, 10000)
	etags := make([]string, users)
	for u := range etags {
		_, _, etags[u] = srv.libraryPayloadForUser(fmt.Sprintf("user%d", u), true, "")
	}
	b.ReportAllocs()
	for i := 0; b.Loop(); i++ {
		u := i % users
		if _, _, etag := srv.libraryPayloadForUser(fmt.Sprintf("user%d", u), true, etags[u]); etag != etags[u] {
			b.Fatalf("etag = %s, want %s", etag, etags[u])
		}
	}
}

// TestAccountLibraryReusesCatalogSafely checks that sharing the grouped catalog
// between accounts leaks neither progress nor a superseded catalog.
func TestAccountLibraryReusesCatalogSafely(t *testing.T) {
	f := newFixture(t, nil)
	f.addItem(t, "movie", "Movie")
	if err := f.s.accounts.Setup("owner", "a long enough password"); err != nil {
		t.Fatal(err)
	}
	code, _, _ := f.s.accounts.InviteInfo("owner")
	if err := f.s.accounts.Signup("reader", "a long enough password", code); err != nil {
		t.Fatal(err)
	}
	tokens := map[string]string{}
	for _, user := range []string{"owner", "reader"} {
		token, _, err := f.s.accounts.CreateSession(user)
		if err != nil {
			t.Fatal(err)
		}
		tokens[user] = token
	}
	load := func(user, etag string) (int, string, []api.MediaItem) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/library", nil)
		req.Header.Set("Authorization", "Bearer "+tokens[user])
		req.Header.Set("If-None-Match", etag)
		rec := httptest.NewRecorder()
		f.s.mux.ServeHTTP(rec, req)
		var body api.LibraryResponse
		if rec.Code == http.StatusOK {
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
		}
		return rec.Code, rec.Header().Get("ETag"), body.Items
	}
	save := func(user string, seconds float64) {
		t.Helper()
		rec := api.ProgressRecord{ItemID: "movie", Seconds: seconds}
		if saved, err := f.s.accountActivity.setProgressIfCurrent(user, rec, nil); err != nil || !saved {
			t.Fatalf("save = %v, %v", saved, err)
		}
	}

	_, before, _ := load("owner", "")
	_, readerTag, _ := load("reader", "")
	save("owner", 120)
	status, after, items := load("owner", before)
	if status != http.StatusOK || after == before || items[0].ProgressSeconds != 120 {
		t.Fatalf("after save: status %d, etag %s -> %s, items %+v", status, before, after, items)
	}
	if status, _, _ = load("reader", readerTag); status != http.StatusNotModified {
		t.Fatalf("other account status = %d, want 304", status)
	}
	if _, _, items = load("reader", ""); items[0].ProgressSeconds != 0 {
		t.Fatalf("other account sees progress %v", items[0].ProgressSeconds)
	}

	// A current copy is confirmed without building the body again.
	f.s.libUsers = nil
	if status, _, _ = load("owner", after); status != http.StatusNotModified {
		t.Fatalf("revalidation status = %d, want 304", status)
	}
	if len(f.s.libUsers) != 0 {
		t.Fatal("revalidation rebuilt the library body")
	}

	f.addItem(t, "second", "Second")
	if status, _, items = load("owner", after); status != http.StatusOK || len(items) != 2 {
		t.Fatalf("after catalog change: status %d, %d items", status, len(items))
	}
}

func TestSettingsChangeRefreshesTheLibrary(t *testing.T) {
	f := newFixture(t, nil)
	f.s.configPath = filepath.Join(t.TempDir(), "config.json")
	if err := f.s.accounts.Setup("owner", "a-long-test-password"); err != nil {
		t.Fatal(err)
	}
	token, _, err := f.s.accounts.CreateSession("owner")
	if err != nil {
		t.Fatal(err)
	}
	for name, signIn := range map[string]bool{"signed in": true, "shared": false} {
		t.Run(name, func(t *testing.T) {
			do := func(method, path, body, etag string) *httptest.ResponseRecorder {
				req := httptest.NewRequest(method, path, strings.NewReader(body))
				req.RemoteAddr, req.Host = "127.0.0.1:1234", "127.0.0.1:8797"
				req.Header.Set("If-None-Match", etag)
				if signIn {
					req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: token})
				}
				rec := httptest.NewRecorder()
				f.s.Handler().ServeHTTP(rec, req)
				return rec
			}
			etag := do(http.MethodGet, "/api/library", "", "").Header().Get("ETag")
			if rec := do(http.MethodGet, "/api/library", "", etag); rec.Code != http.StatusNotModified {
				t.Fatalf("unchanged library = %d, want 304", rec.Code)
			}
			if rec := do(http.MethodPatch, "/api/settings", `{"moviesLayout":"list"}`, ""); rec.Code != http.StatusOK {
				t.Fatalf("settings = %d %s", rec.Code, rec.Body)
			}
			if rec := do(http.MethodGet, "/api/library", "", etag); rec.Code != http.StatusOK {
				t.Fatalf("library after a settings change = %d, want 200", rec.Code)
			}
		})
	}
}
