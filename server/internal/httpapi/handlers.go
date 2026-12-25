package httpapi

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"tm-sonder/server/internal/api"
	"tm-sonder/server/internal/config"
	"tm-sonder/server/internal/library"
)

type userLibraryCache struct {
	storeGeneration    int64
	activityGeneration uint64
	json               []byte
	jsonGzip           []byte
	etag               string
	lastUsed           time.Time
}

// themeFor returns the wire theme snapshot for a preset name. The earthy
// palette mirrors SonderThemePalette.earthy (8-digit RRGGBBAA hex).
func themeFor(preset string) api.ThemeSnapshot {
	if preset == "" {
		preset = "earthy"
	}
	switch preset {
	case "earthy":
		return api.ThemeSnapshot{
			Preset:     preset,
			Background: "#B0C4B138",
			Sidebar:    "#B0C4B157",
			Surface:    "#F7E1D7EB",
			Border:     "#B0C4B1E0",
			Accent:     "#4A5759",
			Text:       "#4A5759",
		}
	case "techmore":
		return api.ThemeSnapshot{
			Preset:     preset,
			Background: "#B5C8A3",
			Sidebar:    "#E4E8D9",
			Surface:    "#DDE5CF",
			Border:     "#A7B891",
			Accent:     "#526C3F",
			Text:       "#403D36",
		}
	case "bunny":
		return api.ThemeSnapshot{
			Preset:     preset,
			Background: "#080910CC",
			Sidebar:    "#191C31E6",
			Surface:    "#101223F2",
			Border:     "#2A2F4D",
			Accent:     "#6FE3C3",
			Text:       "#EEF0FF",
		}
	default:
		return api.ThemeSnapshot{
			Preset:     preset,
			Background: "#1C1C1E",
			Sidebar:    "#2C2C2E",
			Surface:    "#3A3A3C",
			Border:     "#48484A",
			Accent:     "#0A84FF",
			Text:       "#FFFFFF",
		}
	}
}

func (s *Server) serverSettings() api.ServerSettings {
	webPort, apiPort := s.activePorts()
	return api.ServerSettings{
		IsEnabled:          true,
		AllowLAN:           s.cfg().AllowLAN,
		Port:               webPort,
		WebPort:            webPort,
		APIPort:            apiPort,
		Version:            Version,
		ThemePreset:        s.cfg().ThemePreset,
		LibraryLayout:      config.NormalizeLibraryLayout(s.cfg().LibraryLayout),
		HideEmptyLibraries: s.cfg().HideEmptyLibraries,
		ShowAllLibraryTab:  s.cfg().ShowAllLibraryTab,
		RequiresPairing:    s.requiresPairing(),
	}
}

// handleHealth implements GET /api/health per the API.md shape.
func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, api.HealthResponse{
		Status:          "ok",
		Name:            AppName,
		App:             AppName,
		ID:              ServerID,
		Service:         ServiceDNS,
		Library:         "/api/library",
		AllowLAN:        s.cfg().AllowLAN,
		RequiresPairing: s.requiresPairing(),
	})
}

