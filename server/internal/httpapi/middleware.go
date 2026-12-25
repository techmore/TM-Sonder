package httpapi

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/pprof"
	"strings"
	"sync"
)

// gzipMinBytes is the smallest body worth compressing. Below it the saving is
// lost in the packet that has to be sent anyway, while a compressor costs
// about 800 KB to set up whenever the pool is empty.
const gzipMinBytes = 1024

// gzipWriter wraps a ResponseWriter, compressing text bodies of at least
// gzipMinBytes. The header is held back until the first gzipMinBytes, a Flush,
// or Close settles which encoding is used. Bodiless responses and media (whose
// bytes are already compressed, and whose ranges and length refer to the
// original file) pass straight through.
type gzipWriter struct {
	http.ResponseWriter
	gz     *gzip.Writer // non-nil once compressing
	plain  bool         // header sent, body passes through unchanged
	status int          // held-back status, 0 before WriteHeader
	buf    []byte       // held-back body
}

func (g *gzipWriter) WriteHeader(code int) {
	if g.gz != nil || g.plain {
		g.ResponseWriter.WriteHeader(code)
		return
	}
	if g.status != 0 {
		return
	}
	g.status = code
	if code == http.StatusNoContent || code == http.StatusNotModified ||
		code == http.StatusPartialContent || !compressibleType(g.Header().Get("Content-Type")) {
		g.startPlain()
	}
}

func (g *gzipWriter) Write(p []byte) (int, error) {
	if g.status == 0 {
		g.WriteHeader(http.StatusOK)
	}
	switch {
	case g.plain:
		return g.ResponseWriter.Write(p)
	case g.gz != nil:
		return g.gz.Write(p)
	case len(g.buf)+len(p) < gzipMinBytes:
		g.buf = append(g.buf, p...)
		return len(p), nil
	}
	if err := g.startGzip(); err != nil {
		return 0, err
	}
	return g.gz.Write(p)
}

// ReadFrom lets file downloads that pass through keep using sendfile.
func (g *gzipWriter) ReadFrom(r io.Reader) (int64, error) {
	if g.status == 0 {
		g.WriteHeader(http.StatusOK)
	}
	if rf, ok := g.ResponseWriter.(io.ReaderFrom); ok && g.plain {
		return rf.ReadFrom(r)
	}
	return io.Copy(struct{ io.Writer }{g}, r)
}

// Flush sends what is held back, then propagates to the compressor and the
// underlying writer.
func (g *gzipWriter) Flush() {
	if g.status == 0 {
		g.WriteHeader(http.StatusOK)
	}
	if !g.plain {
		if g.gz == nil {
			_ = g.startGzip()
		}
		_ = g.gz.Flush()
	}
	if f, ok := g.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (g *gzipWriter) startPlain() {
	g.plain = true
	g.ResponseWriter.WriteHeader(g.status)
}

func (g *gzipWriter) startGzip() error {
	g.Header().Set("Content-Encoding", "gzip")
	g.Header().Del("Content-Length")
	g.ResponseWriter.WriteHeader(g.status)
	g.gz = gzPool.Get().(*gzip.Writer)
	g.gz.Reset(g.ResponseWriter)
	_, err := g.gz.Write(g.buf)
	g.buf = nil
	return err
}

// Close finishes the response. A body that stayed small is sent as it is.
func (g *gzipWriter) Close() {
	if g.gz != nil {
		_ = g.gz.Close()
		gzPool.Put(g.gz)
		return
	}
	if g.status != 0 && !g.plain {
		g.startPlain()
		_, _ = g.ResponseWriter.Write(g.buf)
	}
}

// compressibleType reports whether a response of this type is worth
// compressing. Handlers that set no type are assumed to send text.
func compressibleType(contentType string) bool {
	base, _, _ := strings.Cut(contentType, ";")
	base = strings.ToLower(strings.TrimSpace(base))
	switch base {
	case "", "application/json", "application/javascript", "application/xml", "image/svg+xml":
		return true
	}
	return strings.HasPrefix(base, "text/")
}

var gzPool = sync.Pool{
	New: func() any { return gzip.NewWriter(nil) },
}

func newGzipWriter(w http.ResponseWriter) *gzipWriter {
	return &gzipWriter{ResponseWriter: w}
}

// withLocalPprof mounts net/http/pprof only for loopback peers. It is
// registered on the same mux under /debug/pprof/*.
func withLocalPprof(next http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/debug/pprof/", pprof.Index)
	mux.HandleFunc("/debug/pprof/cmdline", pprof.Cmdline)
	mux.HandleFunc("/debug/pprof/profile", pprof.Profile)
	mux.HandleFunc("/debug/pprof/symbol", pprof.Symbol)
	mux.HandleFunc("/debug/pprof/trace", pprof.Trace)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/debug/pprof") {
			next.ServeHTTP(w, r)
			return
		}
		if !isLoopback(peerHost(r)) {
			http.NotFound(w, r)
			return
		}
		mux.ServeHTTP(w, r)
	})
}
