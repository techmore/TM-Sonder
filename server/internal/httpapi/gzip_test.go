package httpapi

import (
	"compress/gzip"
	"crypto/rand"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"tm-sonder/server/internal/api"
	"tm-sonder/server/internal/config"
	"tm-sonder/server/internal/library"
)

func gzipRequest(t testing.TB, h http.HandlerFunc) *http.Response {
	t.Helper()
	ts := httptest.NewServer((&Server{}).withGzip(h))
	t.Cleanup(ts.Close)
	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/x", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func TestGzipOnlyWhatHelps(t *testing.T) {
	large := strings.Repeat("sonder ", gzipMinBytes)
	for _, tc := range []struct {
		name, contentType, body string
		status                  int
		chunk                   int
		gzipped                 bool
	}{
		{"small json", "application/json", `{"ok":true}`, 200, 0, false},
		{"small error", "application/json", `{"error":"no"}`, 404, 0, false},
		{"large json", "application/json", large, 200, 0, true},
		{"large json in small writes", "application/json", large, 201, 100, true},
		{"large text", "text/plain; charset=utf-8", large, 200, 0, true},
		{"no type", "", large, 200, 0, true},
		{"audio", "audio/mp4", large, 200, 0, false},
		{"range", "text/plain", large, 206, 0, false},
		{"not modified", "application/json", "", 304, 0, false},
		{"empty", "application/json", "", 200, 0, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resp := gzipRequest(t, func(w http.ResponseWriter, r *http.Request) {
				if tc.contentType != "" {
					w.Header().Set("Content-Type", tc.contentType)
				}
				w.WriteHeader(tc.status)
				for body := tc.body; body != ""; {
					n := len(body)
					if tc.chunk > 0 {
						n = min(n, tc.chunk)
					}
					if _, err := io.WriteString(w, body[:n]); err != nil {
						t.Error(err)
					}
					body = body[n:]
				}
			})
			if resp.StatusCode != tc.status {
				t.Errorf("status = %d, want %d", resp.StatusCode, tc.status)
			}
			if got := resp.Header.Get("Content-Encoding") == "gzip"; got != tc.gzipped {
				t.Fatalf("gzipped = %v, want %v", got, tc.gzipped)
			}
			body := io.Reader(resp.Body)
			if tc.gzipped {
				zr, err := gzip.NewReader(resp.Body)
				if err != nil {
					t.Fatal(err)
				}
				body = zr
			}
			got, err := io.ReadAll(body)
			if err != nil || string(got) != tc.body {
				t.Errorf("body = %d bytes, %v; want %d", len(got), err, len(tc.body))
			}
		})
	}
}

func TestGzipFlushSendsHeldBackBody(t *testing.T) {
	release := make(chan struct{})
	defer close(release)
	resp := gzipRequest(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "first")
		w.(http.Flusher).Flush()
		<-release
	})
	zr, err := gzip.NewReader(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	got := make([]byte, 5)
	if _, err := io.ReadFull(zr, got); err != nil || string(got) != "first" {
		t.Fatalf("flushed body = %q, %v", got, err)
	}
}

// addAudiobookFile adds an audiobook whose file does not compress, as real
// audio does not.
func (f *fixture) addAudiobookFile(t testing.TB, size int) {
	t.Helper()
	data := make([]byte, size)
	_, _ = rand.Read(data)
	path := filepath.Join(t.TempDir(), "book.m4b")
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	f.store.Upsert(&library.Item{
		MediaItem: api.MediaItem{ID: "book", Title: "Book", Kind: api.KindAudiobook, Format: api.FormatM4B},
		FilePath:  path,
	})
}

// A download keeps its length, so clients can show progress and resume it.
func TestAudiobookDownloadIsNotRecompressed(t *testing.T) {
	f := newFixture(t, nil)
	f.addAudiobookFile(t, 64<<10)
	for _, tc := range []struct {
		rng    string
		status int
		length int64
	}{{"", 200, 64 << 10}, {"bytes=100-299", 206, 200}} {
		req, _ := http.NewRequest(http.MethodGet, f.ts.URL+"/api/audiobooks/book/download", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		if tc.rng != "" {
			req.Header.Set("Range", tc.rng)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		n, _ := io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		if resp.StatusCode != tc.status || resp.Header.Get("Content-Encoding") != "" || resp.ContentLength != tc.length || n != tc.length {
			t.Errorf("range %q: status %d, encoding %q, length %d, read %d", tc.rng,
				resp.StatusCode, resp.Header.Get("Content-Encoding"), resp.ContentLength, n)
		}
	}
}

func newGzipBenchServer(b *testing.B) *Server {
	b.Helper()
	cfg := config.Default()
	cfg.DataDir = b.TempDir()
	store := library.New()
	srv := New(&cfg, store, library.NewScanner(store), nil)
	srv.logger.SetOutput(io.Discard)
	return srv
}

// BenchmarkHealthAfterIdle is a client polling a quiet server, where the
// garbage collector has emptied the compressor pool between requests.
func BenchmarkHealthAfterIdle(b *testing.B) {
	handler := newGzipBenchServer(b).Handler()
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.RemoteAddr, req.Host = "127.0.0.1:1", "127.0.0.1"
	req.Header.Set("Accept-Encoding", "gzip")
	b.ReportAllocs()
	for b.Loop() {
		b.StopTimer()
		runtime.GC()
		runtime.GC()
		b.StartTimer()
		handler.ServeHTTP(httptest.NewRecorder(), req)
	}
}

func BenchmarkAudiobookDownload(b *testing.B) {
	const size = 32 << 20
	srv := newGzipBenchServer(b)
	(&fixture{store: srv.store}).addAudiobookFile(b, size)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()
	b.SetBytes(size)
	for b.Loop() {
		req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/audiobooks/book/download", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			b.Fatal(err)
		}
		if n, _ := io.Copy(io.Discard, resp.Body); n < size {
			b.Fatal("short download: " + strconv.FormatInt(n, 10))
		}
		resp.Body.Close()
	}
}