// handleDiscovery implements GET /api/discovery.
func (s *Server) handleDiscovery(w http.ResponseWriter, r *http.Request) {
	webPort, _ := s.activePorts()
	local := "http://127.0.0.1:" + strconv.Itoa(webPort)
	trackRefresh := "/api/playback/{id}/refresh-tracks"
	resp := api.DiscoveryResponse{
		App:              AppName,
		Name:             AppName,
		ServerID:         ServerID,
		Version:          Version,
		Build:            Build,
		IsEnabled:        true,
		AllowLAN:         s.cfg().AllowLAN,
		RequiresPairing:  s.requiresPairing(),
		Port:             webPort,
		LocalURL:         local,
		LanURL:           s.lanURL(),
		DiscoveryMethods: []string{"bonjour", "manual", "tailscale"},
		TailscaleHint:    "If both devices are on your tailnet, use the tailscale URL.",
		Capabilities: api.DiscoveryCapabilities{
			Books: true, Ebooks: true, Audiobooks: true,
			Themes: true, ThemeSync: true, ProgressSync: true,
			MediaStreaming: true, VideoStreaming: true, Artwork: true,
			LibrarySync: true, RemoteCatalog: true,
		},
		Endpoints: api.DiscoveryEndpoints{
			Health:               "/api/health",
			Library:              "/api/library",
			Audiobooks:           strPtr("/api/audiobooks"),
			AudiobookBrowser:     strPtr("/audiobooks"),
			Discovery:            "/api/discovery",
			Progress:             "/api/progress/{id}",
			Playback:             "/api/playback/{id}",
			PlaybackTrackRefresh: &trackRefresh,
			RefreshTracks:        &trackRefresh,
			Stream:               "/stream/{id}",
			Subtitles:            strPtr("/subtitles/{id}/{index}"),
			Poster:               strPtr("/artwork/poster/{id}"),
			Backdrop:             strPtr("/artwork/backdrop/{id}"),
			MovieMetadata:        strPtr("/api/movies/{id}/metadata"),
			NetworkInterfaces:    strPtr("/api/network/interfaces"),
			NetworkStatus:        strPtr("/api/network/status"),
			NetworkRebind:        strPtr("/api/network/rebind"),
			NetworkExposure:      strPtr("/api/network/exposure"),
			CacheStatus:          strPtr("/api/cache/status"),
		},
		Theme: themeFor(s.cfg().ThemePreset),
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) activePorts() (webPort, apiPort int) {
	webPort, apiPort = s.cfg().WebPort, s.cfg().APIPort
	if s.runtimeControl != nil {
		state := s.runtimeControl.CurrentState()
		if state.WebPort > 0 {
			webPort = state.WebPort
		}
		if state.APIPort > 0 {
			apiPort = state.APIPort
		}
	}
	if webPort <= 0 {
		webPort = s.cfg().Port
	}
	if apiPort <= 0 {
		apiPort = webPort + 1
	}
	return webPort, apiPort
}

func strPtr(s string) *string { return &s }

// handleLibrary implements GET /api/library and /library.json with ETag/304.
// The marshaled JSON (plain and gzipped) is memoized per store generation.
func (s *Server) handleLibrary(w http.ResponseWriter, r *http.Request) {
	wantGzip := acceptsGzip(r)
	var body []byte
	var gzipped bool
	var etag string
	username := s.accountActivityUsername(r)
	if username != "" {
		if err := s.ensureAccountActivity(username); err != nil {
			writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
			return
		}
		body, gzipped, etag = s.libraryPayloadForUser(username, wantGzip, r.Header.Get("If-None-Match"))
	} else {
		body, gzipped, etag = s.libraryPayload(wantGzip)
	}
	w.Header().Set("Vary", "Accept-Encoding")
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, max-age=0, must-revalidate")
	if etagMatches(r.Header.Get("If-None-Match"), etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	if gzipped {
		w.Header().Set("Content-Encoding", "gzip")
	} else {
		w.Header().Set("Content-Type", "application/json")
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
}

// libraryPayloadForUser returns one account's library body, as libraryPayload
// does for shared access. When the body would have to be rebuilt but
// ifNoneMatch shows the client already holds it, the body is nil and only the
// matching ETag is returned.
func (s *Server) libraryPayloadForUser(username string, acceptsGzip bool, ifNoneMatch string) ([]byte, bool, string) {
	progressByID, activityGen := s.accountActivity.progressSnapshotWithGeneration(username)
	storeGen := s.store.Generation()
	s.libMu.Lock()
	defer s.libMu.Unlock()
	if s.libUsers == nil {
		s.libUsers = make(map[string]userLibraryCache)
	}
	cache := s.libUsers[username]
	scanning := s.scanner != nil && s.scanner.State().Scanning
	if cache.json == nil || (!scanning && (cache.storeGeneration != storeGen || cache.activityGeneration != activityGen)) {
		userHash := sha256.Sum256([]byte(username))
		etag := `"` + hex.EncodeToString(userHash[:8]) + `-` + strconv.FormatInt(storeGen, 16) + `-` + strconv.FormatUint(activityGen, 16) + s.settingsTag() + `"`
		if etagMatches(ifNoneMatch, etag) {
			return nil, false, etag
		}
		// An account's own progress is not part of the store generation, so the
		// grouped catalog outlives its saves. Copy it: the values are adjusted
		// per account below.
		if s.libGrouped == nil || s.libGroupedGen != storeGen {
			s.libGrouped, s.libGroupedGen = s.store.GroupedItems(s.cfg().Libraries), storeGen
		}
		items := s.withCuratedPosters(slices.Clone(s.libGrouped))
		for index := range items {
			items[index].ProgressSeconds = 0
			if record, ok := progressByID[items[index].ID]; ok {
				items[index].ProgressSeconds = record.Seconds
			}
		}
		resp := api.LibraryResponse{
			Items: items, Progress: sortedProgress(progressByID), MediaDirectories: s.store.Directories(),
			Activity: s.store.Activity(), ServerSettings: ptrSettings(s.serverSettings()),
			Theme: ptrTheme(themeFor(s.cfg().ThemePreset)),
		}
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		enc.SetEscapeHTML(false)
		_ = enc.Encode(resp)
		body := buf.Bytes()
		cache = userLibraryCache{
			storeGeneration: storeGen, activityGeneration: activityGen,
			json: body, jsonGzip: gzipBytes(body),
			etag:     etag,
			lastUsed: time.Now(),
		}
	}
	cache.lastUsed = time.Now()
	s.libUsers[username] = cache
	for len(s.libUsers) > 2 {
		oldestUsername := ""
		var oldest time.Time
		for candidate, candidateCache := range s.libUsers {
			if candidate == username {
				continue
			}
			if oldestUsername == "" || candidateCache.lastUsed.Before(oldest) {
				oldestUsername, oldest = candidate, candidateCache.lastUsed
			}
		}
		if oldestUsername == "" {
			break
		}
		delete(s.libUsers, oldestUsername)
	}
	if acceptsGzip && cache.jsonGzip != nil {
		return cache.jsonGzip, true, cache.etag
	}
	return cache.json, false, cache.etag
}

// libraryPayload returns the cached JSON body for the current generation in
// the requested encoding, plus whether the body is gzipped. body is shared
// state: never mutate it.
func (s *Server) libraryPayload(acceptsGzip bool) ([]byte, bool, string) {
	s.libMu.Lock()
	defer s.libMu.Unlock()
	gen := s.store.Generation()
	scanning := s.scanner != nil && s.scanner.State().Scanning
	// During a scan, the loaded snapshot is more useful than rebuilding a
	// 30MB response for every probe/update. Serve the warm snapshot while the
	// scanner reconciles the NAS, then rebuild once the scan is complete.
	if s.libJSON == nil || (!scanning && s.libGen != gen) {
		s.rebuildLibraryPayload(gen)
	}
	if acceptsGzip && s.libJSONGzip != nil {
		return s.libJSONGzip, true, s.libETag
	}
	return s.libJSON, false, s.libETag
}

// WarmLibraryCache builds the initial client payload from the loaded snapshot.
// main calls this alongside the initial scan so a restart can serve saved
// catalog data without making the first browser request pay the full rebuild.
func (s *Server) WarmLibraryCache() {
	s.libMu.Lock()
	defer s.libMu.Unlock()
	if s.libJSON == nil {
		s.rebuildLibraryPayload(s.store.Generation())
	}
}

func (s *Server) rebuildLibraryPayload(gen int64) {
	etag := s.store.ETag()
	if tag := s.settingsTag(); tag != "" {
		etag = strings.TrimSuffix(etag, `"`) + tag + `"`
	}
	resp := api.LibraryResponse{
		Items:            s.wireItems(),
		Progress:         s.store.Progress(),
		MediaDirectories: s.store.Directories(),
		Activity:         s.store.Activity(),
		ServerSettings:   ptrSettings(s.serverSettings()),
		Theme:            ptrTheme(themeFor(s.cfg().ThemePreset)),
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(resp)
	s.libJSON = buf.Bytes()
	s.libJSONGzip = gzipBytes(s.libJSON)
	s.libGen = gen
	s.libETag = etag
}

// settingsTag distinguishes library ETags across settings changes: the theme
// and server settings are part of the body but not of the store generation.
func (s *Server) settingsTag() string {
	version := atomic.LoadInt64(&s.settingsVersion)
	if version == 0 {
		return ""
	}
	return "-s" + strconv.FormatInt(version, 16)
}

func gzipBytes(b []byte) []byte {
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	_, _ = zw.Write(b)
	_ = zw.Close()
	return buf.Bytes()
}

func ptrSettings(v api.ServerSettings) *api.ServerSettings { return &v }
func ptrTheme(v api.ThemeSnapshot) *api.ThemeSnapshot      { return &v }

// wireItems returns client-safe catalog copies; filesystem paths are
// excluded by the DTO's json:"-" tags.
func (s *Server) wireItems() []api.MediaItem {
	return s.withCuratedPosters(s.store.GroupedItems(s.cfg().Libraries))
}

// withCuratedPosters points items at their curated artwork, in place.
func (s *Server) withCuratedPosters(items []api.MediaItem) []api.MediaItem {
	posters := s.curatedPosters()
	for index := range items {
		key := items[index].ID
		if items[index].ShowGroupID != nil {
			key = *items[index].ShowGroupID
		}
		if poster, ok := posters[key]; ok {
			url := "/artwork/curated/" + key + "?v=" + poster.Filename
			items[index].PosterURL = &url
			source := "wikimedia-curated"
			items[index].CoverSource = &source
			items[index].CoverAvailable = true
		}
	}
	return items
}

// maxJSONBody bounds request bodies. Larger bodies are rejected rather than
// silently truncated.
const maxJSONBody = 1 << 20

// jsonDecode decodes a bounded JSON request body and rejects trailing data.
func jsonDecode(w http.ResponseWriter, r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSONBody))
	if err := dec.Decode(v); err != nil {
		return err
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return errors.New("unexpected trailing data after JSON body")
	}
	return nil
}

// handleStatus implements GET /api/status.
func (s *Server) handleStatus(w http.ResponseWriter, r *http.Request) {
	state := s.scanner.State()
	writeJSON(w, http.StatusOK, map[string]any{
		"scanning":   state.Scanning,
		"enriching":  s.enriching.Load(),
		"lastScanAt": state.LastScanAt,
		"itemsSeen":  state.ItemsSeen,
		"lastResult": map[string]int{
			"added":   state.Added,
			"updated": state.Updated,
			"removed": state.Removed,
			"skipped": state.Skipped,
		},
		"itemCount": s.store.Count(),
		"version":   Version,
	})
}

func (s *Server) handleCacheStatus(w http.ResponseWriter, r *http.Request) {
	if s.mediaCache == nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"enabled": false,
			"policy": map[string]string{
				"ebook":       "highest priority",
				"audiobook":   "high priority",
				"movie":       "medium priority; newer release years retained first",
				"documentary": "medium-low priority; newer release years retained first",
				"tvShow":      "low priority",
			},
		})
		return
	}
	writeJSON(w, http.StatusOK, s.mediaCache.Status())
}

