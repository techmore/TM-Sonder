package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"tm-sonder/server/internal/api"
	"tm-sonder/server/internal/config"
	"tm-sonder/server/internal/library"
	"tm-sonder/server/internal/probe"
)

// waitingProber holds a library scan open until the scanner is shut down.
type waitingProber struct{ started chan struct{} }

func (p waitingProber) ProbeResult(ctx context.Context, _ string, _ int64, _ time.Time) (*probe.Result, error) {
	close(p.started)
	<-ctx.Done()
	return nil, ctx.Err()
}

func progressSeconds(t *testing.T, body, id string) float64 {
	t.Helper()
	var payload struct {
		Progress []api.ProgressRecord `json:"progress"`
	}
	if err := json.Unmarshal([]byte(body), &payload); err != nil {
		t.Fatalf("progress payload: %v", err)
	}
	for _, record := range payload.Progress {
		if record.ItemID == id {
			return record.Seconds
		}
	}
	return -1
}

func saveSeconds(t *testing.T, f *fixture, id string, seconds int) {
	t.Helper()
	resp, err := http.Post(f.ts.URL+"/api/progress/"+id, "application/json",
		strings.NewReader(fmt.Sprintf(`{"seconds":%d,"duration":1000}`, seconds)))
	if err != nil {
		t.Fatal(err)
	}
	if body := readAll(t, resp); resp.StatusCode != http.StatusOK {
		t.Fatalf("save progress: %d %s", resp.StatusCode, body)
	}
}

// A returning browser tab asks for saved positions only. It must get the
// newest ones even while a scan is running, when /api/library deliberately
// keeps serving the copy it built before the scan, and it must not have to
// download the catalog to get them.
func TestProgressListIsSmallAndCurrentDuringScan(t *testing.T) {
	f := newFixture(t, nil)
	offline := "offline"
	items := make([]*library.Item, 0, 5000)
	for i := 0; i < 5000; i++ {
		items = append(items, &library.Item{
			MediaItem: api.MediaItem{
				ID: fmt.Sprintf("movie-%d", i), Title: fmt.Sprintf("Movie %d", i),
				Kind: api.KindMovie, Format: api.FormatMP4, Tags: []string{}, LibraryID: &offline,
			},
			FilePath: fmt.Sprintf("/media/Movie %d.mp4", i),
		})
	}
	f.store.Upsert(items...)
	saveSeconds(t, f, "movie-7", 100)
	_, before := get(t, f.ts.URL+"/api/library")

	// One unprobed file keeps the scan open. The other library is unreachable,
	// so its catalog entries are preserved.
	fresh := t.TempDir()
	if err := os.WriteFile(filepath.Join(fresh, "New.mp4"), []byte("video"), 0o600); err != nil {
		t.Fatal(err)
	}
	prober := waitingProber{started: make(chan struct{})}
	f.s.scanner.SetProber(prober, 1)
	scanned := make(chan struct{})
	go func() {
		defer close(scanned)
		_, _ = f.s.scanner.ScanAll([]config.Library{
			{ID: offline, Name: "Offline", Path: filepath.Join(fresh, "missing"), Kind: "movie"},
			{ID: "fresh", Name: "Fresh", Path: fresh, Kind: "movie"},
		})
	}()
	defer func() {
		f.s.scanner.Shutdown()
		<-scanned
	}()
	<-prober.started

	saveSeconds(t, f, "movie-7", 250)
	_, during := get(t, f.ts.URL+"/api/library")
	resp, body := get(t, f.ts.URL+"/api/progress")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /api/progress = %d; the only alternative, /api/library, is %d bytes and reports %v seconds after 250 was saved",
			resp.StatusCode, len(during), progressSeconds(t, during, "movie-7"))
	}
	if got := progressSeconds(t, body, "movie-7"); got != 250 {
		t.Errorf("progress during a scan = %v, want 250", got)
	}
	if len(body)*100 > len(before) {
		t.Errorf("progress list is %d bytes, want under 1%% of the %d byte library", len(body), len(before))
	}
}

// Signed-in accounts see their own positions and nobody else's.
func TestProgressListIsPrivateToTheAccount(t *testing.T) {
	f := newFixture(t, func(cfg *config.Config) {
		cfg.AllowLAN = true
		cfg.PairingToken = "pair-me"
	})
	f.addItem(t, "movie-1", "Dune")
	if err := f.s.accounts.Setup("owner", "a-long-test-password"); err != nil {
		t.Fatal(err)
	}
	session, _, err := f.s.accounts.CreateSession("owner")
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, bearer, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.RemoteAddr = "192.168.3.50:50123"
		r.Host = "sonder.example:8096"
		if bearer != "" {
			r.Header.Set("Authorization", "Bearer "+bearer)
		}
		w := httptest.NewRecorder()
		f.s.Handler().ServeHTTP(w, r)
		return w
	}
	if w := call(http.MethodPost, "/api/progress/movie-1", session, `{"seconds":42,"duration":100}`); w.Code != http.StatusOK {
		t.Fatalf("save progress: %d %s", w.Code, w.Body)
	}
	own := call(http.MethodGet, "/api/progress", session, "")
	if own.Code != http.StatusOK || progressSeconds(t, own.Body.String(), "movie-1") != 42 {
		t.Errorf("owner progress: %d %s", own.Code, own.Body)
	}
	shared := call(http.MethodGet, "/api/progress", "pair-me", "")
	if shared.Code != http.StatusOK || progressSeconds(t, shared.Body.String(), "movie-1") != -1 {
		t.Errorf("another client can see the owner's progress: %d %s", shared.Code, shared.Body)
	}
	if w := call(http.MethodGet, "/api/progress", "", ""); w.Code != http.StatusUnauthorized {
		t.Errorf("signed-out request = %d, want 401", w.Code)
	}
}
