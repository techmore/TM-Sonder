package httpapi

import (
	"net/http"
	"os"
	"regexp"
	"strings"
	"testing"
)

// openWithoutSignIn lists every route a visitor may reach without signing in.
// Add to it only on purpose: anything else must answer "sign in first".
var openWithoutSignIn = map[string]string{
	"GET /account/login":             "sign-in page",
	"GET /account/setup":             "first account; needs the pairing token",
	"GET /account/signup":            "invited people only",
	"GET /oauth2/start":              "sign-in",
	"GET /oauth2/link":               "sign-in",
	"GET /oauth2/callback":           "sign-in",
	"GET /api/auth/session":          "sign-in state",
	"POST /api/auth/login":           "sign-in",
	"POST /api/auth/setup":           "first account; needs the pairing token",
	"POST /api/auth/signup":          "invited people only",
	"POST /api/auth/logout":          "sign-out",
	"GET /shared/queue/{token}":      "a queue its owner chose to share",
	"GET /ping":                      "app discovery",
	"GET /status":                    "app discovery",
	"POST /login":                    "app sign-in",
	"GET /System/Info/Public":        "app discovery",
	"GET /QuickConnect/Enabled":      "app discovery",
	"POST /Users/AuthenticateByName": "app sign-in",
	"GET /youtube.js":                "static file",
	"GET /youtube-link.js":           "static file",
	"GET /shared.js":                 "static file",
	"GET /library.css":               "static file",
	"GET /library.js":                "static file",
	"GET /movie-downloads.js":        "static file",
	"GET /video-presentation.js":     "static file",
	"GET /subtitle-maintenance.js":   "static file",
	"GET /epub.js":                   "static file",
	"GET /jszip.js":                  "static file",
	"GET /favicon.svg":               "static file",
	"GET /favicon.png":               "static file",
	"GET /favicon.ico":               "static file",
}

func TestEveryOtherRouteRequiresSignIn(t *testing.T) {
	source, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	routes := regexp.MustCompile(`m\.HandleFunc\("([A-Z]+) ([^"]+)"`).FindAllStringSubmatch(string(source), -1)
	if len(routes) < 100 {
		t.Fatalf("found only %d routes; the pattern no longer matches server.go", len(routes))
	}
	f := lanFixture(t)
	if err := f.s.accounts.Setup("owner", "a-long-test-password"); err != nil {
		t.Fatal(err)
	}
	parameter := regexp.MustCompile(`\{[^}]+\}`)
	seen := map[string]bool{}
	for _, route := range routes {
		name := route[1] + " " + route[2]
		seen[name] = true
		path := parameter.ReplaceAllString(strings.ReplaceAll(route[2], "{$}", ""), "x")
		rec := proxied(t, f, lanPeer, lanHost, route[1], path, "{}", nil)
		if _, open := openWithoutSignIn[name]; open {
			if rec.Code == http.StatusUnauthorized && strings.HasPrefix(route[2], "/account/") {
				t.Errorf("%s = 401, but people need it to sign in", name)
			}
			continue
		}
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s without signing in = %d, want 401", name, rec.Code)
		}
	}
	for name := range openWithoutSignIn {
		if !seen[name] {
			t.Errorf("%s is listed as open but is not a route", name)
		}
	}
	browser := func(r *http.Request) { r.Header.Set("Accept", "text/html") }
	if rec := proxied(t, f, lanPeer, lanHost, http.MethodGet, "/", "", browser); rec.Code != http.StatusSeeOther || !strings.HasPrefix(rec.Header().Get("Location"), "/account/login") {
		t.Errorf("home page = %d %q, want a redirect to sign in", rec.Code, rec.Header().Get("Location"))
	}
}

func TestLocalProxyDoesNotSkipSignIn(t *testing.T) {
	f := lanFixture(t)
	for name, value := range map[string]string{
		"X-Forwarded-For": "203.0.113.9", "X-Real-IP": "203.0.113.9",
		"CF-Connecting-IP": "2001:db8::9", "Forwarded": "for=203.0.113.9",
	} {
		rec := proxied(t, f, localPeer, localHost, http.MethodGet, "/api/library", "", func(r *http.Request) { r.Header.Set(name, value) })
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s: library = %d, want 401", name, rec.Code)
		}
	}
	if rec := proxied(t, f, localPeer, localHost, http.MethodGet, "/api/library", "", nil); rec.Code != http.StatusOK {
		t.Errorf("this machine: library = %d, want 200", rec.Code)
	}
}