func (s *Server) handleLibraryHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.store.Health(s.cfg().Libraries))
}

func (s *Server) handleOptimizationQueue(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.store.OptimizationQueue())
}

func (s *Server) handleAudiobookOptimizationJobs(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	writeJSON(w, http.StatusOK, s.audiobookOptimizer.Snapshot())
}

func (s *Server) handleAudiobookOptimizationEnqueue(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32*1024)
	var body struct {
		ItemIDs                 []string       `json:"itemIDs"`
		ApprovedCatalogCoverIDs []string       `json:"approvedCatalogCoverIDs"`
		BitrateKbps             map[string]int `json:"bitrateKbps"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid optimization job request")
		return
	}
	approved := make(map[string]bool, len(body.ApprovedCatalogCoverIDs))
	for _, id := range body.ApprovedCatalogCoverIDs {
		approved[id] = true
	}
	jobs, err := s.audiobookOptimizer.Enqueue(body.ItemIDs, approved, body.BitrateKbps)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"jobs": jobs})
}

func (s *Server) handleAudiobookOptimizationPause(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	if err := s.audiobookOptimizer.Pause(); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, s.audiobookOptimizer.Snapshot())
}

func (s *Server) handleAudiobookOptimizationResume(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	if err := s.audiobookOptimizer.Resume(); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, s.audiobookOptimizer.Snapshot())
}

func (s *Server) handleAudiobookOptimizationRetry(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	if err := s.audiobookOptimizer.Retry(r.PathValue("id")); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, s.audiobookOptimizer.Snapshot())
}

func (s *Server) handleAudiobookOptimizationPrioritize(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	if err := s.audiobookOptimizer.Prioritize(r.PathValue("id")); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, s.audiobookOptimizer.Snapshot())
}

func (s *Server) handleAudiobookOptimizationReview(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8*1024)
	var body struct {
		Decision string `json:"decision"`
		Note     string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid playback review")
		return
	}
	if err := s.audiobookOptimizer.MarkPlaybackReview(r.PathValue("id"), body.Decision, body.Note); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, s.audiobookOptimizer.Snapshot())
}

func (s *Server) handleAudiobookOptimizationPromote(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	if err := s.audiobookOptimizer.Promote(r.PathValue("id")); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, s.audiobookOptimizer.Snapshot())
}

func (s *Server) handleAudiobookOptimizationStream(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	f, name, modified, err := s.audiobookOptimizer.OpenStagedOutput(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "Verified staged output is unavailable")
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "audio/mp4")
	w.Header().Set("Cache-Control", "private, no-store")
	http.ServeContent(w, r, name, modified, f)
}

func (s *Server) handleAudiobookOptimizationCancel(w http.ResponseWriter, r *http.Request) {
	if s.audiobookOptimizer == nil {
		writeError(w, http.StatusServiceUnavailable, "Audiobook optimization worker is unavailable")
		return
	}
	if err := s.audiobookOptimizer.Cancel(r.PathValue("id")); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, s.audiobookOptimizer.Snapshot())
}

// --- playback sessions ---

// defaultSelections ports the Swift server's anime-friendly defaults:
// prefer Japanese audio; enable first English subtitle track.
func defaultSelections(audio, subtitle []api.PlaybackTrack) (audioID, subID *string, subsEnabled *bool) {
	for i := range audio {
		if audio[i].LanguageCode != nil && *audio[i].LanguageCode == "ja" {
			id := audio[i].ID
			audioID = &id
			break
		}
	}
	for i := range subtitle {
		if subtitle[i].LanguageCode != nil && *subtitle[i].LanguageCode == "en" {
			id := subtitle[i].ID
			subID = &id
			yes := true
			subsEnabled = &yes
			break
		}
	}
	return audioID, subID, subsEnabled
}

// sessionFor builds the PlaybackSession response for an item.
func (s *Server) sessionFor(item *library.Item) api.PlaybackSession {
	return s.sessionForUser(item, "")
}

func (s *Server) sessionForUser(item *library.Item, username string) api.PlaybackSession {
	sess := api.PlaybackSession{
		ItemID:         &item.ID,
		StreamURL:      "/stream/" + item.ID,
		Duration:       item.DurationSeconds,
		AudioTracks:    item.EmbeddedAudioTracks,
		SubtitleTracks: library.MergedSubtitleTracks(item),
	}
	if username == "" && item.DurationSeconds > 0 && item.ProgressSeconds > 0 {
		sess.Percent = item.ProgressSeconds / item.DurationSeconds * 100
	}
	var prev api.ProgressRecord
	var found bool
	if username != "" {
		prev, found = s.accountActivity.progressFor(username, item.ID)
	} else {
		prev, found = s.store.ProgressFor(item.ID)
	}
	if found {
		sess.Seconds = prev.Seconds
		sess.Duration = prev.Duration
		if prev.Duration > 0 {
			sess.Percent = prev.Seconds / prev.Duration * 100
		}
		u := prev.UpdatedAt
		sess.UpdatedAt = &u
		sess.AudioTrackID = prev.AudioTrackID
		sess.SubtitleTrackID = prev.SubtitleTrackID
		sess.SubtitlesEnabled = prev.SubtitlesEnabled
	}
	if sess.AudioTrackID == nil && sess.SubtitleTrackID == nil && sess.SubtitlesEnabled == nil {
		a, sub, en := defaultSelections(sess.AudioTracks, sess.SubtitleTracks)
		sess.AudioTrackID, sess.SubtitleTrackID, sess.SubtitlesEnabled = a, sub, en
	}
	return sess
}

func (s *Server) handlePlaybackGet(w http.ResponseWriter, r *http.Request) {
	item, ok := s.store.Get(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "Item not found")
		return
	}
	username, scoped, err := s.ensureAccountActivityForRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
		return
	}
	if scoped {
		writeJSON(w, http.StatusOK, s.sessionForUser(item, username))
	} else {
		writeJSON(w, http.StatusOK, s.sessionFor(item))
	}
}

var allowedMethods = map[string]bool{http.MethodPost: true, http.MethodPatch: true, http.MethodPut: true}

// progressClockSkew bounds how far ahead of the server a client clock may run
// before its checkpoints are restamped with the server's time. A future-dated
// checkpoint would otherwise win ordering forever and block every later save.
const progressClockSkew = 5 * time.Minute

func normalizedProgressTimestamp(value *time.Time, now time.Time) time.Time {
	if value == nil {
		return now
	}
	ts := value.UTC()
	if ts.IsZero() || ts.Before(time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)) || ts.After(now.Add(progressClockSkew)) {
		return now
	}
	return ts
}

func normalizedProgressBase(value *time.Time, now time.Time) *time.Time {
	if value == nil {
		return nil
	}
	ts := value.UTC()
	if ts.IsZero() {
		return nil
	}
	// A client that claims to have already seen a future timestamp cannot
	// prove it is current, so treat the base as the present instead of letting
	// it unlock any write.
	if ts.After(now.Add(progressClockSkew)) {
		ts = now
	}
	return &ts
}

func applyProgressRecord(sess *api.PlaybackSession, rec api.ProgressRecord) {
	sess.Seconds = rec.Seconds
	sess.Duration = rec.Duration
	if rec.Duration > 0 {
		sess.Percent = rec.Seconds / rec.Duration * 100
	}
	updated := rec.UpdatedAt
	sess.UpdatedAt = &updated
	sess.AudioTrackID = rec.AudioTrackID
	sess.SubtitleTrackID = rec.SubtitleTrackID
	sess.SubtitlesEnabled = rec.SubtitlesEnabled
}

// applyUpdate decodes a PlaybackStateUpdate and merges it last-write-wins.
// Omitted optional track fields keep their previously saved values.
//
// A client that supplies BaseUpdatedAt is telling the server which version of
// the record it last saw. If another device has saved newer progress since
// then, the write is refused with 409 and the stored session, rather than
// silently replacing the newer position. This is what keeps a browser tab left
// open for days from resuming an old position and erasing newer listening.
func (s *Server) applyUpdate(w http.ResponseWriter, r *http.Request) (*library.Item, string, bool) {
	item, ok := s.store.Get(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "Item not found")
		return nil, "", false
	}
	var upd api.PlaybackStateUpdate
	if err := jsonDecode(w, r, &upd); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid playback payload")
		return nil, "", false
	}
	username, scoped, err := s.ensureAccountActivityForRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
		return nil, "", false
	}

	var rec api.ProgressRecord
	if scoped {
		rec, _ = s.accountActivity.progressFor(username, item.ID)
	} else {
		rec, _ = s.store.ProgressFor(item.ID)
	}
	rec.ItemID = item.ID
	rec.Seconds = upd.Seconds
	if upd.Duration > 0 {
		rec.Duration = upd.Duration
	}
	if upd.AudioTrackID != nil {
		rec.AudioTrackID = upd.AudioTrackID
	}
	if upd.SubtitleTrackID != nil {
		rec.SubtitleTrackID = upd.SubtitleTrackID
	}
	if upd.SubtitlesEnabled != nil {
		rec.SubtitlesEnabled = upd.SubtitlesEnabled
	}
	now := time.Now().UTC()
	rec.UpdatedAt = normalizedProgressTimestamp(upd.UpdatedAt, now)
	base := normalizedProgressBase(upd.BaseUpdatedAt, now)
	if rec.ID == "" {
		rec.ID = api.NewID()
	}
	if scoped {
		saved, err := s.accountActivity.setProgressIfCurrent(username, rec, base)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "Could not save playback progress")
			return nil, "", false
		}
		if !saved {
			writeJSON(w, http.StatusConflict, s.sessionForUser(item, username))
			return nil, "", false
		}
	} else {
		saved, stored := s.store.SetProgressIfCurrent(rec, base)
		if !saved {
			sess := s.sessionForUser(item, "")
			applyProgressRecord(&sess, stored)
			writeJSON(w, http.StatusConflict, sess)
			return nil, "", false
		}
		s.progressChanged()
	}
	return item, username, true
}

func (s *Server) handlePlaybackUpdate(w http.ResponseWriter, r *http.Request) {
	if !allowedMethods[r.Method] {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}
	item, username, ok := s.applyUpdate(w, r)
	if !ok {
		return
	}
	fresh, ok := s.store.Get(item.ID)
	if !ok {
		writeError(w, http.StatusNotFound, "Item not found")
		return
	}
	writeJSON(w, http.StatusOK, s.sessionForUser(fresh, username))
}

func (s *Server) handleProgressUpdate(w http.ResponseWriter, r *http.Request) {
	item, username, ok := s.applyUpdate(w, r)
	if !ok {
		return
	}
	fresh, ok := s.store.Get(item.ID)
	if !ok {
		writeError(w, http.StatusNotFound, "Item not found")
		return
	}
	writeJSON(w, http.StatusOK, s.sessionForUser(fresh, username))
}

// handleProgressList implements GET /api/progress: the caller's saved positions
// without the catalog. A returning browser tab needs only these, and unlike
// /api/library they are never served from the copy kept during a scan.
func (s *Server) handleProgressList(w http.ResponseWriter, r *http.Request) {
	username, scoped, err := s.ensureAccountActivityForRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
		return
	}
	records := s.store.Progress()
	if scoped {
		byID, _ := s.accountActivity.progressSnapshotWithGeneration(username)
		records = sortedProgress(byID)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, map[string]any{"progress": records})
}

func sortedProgress(byID map[string]api.ProgressRecord) []api.ProgressRecord {
	records := make([]api.ProgressRecord, 0, len(byID))
	for _, record := range byID {
		records = append(records, record)
	}
	sort.Slice(records, func(i, j int) bool { return records[i].ItemID < records[j].ItemID })
	return records
}

// handleRefreshTracks re-probes one item and returns the fresh session.
func (s *Server) handleRefreshTracks(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, ok := s.store.Get(id); !ok {
		writeError(w, http.StatusNotFound, "Item not found")
		return
	}
	if s.refresher != nil {
		if err := s.refresher.RefreshTracks(r.Context(), id); err != nil {
			writeError(w, http.StatusInternalServerError, "Track refresh failed")
			return
		}
	}
	item, ok := s.store.Get(id)
	if !ok {
		writeError(w, http.StatusNotFound, "Item not found")
		return
	}
	username, scoped, err := s.ensureAccountActivityForRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
		return
	}
	if scoped {
		writeJSON(w, http.StatusOK, s.sessionForUser(item, username))
	} else {
		writeJSON(w, http.StatusOK, s.sessionFor(item))
	}
}

// --- audiobooks ---

type audiobookChapter struct {
	Index        int      `json:"index"`
	Title        string   `json:"title"`
	StartSeconds float64  `json:"startSeconds"`
	EndSeconds   *float64 `json:"endSeconds"`
}

// catalogPart is one file of a book that was delivered as many files. A book
// is listed once; its parts are listed here so the client can play them in
// order. IDs are real item IDs, so streaming and progress still address the
// individual file.
type catalogPart struct {
	ID              string  `json:"id"`
	Title           string  `json:"title"`
	Index           int     `json:"index"`
	DurationSeconds float64 `json:"durationSeconds"`
	PosterURL       *string `json:"posterURL"`
	// ProgressSeconds is this file's own position. Without it a client cannot
	// tell which part the listener stopped at, because the book's aggregate
	// progress says only that the book is part-watched -- and a 147-file book
	// would then always reopen at part 1.
	ProgressSeconds float64 `json:"progressSeconds,omitempty"`
}

// catalogConflict reports a book folder whose files could not be merged into
// one entry. It is surfaced rather than swallowed so a wrong total never
// reaches the UI without an explanation.
type catalogConflict struct {
	// BookID identifies the book folder; for a folder that produced no book
	// entry, the affected items are listed in ItemIDs.
	Kind    string   `json:"kind"`
	ItemIDs []string `json:"itemIDs"`
	Detail  string   `json:"detail"`
}

type catalogItem struct {
	ID              string   `json:"id"`
	Title           string   `json:"title"`
	Subtitle        string   `json:"subtitle"`
	Author          *string  `json:"author"`
	Series          *string  `json:"series"`
	Narrator        *string  `json:"narrator"`
	Summary         string   `json:"summary"`
	Studio          string   `json:"studio"`
	Year            int      `json:"year"`
	DurationSeconds float64  `json:"durationSeconds"`
	ChapterCount    int      `json:"chapterCount"`
	PosterURL       *string  `json:"posterURL"`
	BackdropURL     *string  `json:"backdropURL"`
	Tags            []string `json:"tags"`
	// SortTitle is what an A-Z listing must order by. It is not the Title: a
	// library file may be called "2011 - The Martian", and ordering on that put
	// the shelf in year order. SeriesPosition and PublicationYear carry the
	// number and year the sort key removed.
	SortTitle       string `json:"sortTitle"`
	SeriesPosition  string `json:"seriesPosition,omitempty"`
	SeriesName      string `json:"seriesName,omitempty"`
	PublicationYear int    `json:"publicationYear,omitempty"`
	// PartCount and Parts describe a book delivered as many files. A single
	// file book omits them, so clients can treat the common case as unchanged.
	PartCount int           `json:"partCount,omitempty"`
	Parts     []catalogPart `json:"parts,omitempty"`
	// BookConflict explains why a folder's files were not merged. Without it a
	// whole-book file sitting beside its own segments would silently double
	// the listed runtime, and a pair of duplicate copies would look like one
	// book.
	BookConflict *catalogConflict `json:"bookConflict,omitempty"`
	// Playback resume state (beta rails). Zero/omitted when never played.
	ProgressSeconds   float64    `json:"progressSeconds"`
	ProgressUpdatedAt *time.Time `json:"progressUpdatedAt,omitempty"`
}

type catalogResponse struct {
	Items       []catalogItem     `json:"items"`
	Count       int               `json:"count"`
	Theme       api.ThemeSnapshot `json:"theme"`
	GeneratedAt time.Time         `json:"generatedAt"`
}

type catalogDetail struct {
	Item     catalogItem        `json:"item"`
	Chapters []audiobookChapter `json:"chapters"`
}

// audiobookTimelineChapter places each embedded chapter on the book-wide
// playback timeline. PartID and PartIndex retain the source-file context for
// multipart books; StartSeconds and EndSeconds are absolute book positions.
type audiobookTimelineChapter struct {
	Index        int     `json:"index"`
	Title        string  `json:"title"`
	PartID       string  `json:"partID"`
	PartIndex    int     `json:"partIndex"`
	StartSeconds float64 `json:"startSeconds"`
	EndSeconds   float64 `json:"endSeconds"`
}

type audiobookChapterTimeline struct {
	ItemID          string                     `json:"itemID"`
	Available       bool                       `json:"available"`
	ChapterCount    int                        `json:"chapterCount"`
	PartCount       int                        `json:"partCount"`
	DurationSeconds float64                    `json:"durationSeconds"`
	Chapters        []audiobookTimelineChapter `json:"chapters"`
	Source          string                     `json:"source,omitempty"`
	SourceURL       string                     `json:"sourceURL,omitempty"`
	ImportedAt      *time.Time                 `json:"importedAt,omitempty"`
	ImportWarning   string                     `json:"importWarning,omitempty"`
}

func (s *Server) toCatalogItem(it *library.Item) catalogItem {
	return s.toCatalogItemForUser(it, "")
}

func (s *Server) toCatalogItemForUser(it *library.Item, username string) catalogItem {
	view := *it
	if username != "" {
		view.ProgressSeconds = 0
		if record, ok := s.accountActivity.progressFor(username, it.ID); ok {
			view.ProgressSeconds = record.Seconds
		}
	}
	out := s.toCatalogItemBase(&view)
	if username != "" {
		out.ProgressUpdatedAt = nil
		if record, ok := s.accountActivity.progressFor(username, it.ID); ok && !record.UpdatedAt.IsZero() {
			updated := record.UpdatedAt
			out.ProgressUpdatedAt = &updated
		}
	}
	return out
}

func (s *Server) toCatalogItemBase(it *library.Item) catalogItem {
	// The catalog is assembled straight from the store, which does not carry the
	// derived ordering metadata, so recompute it here rather than reaching into
	// the scan pipeline. The stored values win where they exist: once the series
	// marker has been stripped from the title it can no longer be recovered from
	// it, so re-deriving would silently lose it.
	parts := library.SplitTitle(it.Title)
	sortTitle := parts.Sort
	if sortTitle == "" {
		sortTitle = it.Title
	}
	seriesPosition := it.SeriesPosition
	if seriesPosition == "" {
		seriesPosition = parts.SeriesPosition
	}
	seriesName := it.Series
	if seriesName == "" {
		seriesName = parts.Series
	}
	// Author/Narrator come from real item fields when known (enrichment or
	// filename parsing); Studio/Tags are the legacy fallbacks for items
	// enriched before those fields existed.
	var author, narrator, series *string
	if it.Kind == api.KindAudiobook || it.Kind == api.KindEbook {
		if sv := strings.TrimSpace(it.Series); sv != "" {
			series = &sv
		}
	}
	if it.Author != nil {
		author = it.Author
	} else if len(it.Tags) > 0 {
		a := it.Tags[0]
		author = &a
	}
	if it.Narrator != nil {
		narrator = it.Narrator
	} else if it.Studio != "" && it.Author != nil && it.Studio != *it.Author {
		n := it.Studio
		narrator = &n
	}
	out := catalogItem{
		ID:              it.ID,
		Title:           it.Title,
		Subtitle:        it.Subtitle,
		Author:          author,
		Narrator:        narrator,
		Series:          series,
		Summary:         it.Summary,
		Studio:          it.Studio,
		Year:            it.Year,
		DurationSeconds: it.DurationSeconds,
		PosterURL:       it.PosterURL,
		BackdropURL:     it.BackdropURL,
		Tags:            it.Tags,
		SortTitle:       sortTitle,
		SeriesPosition:  seriesPosition,
		SeriesName:      seriesName,
		PublicationYear: parts.Year,
		ProgressSeconds: it.ProgressSeconds,
	}
	if rec, ok := s.store.ProgressFor(it.ID); ok && !rec.UpdatedAt.IsZero() {
		u := rec.UpdatedAt
		out.ProgressUpdatedAt = &u
	}
	return out
}

// mediaCatalog serves the audiobook and ebook catalog routes: kind-filtered,
// optionally searched, with the theme snapshot. Author/Narrator participate in
// the search so books can be found by name as well as title.
//
// An audiobook library is collapsed to one row per book. A book delivered as
// many files used to appear once per file, which put a 148-file recording into
// the listing as 148 rows and made alphabetical browsing useless. The rows for
// one book are merged, with the parts preserved for playback.
func (s *Server) mediaCatalog(w http.ResponseWriter, r *http.Request, kind api.MediaKind) {
	username, scoped, err := s.ensureAccountActivityForRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
		return
	}
	if !scoped {
		username = ""
	}
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	all := s.store.InternalItemsOfKind(kind)
	items := []catalogItem{}
	if kind == api.KindAudiobook {
		items = s.collapseIntoBooksForUser(all, q, username)
	} else {
		for _, it := range all {
			if q != "" && !catalogMatches(it, q) {
				continue
			}
			items = append(items, s.toCatalogItemForUser(it, username))
		}
	}
	writeJSON(w, http.StatusOK, catalogResponse{
		Items: sortCatalog(items), Count: len(items),
		Theme: themeFor(s.cfg().ThemePreset), GeneratedAt: time.Now().UTC(),
	})
}

// sortCatalog orders a catalog response by the derived sort key rather than the
// raw file name, so the default order is already alphabetical for a library
// whose folders are called "2011 - The Martian". Title and ID break ties, so
// the order is total and stable across requests.
func sortCatalog(items []catalogItem) []catalogItem {
	out := append([]catalogItem(nil), items...)
	sort.SliceStable(out, func(a, b int) bool {
		ka, kb := out[a].SortTitle, out[b].SortTitle
		if ka == "" {
			ka = strings.ToLower(out[a].Title)
		}
		if kb == "" {
			kb = strings.ToLower(out[b].Title)
		}
		if ka != kb {
			return ka < kb
		}
		// Same book, different recording: group the narrator editions together.
		na, nb := narratorLabel(out[a]), narratorLabel(out[b])
		if na != nb {
			return na < nb
		}
		if out[a].Title != out[b].Title {
			return out[a].Title < out[b].Title
		}
		return out[a].ID < out[b].ID
	})
	return out
}

func narratorLabel(it catalogItem) string {
	if it.Narrator != nil {
		return *it.Narrator
	}
	return ""
}

// collapseIntoBooks merges the items of one book into a single catalog row.
// The first part supplies the book-level metadata (title, author, narrator,
// cover), durations and progress are summed, and the parts are returned in
// playback order. Books whose folder cannot be resolved are listed per file so
// they never disappear from the catalog.
func (s *Server) collapseIntoBooks(all []*library.Item, q string) []catalogItem {
	return s.collapseIntoBooksForUser(all, q, "")
}

func (s *Server) collapseIntoBooksForUser(all []*library.Item, q, username string) []catalogItem {
	groups, conflicts := library.BookGroups(all, s.cfg().Libraries)
	byGroup := map[string][]*library.Item{}
	var ungrouped []*library.Item
	// Files left out of a book because of a conflict still need to be listed,
	// flagged, so nothing silently disappears from the catalog.
	conflicted := map[string]string{}

	for _, it := range all {
		g, ok := groups[it.ID]
		if !ok {
			ungrouped = append(ungrouped, it)
			continue
		}
		byGroup[g.ID] = append(byGroup[g.ID], it)
	}
	for id, c := range conflicts {
		for _, itemID := range c.ExcludedIDs {
			conflicted[itemID] = id
		}
	}

	items := make([]catalogItem, 0, len(byGroup)+len(ungrouped))

	// Deterministic book order: by title, then by the book id so two books
	// sharing a title keep a stable relative order. Titles are resolved once
	// rather than per comparison.
	titleOf := make(map[string]string, len(byGroup))
	for id, parts := range byGroup {
		titleOf[id] = groups[parts[0].ID].Title
	}
	ids := make([]string, 0, len(byGroup))
	for id := range byGroup {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(a, b int) bool {
		if titleOf[ids[a]] != titleOf[ids[b]] {
			return titleOf[ids[a]] < titleOf[ids[b]]
		}
		return ids[a] < ids[b]
	})

	for _, id := range ids {
		parts := byGroup[id]
		// Playback order, so a client that queues Parts gets the book's own
		// track order rather than map iteration order.
		order := map[string]int{}
		for _, p := range parts {
			order[p.ID] = groups[p.ID].Index
		}
		sort.Slice(parts, func(a, b int) bool { return order[parts[a].ID] < order[parts[b].ID] })

		head := parts[0]
		entry := s.toCatalogItemForUser(head, username)
		if q != "" && !catalogMatches(head, q) {
			continue
		}
		if len(parts) == 1 {
			// A single-file book is the common case and must stay exactly as it
			// was: no parts array, no changed duration. Clients that do not know
			// about parts keep working unchanged.
			items = append(items, entry)
			continue
		}
		entry.PartCount = len(parts)
		entry.DurationSeconds = 0
		entry.ProgressSeconds = 0
		entry.ProgressUpdatedAt = nil
		entry.Parts = make([]catalogPart, 0, len(parts))
		if c, ok := conflicts[id]; ok {
			entry.BookConflict = &catalogConflict{
				Kind: c.Kind, ItemIDs: c.ExcludedIDs, Detail: c.Detail,
			}
		}
		for i, p := range parts {
			entry.DurationSeconds += p.DurationSeconds
			partProgress := p.ProgressSeconds
			if username != "" {
				partProgress = 0
				if rec, ok := s.accountActivity.progressFor(username, p.ID); ok {
					partProgress = rec.Seconds
				}
			}
			entry.ProgressSeconds += partProgress
			entry.Parts = append(entry.Parts, catalogPart{
				ID:              p.ID,
				Title:           p.Title,
				Index:           i + 1,
				DurationSeconds: p.DurationSeconds,
				PosterURL:       p.PosterURL,
				ProgressSeconds: partProgress,
			})
			if entry.PosterURL == nil && p.PosterURL != nil {
				entry.PosterURL = p.PosterURL
			}
			if entry.ProgressUpdatedAt == nil {
				rec, ok := s.store.ProgressFor(p.ID)
				if username != "" {
					rec, ok = s.accountActivity.progressFor(username, p.ID)
				}
				if ok && !rec.UpdatedAt.IsZero() {
					u := rec.UpdatedAt
					entry.ProgressUpdatedAt = &u
				}
			}
		}
		items = append(items, entry)
	}

	for _, it := range ungrouped {
		if q != "" && !catalogMatches(it, q) {
			continue
		}
		entry := s.toCatalogItemForUser(it, username)
		if bookID, ok := conflicted[it.ID]; ok {
			if c, found := conflicts[bookID]; found {
				entry.BookConflict = &catalogConflict{
					Kind: c.Kind, ItemIDs: c.ExcludedIDs, Detail: c.Detail,
				}
			}
		}
		items = append(items, entry)
	}
	return items
}

// catalogMatches reports whether an item matches a lowercased query across
// title, summary, studio, author, and narrator.
func catalogMatches(it *library.Item, q string) bool {
	if strings.Contains(strings.ToLower(it.Title+" "+it.Summary+" "+it.Studio), q) {
		return true
	}
	if it.Author != nil && strings.Contains(strings.ToLower(*it.Author), q) {
		return true
	}
	return it.Narrator != nil && strings.Contains(strings.ToLower(*it.Narrator), q)
}

func (s *Server) handleAudiobooks(w http.ResponseWriter, r *http.Request) {
	s.mediaCatalog(w, r, api.KindAudiobook)
}

// bookPartsFor returns the ordered files of the book that item belongs to. The
// third return is false for a single-file book, so a caller can leave the
// response byte-identical to the pre-grouping shape.
func (s *Server) bookPartsFor(item *library.Item) ([]catalogPart, *catalogConflict, bool) {
	return s.bookPartsForUser(item, "")
}

func (s *Server) bookPartsForUser(item *library.Item, username string) ([]catalogPart, *catalogConflict, bool) {
	all := s.store.InternalItemsOfKind(api.KindAudiobook)
	groups, conflicts := library.BookGroups(all, s.cfg().Libraries)
	g, ok := groups[item.ID]
	if !ok || g.Count < 2 {
		return nil, nil, false
	}
	parts := make([]catalogPart, 0, g.Count)
	for _, p := range all {
		if pg, ok := groups[p.ID]; ok && pg.ID == g.ID {
			part := catalogPart{
				ID:              p.ID,
				Title:           p.Title,
				Index:           pg.Index,
				DurationSeconds: p.DurationSeconds,
				PosterURL:       p.PosterURL,
			}
			rec, found := s.store.ProgressFor(p.ID)
			if username != "" {
				rec, found = s.accountActivity.progressFor(username, p.ID)
			}
			if found {
				part.ProgressSeconds = rec.Seconds
			}
			parts = append(parts, part)
		}
	}
	sort.Slice(parts, func(a, b int) bool { return parts[a].Index < parts[b].Index })
	var conflict *catalogConflict
	if c, found := conflicts[g.ID]; found {
		conflict = &catalogConflict{Kind: c.Kind, ItemIDs: c.ExcludedIDs, Detail: c.Detail}
	}
	return parts, conflict, true
}

func (s *Server) handleAudiobookDetail(w http.ResponseWriter, r *http.Request) {
	it, ok := s.store.Get(r.PathValue("id"))
	if !ok || it.Kind != api.KindAudiobook {
		writeError(w, http.StatusNotFound, "Audiobook not found")
		return
	}
	// A request may address any single file of a multi-file book, so the parts
	// list is resolved from the book grouping rather than assumed to be the
	// requested file.
	username, scoped, err := s.ensureAccountActivityForRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
		return
	}
	if !scoped {
		username = ""
	}
	if parts, conflict, multi := s.bookPartsForUser(it, username); multi {
		detail := s.toCatalogItemForUser(it, username)
		detail.PartCount = len(parts)
		detail.Parts = parts
		detail.BookConflict = conflict
		chapters := []audiobookChapter{}
		if s.chapters != nil {
			if got, err := s.chapters.ChaptersFor(r.Context(), it.ID); err == nil && len(got) > 0 {
				for _, c := range got {
					chapters = append(chapters, audiobookChapter{
						Index:        c.Index,
						Title:        c.Title,
						StartSeconds: c.StartSeconds,
						EndSeconds:   c.EndSeconds,
					})
				}
			}
		}
		writeJSON(w, http.StatusOK, catalogDetail{Item: detail, Chapters: chapters})
		return
	}
	chapters := []audiobookChapter{}
	if s.chapters != nil {
		if got, err := s.chapters.ChaptersFor(r.Context(), it.ID); err == nil && len(got) > 0 {
			for _, c := range got {
				chapters = append(chapters, audiobookChapter{
					Index:        c.Index,
					Title:        c.Title,
					StartSeconds: c.StartSeconds,
					EndSeconds:   c.EndSeconds,
				})
			}
		}
	}
	detail := s.toCatalogItemForUser(it, username)
	detail.ChapterCount = len(chapters)
	writeJSON(w, http.StatusOK, catalogDetail{
		Item:     detail,
		Chapters: chapters,
	})
}

// handleAudiobookChapters returns embedded chapter markers across all files
// in a book, using the same ordered parts and summed runtime as playback.
func (s *Server) handleAudiobookChapters(w http.ResponseWriter, r *http.Request) {
	it, ok := s.store.Get(r.PathValue("id"))
	if !ok || it.Kind != api.KindAudiobook {
		writeError(w, http.StatusNotFound, "Audiobook not found")
		return
	}

	username, scoped, err := s.ensureAccountActivityForRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Account activity is unavailable")
		return
	}
	if !scoped {
		username = ""
	}
	parts, _, multi := s.bookPartsForUser(it, username)
	if !multi {
		parts = []catalogPart{{
			ID: it.ID, Title: it.Title, Index: 1, DurationSeconds: it.DurationSeconds,
		}}
	}
	timeline := audiobookChapterTimeline{
		ItemID: it.ID, Available: s.chapters != nil,
		PartCount: len(parts), Chapters: []audiobookTimelineChapter{},
	}
	for _, part := range parts {
		duration := part.DurationSeconds
		if duration <= 0 {
			if stored, found := s.store.Get(part.ID); found {
				duration = stored.DurationSeconds
			}
		}
		timeline.DurationSeconds += duration
	}
	if imported, err := s.loadImportedChapterMap(parts); err == nil {
		writeJSON(w, http.StatusOK, importedChapterTimeline(it.ID, parts, imported))
		return
	} else if !os.IsNotExist(err) {
		timeline.ImportWarning = "Saved chapter timings no longer match this recording. Review and import them again."
	}
	timeline.Source = "embedded"
	if !timeline.Available {
		writeJSON(w, http.StatusOK, timeline)
		return
	}

	var bookOffset float64
	for partIndex, part := range parts {
		duration := part.DurationSeconds
		if duration <= 0 {
			if stored, found := s.store.Get(part.ID); found {
				duration = stored.DurationSeconds
			}
		}

		chapters, err := s.chapters.ChaptersFor(r.Context(), part.ID)
		if err != nil {
			// A partial count is misleading. Keep playback usable but tell the
			// client to fall back to the whole-book/part progress view.
			timeline.Available = false
			timeline.Chapters = []audiobookTimelineChapter{}
			timeline.ChapterCount = 0
			writeJSON(w, http.StatusOK, timeline)
			return
		}

		for chapterIndex, chapter := range chapters {
			start := chapter.StartSeconds
			end := duration
			if chapter.EndSeconds != nil && *chapter.EndSeconds > start {
				end = *chapter.EndSeconds
			}
			if chapterIndex+1 < len(chapters) {
				nextStart := chapters[chapterIndex+1].StartSeconds
				if nextStart > start && (end <= start || nextStart < end) {
					end = nextStart
				}
			}
			if end <= start {
				continue
			}
			title := strings.TrimSpace(chapter.Title)
			if title == "" {
				title = "Chapter " + strconv.Itoa(len(timeline.Chapters)+1)
			}
			timeline.Chapters = append(timeline.Chapters, audiobookTimelineChapter{
				Index: len(timeline.Chapters) + 1, Title: title,
				PartID: part.ID, PartIndex: partIndex + 1,
				StartSeconds: bookOffset + start, EndSeconds: bookOffset + end,
			})
		}
		bookOffset += duration
	}
	timeline.ChapterCount = len(timeline.Chapters)
	writeJSON(w, http.StatusOK, timeline)
}

// handleEbooks implements GET /api/ebooks?q= — ebook catalog.
func (s *Server) handleEbooks(w http.ResponseWriter, r *http.Request) {
	s.mediaCatalog(w, r, api.KindEbook)
}

// handleAudiobookBrowser serves the audiobook player page. The layout follows
// the audiobookLayout setting ("rails" default, "classic" for the legacy
// list); ?layout= overrides per visit.
func (s *Server) handleAudiobookBrowser(w http.ResponseWriter, r *http.Request) {
	layout := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("layout")))
	if layout == "" {
		layout = config.NormalizeAudiobookLayout(s.cfg().AudiobookLayout)
	}
	if layout == "classic" {
		serveGzippableHTML(w, r, audiobooksPage)
		return
	}
	serveGzippableHTML(w, r, audiobooksBetaPage)
}

// handleAudiobookClassic always serves the legacy list layout ("Classic").
func (s *Server) handleAudiobookClassic(w http.ResponseWriter, r *http.Request) {
	serveGzippableHTML(w, r, audiobooksPage)
}

// handleAudiobookBeta always serves the rails layout (kept as a stable alias).
func (s *Server) handleAudiobookBeta(w http.ResponseWriter, r *http.Request) {
	serveGzippableHTML(w, r, audiobooksBetaPage)
}

// handleEbookBrowser serves the ebook browser page.
func (s *Server) handleEbookBrowser(w http.ResponseWriter, r *http.Request) {
	serveGzippableHTML(w, r, ebooksPage)
}

// handleEbookReader serves the in-browser reader for one cataloged EPUB or PDF.
func (s *Server) handleEbookReader(w http.ResponseWriter, r *http.Request) {
	item, ok := s.store.Get(r.PathValue("id"))
	if !ok || item.Kind != api.KindEbook || (item.Format != api.FormatEPUB && item.Format != api.FormatPDF) {
		writeError(w, http.StatusNotFound, "Readable book not found")
		return
	}
	serveGzippableHTML(w, r, ebookReaderPage)
}

func (s *Server) handleEpubJS(w http.ResponseWriter, r *http.Request) {
	serveAsset(w, r, epubJS, "text/javascript; charset=utf-8")
}

func (s *Server) handleJSZipJS(w http.ResponseWriter, r *http.Request) {
	serveAsset(w, r, jszipJS, "text/javascript; charset=utf-8")
}
