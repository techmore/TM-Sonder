package httpapi

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"tm-sonder/server/internal/config"
)

// proxied sends a request through the real web listener and private API
// listener, as if it came from the given peer.
func proxied(t *testing.T, f *fixture, peer, host, method, path, body string, edit func(*http.Request)) *httptest.ResponseRecorder {
	t.Helper()
	private := httptest.NewServer(f.s.Handler())
	defer private.Close()
	target, err := url.Parse(private.URL)
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.RemoteAddr, req.Host = peer, host
	req.Header.Set("Content-Type", "application/json")
	if edit != nil {
		edit(req)
	}
	rec := httptest.NewRecorder()
	f.s.WebHandler(target.Host).ServeHTTP(rec, req)
	return rec
}

const (
	lanPeer, lanHost     = "192.168.1.50:1234", "192.168.1.10:8797"
	localPeer, localHost = "127.0.0.1:1234", "127.0.0.1:8797"
	setupBody            = `{"username":"someone","password":"a-long-test-password"}`
)

func lanFixture(t *testing.T) *fixture {
	return newFixture(t, func(c *config.Config) {
		c.AllowLAN = true
		c.PairingToken = "pairing-secret"
	})
}

func TestRemoteClientCannotCreateTheFirstAccount(t *testing.T) {
	edits := map[string]func(*http.Request){
		"plain": nil,
		"tries to strip the mark": func(r *http.Request) {
			r.Header.Set("Connection", remoteClientHeader)
			r.Header.Set(remoteClientHeader, "")
		},
		"behind a local reverse proxy": func(r *http.Request) {
			r.RemoteAddr, r.Host = localPeer, "media.example.com"
		},
	}
	for name, edit := range edits {
		t.Run(name, func(t *testing.T) {
			f := lanFixture(t)
			if rec := proxied(t, f, lanPeer, lanHost, http.MethodPost, "/api/auth/setup", setupBody, edit); rec.Code != http.StatusForbidden {
				t.Fatalf("remote setup = %d %s, want 403", rec.Code, rec.Body)
			}
			if f.s.accounts.HasAccount() {
				t.Fatal("a remote client created the owner account")
			}
		})
	}
}

func TestFirstAccountStillWorksLocallyAndWithToken(t *testing.T) {
	f := lanFixture(t)
	if rec := proxied(t, f, localPeer, localHost, http.MethodPost, "/api/auth/setup", setupBody, nil); rec.Code >= 400 {
		t.Fatalf("local setup = %d %s", rec.Code, rec.Body)
	}
	f = lanFixture(t)
	if rec := proxied(t, f, lanPeer, lanHost, http.MethodPost, "/api/auth/setup?token=pairing-secret", setupBody, nil); rec.Code >= 400 {
		t.Fatalf("setup with token = %d %s", rec.Code, rec.Body)
	}
}

func TestOnlyTheOwnerAdministersTheServer(t *testing.T) {
	f := lanFixture(t)
	if err := f.s.accounts.Setup("owner", "a-long-test-password"); err != nil {
		t.Fatal(err)
	}
	invite, _, _ := f.s.accounts.InviteInfo("owner")
	if err := f.s.accounts.Signup("guest", "another-long-password", invite); err != nil {
		t.Fatal(err)
	}
	as := func(name string) func(*http.Request) {
		token, _, err := f.s.accounts.CreateSession(name)
		if err != nil {
			t.Fatal(err)
		}
		return func(r *http.Request) { r.AddCookie(&http.Cookie{Name: sessionCookieName, Value: token}) }
	}
	guest, owner := as("guest"), as("owner")

	for _, route := range []string{
		"PUT /api/settings", "PATCH /api/settings", "GET /api/settings/browse", "POST /api/settings/enrich",
		"POST /api/data/import", "POST /api/network/rebind", "POST /api/network/exposure", "PATCH /api/network/exposure",
		"PUT /api/network/proxy", "PATCH /api/network/proxy", "POST /api/optimization/audiobooks/jobs",
		"POST /api/optimization/audiobooks/queue/pause", "POST /api/optimization/audiobooks/queue/resume",
		"POST /api/optimization/audiobooks/jobs/x/promote", "DELETE /api/optimization/audiobooks/jobs/x",
	} {
		method, path, _ := strings.Cut(route, " ")
		if rec := proxied(t, f, lanPeer, lanHost, method, path, "{}", guest); rec.Code != http.StatusForbidden {
			t.Errorf("%s as guest = %d, want 403", route, rec.Code)
		}
	}
	for _, path := range []string{"/debug/pprof/", "/debug/pprof/cmdline"} {
		if rec := proxied(t, f, lanPeer, lanHost, http.MethodGet, path, "", owner); rec.Code != http.StatusNotFound {
			t.Errorf("remote %s = %d, want 404", path, rec.Code)
		}
	}

	settings := func(edit func(*http.Request)) string {
		rec := proxied(t, f, lanPeer, lanHost, http.MethodGet, "/api/settings", "", edit)
		body, _ := io.ReadAll(rec.Body)
		if rec.Code != http.StatusOK {
			t.Fatalf("settings = %d %s", rec.Code, body)
		}
		return string(body)
	}
	if strings.Contains(settings(guest), "pairing-secret") {
		t.Error("guest can read the pairing token")
	}
	if !strings.Contains(settings(owner), "pairing-secret") {
		t.Error("owner can no longer read the pairing token")
	}
	if rec := proxied(t, f, lanPeer, lanHost, http.MethodGet, "/api/settings/browse", "", owner); rec.Code != http.StatusOK {
		t.Errorf("owner browse = %d, want 200", rec.Code)
	}
	if rec := proxied(t, f, localPeer, localHost, http.MethodGet, "/api/settings/browse", "", nil); rec.Code != http.StatusOK {
		t.Errorf("local browse = %d, want 200", rec.Code)
	}
}
