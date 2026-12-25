package httpapi

import (
	"context"
	"net/http"
	"strings"
)

// remoteClientHeader marks a request that the web listener forwarded for a
// client on another machine. The private API listener sees every forwarded
// request arrive from loopback, so without the mark it would treat remote
// clients as local. The header can only remove trust, never add it, so a
// caller gains nothing by sending it.
const remoteClientHeader = "X-Sonder-Remote-Client"

type localOriginKey struct{}

// isLocalRequest reports whether the request comes from this machine: a
// loopback peer, a loopback Host, and not forwarded for a remote client.
func isLocalRequest(r *http.Request) bool {
	return r.Header.Get(remoteClientHeader) == "" && isLoopback(peerHost(r)) && hostIsLoopback(r.Host) && !forwardedForRemote(r)
}

// forwardedForRemote reports whether a reverse proxy on this machine names a
// client elsewhere. Some proxies rewrite Host to the upstream address, so Host
// alone does not show it. Like the mark above, these headers only remove trust.
func forwardedForRemote(r *http.Request) bool {
	if r.Header.Get("Forwarded") != "" {
		return true
	}
	for _, name := range []string{"X-Forwarded-For", "X-Real-IP", "CF-Connecting-IP"} {
		for _, value := range r.Header.Values(name) {
			for _, client := range strings.Split(value, ",") {
				if client = strings.TrimSpace(client); client != "" && !isLoopback(client) {
					return true
				}
			}
		}
	}
	return false
}

// recordOrigin notes whether the original client is local, before the proxy
// rewrites the request.
func recordOrigin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), localOriginKey{}, isLocalRequest(r))))
	})
}

// originTransport sets the mark on the outgoing request. It runs in the
// transport because ReverseProxy drops any header the client names in
// "Connection" after its Director has run. Anything not known to be local is
// marked as remote.
type originTransport struct{ base http.RoundTripper }

func (t originTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	out := r.Clone(r.Context())
	if local, _ := r.Context().Value(localOriginKey{}).(bool); local {
		out.Header.Del(remoteClientHeader)
	} else {
		out.Header.Set(remoteClientHeader, "1")
	}
	return t.base.RoundTrip(out)
}

// isOwnerRequest reports whether the request may administer the server: this
// machine, the pairing token, or the owner account.
func (s *Server) isOwnerRequest(r *http.Request) bool {
	if isLocalRequest(r) || s.tokenMatches(r) {
		return true
	}
	username, ok := s.sessionUsername(r)
	return ok && s.accounts != nil && username == s.accounts.Username()
}

// ownerOnly rejects signed-in accounts that do not own the server.
func (s *Server) ownerOnly(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.isOwnerRequest(r) {
			writeError(w, http.StatusForbidden, "Only the server owner can do this")
			return
		}
		next(w, r)
	}
}
