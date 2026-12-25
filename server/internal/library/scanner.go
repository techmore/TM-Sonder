package library

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"tm-sonder/server/internal/api"
	"tm-sonder/server/internal/config"
	"tm-sonder/server/internal/probe"
)

var subtitleExts = map[string]bool{
	"srt": true, "vtt": true, "ass": true, "ssa": true,
}

var artworkPosterNames = []string{
	"poster.jpg", "poster.png", "cover.jpg", "cover.png",
	"folder.jpg", "folder.png",
}

var artworkBackdropNames = []string{
	"background.jpg", "background.png", "fanart.jpg", "fanart.png",
	"backdrop.jpg", "backdrop.png",
}

// ScanState summarizes current/last scan activity for /api/status.
type ScanState struct {
	Scanning   bool       `json:"scanning"`
	LastScanAt *time.Time `json:"lastScanAt"`
	ItemsSeen  int        `json:"itemsSeen"`
	Added      int        `json:"added"`
	Updated    int        `json:"updated"`
	Removed    int        `json:"removed"`
	Skipped    int        `json:"skippedUnchanged"`
}

// Scanner walks configured libraries and reconciles them into the Store.
type Scanner struct {
	subtitleDir  string
	store        *Store
	prober       Prober
	thumbFn      ThumbFunc
	thumbDir     string // artwork output dir (<id>.jpg); enables orphan reattach
	workers      int
	thumbWorkers int
	safeScan     bool

	// ctx bounds in-flight scan/probe work so shutdown can cancel ffprobe and
	// ffmpeg children instead of orphaning them.
	ctx    context.Context
	cancel context.CancelFunc

	mu    sync.Mutex
	state ScanState

	// The two most recently used directory listings (a file's own folder and
	// that folder's parent), kept only while ScanAll walks the libraries.
	// Artwork and subtitle lookups share them, so a folder is read about once
	// per pass instead of several times per file. Dropping them after the walk
	// means files added between scans are still noticed.
	dirlistMu   sync.Mutex
	dirlistOn   bool
	dirlistings [2]*dirListing
}

// Prober supplies ffprobe-derived metadata for new or changed files.
func shouldSkipLibraryDir(name, kind string) bool {
	if !strings.EqualFold(kind, "audiobook") && !strings.EqualFold(kind, "all") {
		return false
	}
	lower := strings.ToLower(name)
	return strings.HasPrefix(lower, "_inbox") ||
		strings.HasPrefix(lower, "test-") ||
		lower == "m4b forge compact" ||
		strings.HasPrefix(lower, "compact-m4b-")
}

func shouldSkipLibraryFile(name, kind string) bool {
	if !strings.EqualFold(kind, "audiobook") && !strings.EqualFold(kind, "all") {
		return false
	}
	lower := strings.ToLower(name)
	return strings.Contains(lower, ".sonder-retag.") ||
		strings.Contains(lower, ".wcqr") ||
		strings.HasSuffix(lower, ".partial") ||
		strings.HasSuffix(lower, ".tmp") ||
		strings.HasSuffix(lower, ".download")
}

type Prober interface {
	ProbeResult(ctx context.Context, path string, size int64, mod time.Time) (*probe.Result, error)
}

// ThumbFunc generates a poster image for one item, returning the stored
// path. Implementations must tolerate being called twice (idempotent).
type ThumbFunc func(ctx context.Context, itemID, videoPath string, durationSeconds float64) (string, error)

// SetSubtitleDir records durable maintained subtitles outside read-only media mounts.
func (sc *Scanner) SetSubtitleDir(dir string) { sc.subtitleDir = dir }

func NewScanner(store *Store) *Scanner {
	ctx, cancel := context.WithCancel(context.Background())
	return &Scanner{store: store, workers: 2, safeScan: true, ctx: ctx, cancel: cancel}
}

// BackfillStableKeys upgrades older path-only snapshots without touching the
// media roots. It is safe to run at startup and only changes catalog metadata.
func (sc *Scanner) BackfillStableKeys(libs []config.Library) int {
	byID := make(map[string]config.Library, len(libs))
	for _, lib := range libs {
		byID[lib.ID] = lib
	}
	changed := 0
	for _, item := range sc.store.InternalItems() {
		if item.FilePath == "" || item.LibraryID == nil {
			continue
		}
		lib, ok := byID[*item.LibraryID]
		if !ok {
			continue
		}
		root := filepath.Clean(lib.Path)
		// Do not resolve every media file through the NAS during startup. The
		// scanner resolves roots when it actually walks them; backfilling only
		// needs lexical path identity and must remain fast while the server
		// opens its port.
		path, err := filepath.Abs(filepath.Clean(item.FilePath))
		if err != nil {
			path = filepath.Clean(item.FilePath)
		}
		rel, ok := RelativeMediaPath(root, path)
		if !ok {
			continue
		}
		key := StableMediaKey(lib.ID, rel)
		if key == "" || (item.StableKey == key && item.SourceRelativePath == rel) {
			continue
		}
		if sc.store.Update(item.ID, func(cur *Item) bool {
			cur.StableKey = key
			cur.SourceRelativePath = rel
			return true
		}) {
			changed++
		}
	}
	return changed
}

// Shutdown cancels any in-flight scan/probe work. After it returns, running
// ffprobe/ffmpeg children are killed rather than reparented. Safe to call more
// than once, and safe when no scan is running.
func (sc *Scanner) Shutdown() { sc.cancel() }

// SetSafeScan toggles the empty-scan safety net. When enabled (the default),
// a library that resolves but yields zero media files while the catalog still
// holds items for it is treated as unavailable and its items are preserved —
// this prevents an unmounted share or empty mount stub from wiping the
// catalog. Disable it to let a deliberately emptied library prune normally.
func (sc *Scanner) SetSafeScan(enabled bool) { sc.safeScan = enabled }

// SetProber enables post-scan probing with a worker pool (default 2).
func (sc *Scanner) SetProber(p Prober, workers int) {
	sc.prober = p
	if workers > 0 {
		sc.workers = workers
	}
}

// SetThumbnailGen enables poster generation for videos without artwork.
// It runs on the dedicated thumbnail pool after each successful probe.
func (sc *Scanner) SetThumbnailGen(fn ThumbFunc) {
	sc.thumbFn = fn
}

// SetThumbWorkers overrides the thumbnail pool size. Zero keeps the default
// (NumCPU/4, clamped to 1..4). Poster generation is CPU-bound ffmpeg work, so
// raising this on a fast box trades cores for scan throughput.
func (sc *Scanner) SetThumbWorkers(n int) {
	if n > 0 {
		sc.thumbWorkers = n
	}
}

// SetThumbnailDir tells the scanner where generated posters live
// (<thumbDir>/<itemID>.jpg). buildItem reattaches an orphaned thumbnail when
// local discovery finds nothing — e.g. after a rebuild dropped the reference
// while the image file survived.
func (sc *Scanner) SetThumbnailDir(dir string) {
	sc.thumbDir = dir
}

// thumbExists reports whether a generated poster file survives on disk.
func (sc *Scanner) thumbExists(id string) bool {
	if sc.thumbDir == "" {
		return false
	}
	return posterFileExists(filepath.Join(sc.thumbDir, id+".jpg"))
}

// posterFileExists checks that a saved artwork reference still points to a
// regular file. Catalog snapshots can outlive their media mount, so a nonempty
// PosterPath alone is not evidence that the poster can still be served.
func posterFileExists(path string) bool {
	if path == "" {
		return false
	}
	st, err := os.Stat(path)
	return err == nil && st.Mode().IsRegular()
}

func (sc *Scanner) State() ScanState {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	return sc.state
}

// ScanResult aggregates one full scan pass across libraries.
type ScanResult struct {
	Added   int
	Updated int
	Removed int
	Skipped int
}

// ScanAll scans every library, then prunes vanished files.
func (sc *Scanner) ScanAll(libs []config.Library) (ScanResult, error) {
	sc.mu.Lock()
	if sc.state.Scanning {
		sc.mu.Unlock()
		return ScanResult{}, ErrScanInProgress
	}
	sc.state.Scanning = true
	sc.state.Added, sc.state.Updated, sc.state.Removed, sc.state.Skipped = 0, 0, 0, 0
	sc.mu.Unlock()

	// Directory listings are memoized for exactly one walk.
	sc.memoizeListings(true)
	defer sc.memoizeListings(false)

	defer func() {
		now := time.Now().UTC()
		sc.mu.Lock()
		sc.state.Scanning = false
		sc.state.LastScanAt = &now
		sc.mu.Unlock()
	}()

	var res ScanResult
	keep := make(map[string]bool)
	// Libraries whose walk failed or came back empty despite holding items
	// are never pruned: an unmounted NAS share or an empty mount stub must
	// not wipe a healthy catalog. RetainOnly exempts their items.
	preserve := make(map[string]bool)
	itemsBefore := sc.store.CountByLibrary()
	var pending []probeJob
	moved := &stableKeyIndex{store: sc.store}
	for _, lib := range libs {
		r, err := sc.scanLibraryInto(lib, keep, &pending, moved)
		if err != nil {
			// A broken library (unreadable subtree, vanished mount) must
			// not abort the whole pass: later libraries still scan and,
			// critically, RetainOnly still runs so items whose files were
			// renamed/deleted in OTHER libraries get pruned.
			preserve[lib.ID] = true
			sc.store.RecordActivity("Library scan skipped",
				lib.Name+" unavailable: "+err.Error(), "alert")
			continue
		}
		discovered := r.Added + r.Updated + r.Skipped
		if sc.safeScan && discovered == 0 && itemsBefore[lib.ID] > 0 {
			// The path resolved but yielded nothing while the catalog still
			// holds items for it — almost always an unmounted share or an
			// empty autofs stub. Keep the catalog and surface it instead of
			// deleting every item.
			preserve[lib.ID] = true
			sc.store.RecordActivity("Library scan empty",
				lib.Name+" yielded 0 files; keeping "+strconv.Itoa(itemsBefore[lib.ID])+" cataloged item(s)", "alert")
			continue
		}
		res.Added += r.Added
		res.Updated += r.Updated
		res.Skipped += r.Skipped
	}
	if removed := sc.store.RetainOnly(keep, preserve); removed > 0 {
		res.Removed = removed
		sc.store.RecordActivity("Library pruned",
			strconv.Itoa(removed)+" missing item(s) removed", "trash")
	}

	// Probing can take hours; do not hold the last listings through it.
	sc.memoizeListings(false)
	sc.probePending(sc.ctx, pending)

	sc.mu.Lock()
	sc.state.ItemsSeen = sc.store.Count()
	sc.state.Added, sc.state.Updated, sc.state.Removed, sc.state.Skipped =
		res.Added, res.Updated, res.Removed, res.Skipped
	sc.mu.Unlock()

	sc.store.RecordActivity("Library scanned",
		"added "+strconv.Itoa(res.Added)+", updated "+strconv.Itoa(res.Updated)+
			", removed "+strconv.Itoa(res.Removed), "magazine")
	return res, nil
}

// RefreshTracks re-probes one item's embedded tracks using the configured
// prober and persists the result. Implements httpapi.TrackRefresher. The
// request context cancels the probe if the client disconnects.
func (sc *Scanner) RefreshTracks(ctx context.Context, itemID string) error {
	if sc.prober == nil {
		return errProbingDisabled
	}
	it, ok := sc.store.Get(itemID)
	if !ok {
		return os.ErrNotExist
	}
	res, err := sc.prober.ProbeResult(ctx, it.FilePath, it.SizeBytes, it.ModTime)
	if err != nil {
		return err
	}
	if res == nil || res.StreamCount == 0 {
		return nil
	}
	sc.store.Update(itemID, func(cur *Item) bool {
		applyProbe(cur, res)
		return true
	})
	return nil
}

// errProbingDisabled is returned when no prober is configured.
var errProbingDisabled = errProbeDisabled{}

type errProbeDisabled struct{}

func (errProbeDisabled) Error() string { return "library: probing disabled" }

// ErrScanInProgress guards against overlapping manual+startup scans.
var ErrScanInProgress = scanInProgressError{}

type scanInProgressError struct{}

func (scanInProgressError) Error() string { return "library: scan already in progress" }

// probeJob identifies one file whose metadata must be (re)probed.
type probeJob struct {
	ItemID string
	Path   string
	Size   int64
	Mod    time.Time
}

// probePending runs new/updated files through the prober with a small worker
// pool and merges results back into the catalog, generating posters for
// videos that have none. No-op when probing is disabled.
func (sc *Scanner) probePending(ctx context.Context, jobs []probeJob) {
	if sc.prober == nil || len(jobs) == 0 {
		return
	}
	workers := sc.workers
	if workers < 1 {
		workers = 2
	}
	in := make(chan probeJob)

	// Thumbnails run in their own small pool: probing is I/O-bound on the
	// media mount while poster generation is CPU-bound ffmpeg work, and
	// running both back-to-back in one worker slot doubles per-file latency.
	type thumbJob struct {
		itemID   string
		path     string
		duration float64
	}
	thumbs := make(chan thumbJob)
	thumbWorkers := sc.thumbWorkers
	if thumbWorkers <= 0 {
		thumbWorkers = runtime.NumCPU() / 4
		if thumbWorkers < 1 {
			thumbWorkers = 1
		}
		if thumbWorkers > 4 {
			thumbWorkers = 4
		}
	}
	var twg sync.WaitGroup
	if sc.thumbFn != nil {
		for i := 0; i < thumbWorkers; i++ {
			twg.Add(1)
			go func() {
				defer twg.Done()
				for tj := range thumbs {
					p, err := sc.thumbFn(ctx, tj.itemID, tj.path, tj.duration)
					if err != nil || p == "" {
						continue
					}
					sc.store.Update(tj.itemID, func(cur *Item) bool {
						cur.PosterPath = p
						u := "/artwork/poster/" + cur.ID
						cur.PosterURL = &u
						cur.PosterSource = "thumbnail"
						return true
					})
				}
			}()
		}
	}

	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range in {
				res, err := sc.prober.ProbeResult(ctx, j.Path, j.Size, j.Mod)
				if err != nil || res == nil || res.StreamCount == 0 {
					// A zero-stream result (ffprobe exits 0 with
					// {"streams":[]}) must not be stamped as probed, otherwise
					// the item is never retried and never gets a thumbnail.
					continue
				}
				// Update (not Get→Upsert) so a concurrent progress or
				// thumbnail write is not clobbered by this probe result.
				var wantThumb bool
				var thumbPath string
				changed := sc.store.Update(j.ItemID, func(cur *Item) bool {
					applyProbe(cur, res)
					wantThumb = sc.thumbFn != nil && cur.ProbedWidth != nil && cur.PosterPath == ""
					thumbPath = cur.FilePath
					return true
				})
				if changed && wantThumb {
					thumbs <- thumbJob{itemID: j.ItemID, path: thumbPath, duration: res.DurationSeconds}
				}
			}
		}()
	}
	for _, j := range jobs {
		select {
		case in <- j:
		case <-ctx.Done():
			close(in)
			wg.Wait()
			if sc.thumbFn != nil {
				close(thumbs)
				twg.Wait()
			}
			return
		}
	}
	close(in)
	wg.Wait()
	if sc.thumbFn != nil {
		close(thumbs)
		twg.Wait()
	}
}

// applyProbe merges a probe Result into an Item per Swift field semantics:
// probed* wire fields plus embedded track tables; duration fills in when the
// catalog has none.
func applyProbe(it *Item, res *probe.Result) {
	if res.DurationSeconds > 0 && it.DurationSeconds == 0 {
		it.DurationSeconds = res.DurationSeconds
	}
	if it.Kind == api.KindAudiobook {
		applyAudiobookMetadata(it, res)
	}
	it.ProbedWidth = res.Width
	it.ProbedHeight = res.Height
	it.ProbedCodec = res.Codec
	it.ProbedBitrate = res.Bitrate
	now := time.Now().UTC()
	it.TrackProbeUpdatedAt = &now
	it.EmbeddedAudioTracks = append([]api.PlaybackTrack(nil), res.AudioTracks...)
	it.EmbeddedSubtitleTracks = append([]api.PlaybackTrack(nil), res.SubtitleTracks...)
	it.ProbedAudioCodecs = append([]string(nil), res.AudioCodecs...)
	it.ProbedAudioChannels = append([]int(nil), res.AudioChannels...)
	it.ProbedAudioBitrates = append([]int(nil), res.AudioBitrates...)
	it.ProbedVideoStreams = res.VideoStreamCount
	it.ProbedHasCover = res.HasAttachedPicture
	it.ProbedCoverKnown = true
	it.ProbedUnsupportedStreams = res.UnsupportedStreams
	it.ProbedTagsRead = true
	applyFileTags(it, res.Tags)
}

// applyFileTags folds a file's own container tags into the catalog. Only empty
// fields are filled: a metadata provider or a manual edit outranks the tag, and
// the tag must never blank out something already established.
func applyFileTags(it *Item, tags probe.FileTags) {
	// album_artist is the more specific credit for an audiobook (the author),
	// so it is preferred over the per-track artist.
	if author := firstNonEmpty(tags.AlbumArtist, tags.Artist); author != "" {
		if it.Author == nil || *it.Author == "" || it.AuthorFromTags {
			v := author
			it.Author = &v
			it.AuthorFromTags = true
		}
	}
	// A tag read is a pure function of the file, so a fresh read must be able to
	// correct an earlier one -- but it must never displace a value a metadata
	// provider supplied. NarratorFromTags records which case this is.
	if n := narratorFromTags(tags); n != "" {
		if it.Narrator == nil || *it.Narrator == "" || it.NarratorFromTags {
			it.Narrator = &n
			it.NarratorFromTags = true
		}
	}
	if it.Summary == "" {
		if s := firstNonEmpty(tags.Description, tags.Comment); s != "" {
			it.Summary = s
		}
	}
	if it.Year == 0 {
		if y := yearFromTags(tags.Date); y > 0 {
			it.Year = y
		}
	}
	if len(it.Genres) == 0 {
		if g := tags.Genre; g != "" {
			it.Genres = []string{g}
		}
	}
}

// narratorFromTags recovers a narrator from the comment field. The retag tools
// write "Narrated by <name>", which is the convention Audible/Libation use,
// but the phrasing varies ("Narrated by:", "Read by", "With <name> as
// narrator"), so accept the common shapes and nothing more.
func narratorFromTags(tags probe.FileTags) string {
	c := strings.TrimSpace(tags.Comment)
	if c == "" {
		return ""
	}
	lower := strings.ToLower(c)
	for _, prefix := range []string{
		"narrated and read by", "narrated by", "read and narrated by",
		"narrator:", "read by", "with narrator",
	} {
		idx := strings.Index(lower, prefix)
		if idx < 0 {
			continue
		}
		if name := trimNamerCredit(c[idx+len(prefix):]); name != "" {
			return name
		}
	}
	// "With <name> as narrator" / "featuring <name> as the narrator": the name
	// sits between the lead-in and the trailing "as narrator" phrase.
	if idx := strings.Index(lower, " as "); idx > 0 {
		if head := strings.TrimSpace(c[:idx]); isNamerLeadIn(head) {
			name := trimNamerCredit(c[:idx])
			for _, lead := range []string{"with ", "featuring "} {
				if len(name) >= len(lead) && strings.EqualFold(name[:len(lead)], lead) {
					name = strings.TrimSpace(name[len(lead):])
					break
				}
			}
			if n := strings.Trim(name, " \t-—:,"); n != "" {
				return n
			}
		}
	}
	return ""
}

// isNamerLeadIn reports whether a fragment plausibly introduces a name, so that
// "The narrator changes in part two" is not read as a credit.
func isNamerLeadIn(s string) bool {
	l := strings.ToLower(strings.TrimSpace(s))
	return strings.HasPrefix(l, "with ") || strings.HasPrefix(l, "featuring ")
}

// trimNamerCredit takes the leading name from a credit fragment, stopping at
// the first clause so a trailing comment is not absorbed into the name.
//
// A period only ends the name when it is sentence punctuation. Cutting on every
// period truncated "Narrated by R.C. Bray" to "R", which is how the catalog came
// to claim a narrator of "R" for The Martian. A period is an initial rather than
// a sentence end when the token before it is a single letter, or when it is not
// followed by whitespace.
func trimNamerCredit(rest string) string {
	rest = strings.TrimSpace(rest)
	for i, r := range rest {
		switch r {
		case ';', '\n':
			return strings.TrimSpace(strings.Trim(rest[:i], "-—:,"))
		case '.':
			if isSentencePeriod(rest, i) {
				return strings.TrimSpace(strings.Trim(rest[:i], "-—:,"))
			}
		}
	}
	return strings.TrimSpace(strings.Trim(rest, "-—:,"))
}

// nameAbbreviations are tokens whose trailing period belongs to the name, not
// to the sentence. Without this, "Narrated by Dr. Smith" was credited to "Dr".
var nameAbbreviations = map[string]bool{
	"mr": true, "mrs": true, "ms": true, "dr": true, "st": true,
	"prof": true, "rev": true, "fr": true, "sr": true, "jr": true,
	"capt": true, "col": true, "gen": true, "lt": true, "sgt": true,
	"hon": true, "pres": true, "gov": true, "sra": true, "esq": true,
}

// isSentencePeriod reports whether the period at index i ends a sentence rather
// than belonging to a name.
//
// Three cases keep the name going: an initial ("R.C. Bray", "J. R. R.
// Tolkien"), a known abbreviation ("Dr. Smith", "St. Claire"), and a period with
// no following space. Everything else -- notably a period after a lowercase
// letter with a space after it ("Ray Porter. Recorded") -- ends the name.
func isSentencePeriod(s string, i int) bool {
	if i == 0 {
		return false
	}
	if i+1 < len(s) && !unicode.IsSpace(rune(s[i+1])) {
		return false // no space follows, so it is not a sentence boundary
	}
	// The token immediately before the period decides the initial/abbreviation
	// cases.
	start := i
	for start > 0 && !unicode.IsSpace(rune(s[start-1])) {
		start--
	}
	token := s[start:i]
	if isInitialsRun(token) || nameAbbreviations[strings.ToLower(token)] {
		return false
	}
	return true
}

// isInitialsRun reports whether a token is a run of capital initials, with or
// without dots: "R", "R.C", "J.R.R". The dots are what the *next* period
// belongs to, so the name continues.
func isInitialsRun(token string) bool {
	if token == "" || len(token) > 8 {
		return false
	}
	letters := 0
	for _, r := range token {
		switch {
		case r == '.':
			continue
		case unicode.IsUpper(r):
			letters++
			continue
		default:
			return false
		}
	}
	// One capital, or a dotted chain of them.
	return letters >= 1 && letters <= 4
}

func yearFromTags(date string) int {
	date = strings.TrimSpace(date)
	if date == "" {
		return 0
	}
	for _, r := range date {
		if r >= '0' && r <= '9' {
			continue
		}
		if r == '-' || r == '/' || r == ' ' {
			continue
		}
		break
	}
	digits := make([]byte, 0, 4)
	for _, r := range date {
		if r < '0' || r > '9' {
			break
		}
		digits = append(digits, byte(r))
		if len(digits) == 4 {
			break
		}
	}
	if len(digits) != 4 {
		return 0
	}
	y, err := strconv.Atoi(string(digits))
	if err != nil || y < 1000 || y > 2999 {
		return 0
	}
	return y
}

func applyAudiobookMetadata(it *Item, res *probe.Result) {
	if title := res.Metadata("title", "album"); title != "" && it.Title == "" {
		it.Title = title
	}
	// A tag read is a pure function of the file, so it may correct an earlier
	// tag read, but it must not displace the folder-derived author (which is
	// this library's maintained layout) or a metadata provider's credit.
	if author := res.Metadata("author", "artist", "album_artist", "albumartist"); author != "" {
		if it.Author == nil || *it.Author == "" {
			it.Author = &author
			it.AuthorFromTags = true
		}
	}
	if narrator := res.Metadata("narrator", "narrated_by", "narratedby"); narrator != "" {
		if it.Narrator == nil || *it.Narrator == "" || it.NarratorFromTags {
			it.Narrator = &narrator
			it.NarratorFromTags = true
		}
	}
	if series := res.Metadata("series", "showmovement"); series != "" && it.Series == "" {
		it.Series = series
	}
	if publisher := res.Metadata("publisher", "label"); publisher != "" {
		it.Studio = publisher
	}
	if description := res.Metadata("description", "comment", "summary"); description != "" && it.Summary == "" {
		it.Summary = description
	}
	if edition := res.Metadata("edition"); edition != "" && it.Edition == nil {
		it.Edition = &edition
	}
	if year := metadataYear(res.Metadata("date", "year", "publication_date")); year > 0 {
		it.Year = year
	}
	if part := res.Metadata("series-part", "series_part", "seriespart"); part != "" {
		if number, err := strconv.ParseFloat(strings.ReplaceAll(part, ",", "."), 64); err == nil {
			it.SeriesNumber = number
		}
	}
	if genre := res.Metadata("genre", "genres"); genre != "" {
		for _, value := range strings.FieldsFunc(genre, func(r rune) bool { return r == ';' || r == ',' }) {
			value = strings.TrimSpace(value)
			if value != "" && !containsFoldValue(it.Genres, value) {
				it.Genres = append(it.Genres, value)
			}
		}
	}
	if id := res.Metadata("audible_id", "audibleid", "asin", "audnexus_id"); id != "" {
		if it.MetadataID == nil {
			source := "audible"
			if res.Metadata("audnexus_id") != "" {
				source = "audnexus"
			}
			it.MetadataIDSource, it.MetadataID = &source, &id
		}
	}
}

func containsFoldValue(values []string, target string) bool {
	for _, value := range values {
		if strings.EqualFold(value, target) {
			return true
		}
	}
	return false
}

func metadataYear(value string) int {
	for i := 0; i+4 <= len(value); i++ {
		part := value[i : i+4]
		if part[0] < '1' || part[0] > '2' {
			continue
		}
		n := 0
		for _, c := range part {
			if c < '0' || c > '9' {
				n = 0
				break
			}
			n = n*10 + int(c-'0')
		}
		if n >= 1900 && n <= 2099 {
			return n
		}
	}
	return 0
}

// stableKeyIndex finds catalog items by stable key during one scan. The store
// lookup it replaces is linear, and a first scan or a changed mount path needs
// one for every file. The index is built on first use, so a scan that finds no
// new paths never pays for it.
type stableKeyIndex struct {
	store *Store
	ids   map[string]string
}

func (x *stableKeyIndex) find(key string) (*Item, bool) {
	if x.ids == nil {
		x.ids = x.store.stableKeyIDs()
	}
	id, ok := x.ids[key]
	if !ok {
		return nil, false
	}
	// The catalog may have changed since the index was built.
	item, ok := x.store.Get(id)
	if !ok || item.StableKey != key {
		return nil, false
	}
	return item, true
}

// add records an item the scan just stored.
func (x *stableKeyIndex) add(item *Item) {
	if x.ids != nil && item.StableKey != "" {
		x.ids[item.StableKey] = item.ID
	}
}

// scanLibraryInto walks one library root. Items whose stable ID lands in keep
// are marked retained; incremental skips use size+mtime comparisons against
// existing catalog entries.
func (sc *Scanner) scanLibraryInto(lib config.Library, keep map[string]bool, pending *[]probeJob, moved *stableKeyIndex) (ScanResult, error) {
	var res ScanResult
	root := lib.Path
	info, err := os.Stat(root)
	if err != nil {
		return res, err
	}
	if !info.IsDir() {
		return res, filepath.SkipDir
	}
	// Resolve a symlinked library root to its target: WalkDir Lstats the
	// root and would otherwise treat the link itself as a plain file and
	// never descend into the library.
	resolved, rerr := filepath.EvalSymlinks(root)
	if rerr == nil {
		root = resolved
	}

	libID := lib.ID
	err = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if cerr := sc.ctx.Err(); cerr != nil {
			return cerr
		}
		if err != nil {
			// NAS roots routinely contain permission-restricted directories
			// (#recycle, backups, root-only shares). Skip them rather than
			// aborting the whole library walk.
			if errors.Is(err, fs.ErrPermission) {
				return filepath.SkipDir
			}
			return err
		}
		name := d.Name()
		if d.IsDir() && path != root && shouldSkipLibraryDir(name, lib.Kind) {
			return filepath.SkipDir
		}
		if strings.HasPrefix(name, ".") && path != root {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() || d.Type()&fs.ModeSymlink != 0 {
			return nil
		}
		if shouldSkipLibraryFile(name, lib.Kind) {
			return nil
		}
		ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
		format := api.FormatForExtension(ext)
		if format == api.FormatUnknown {
			return nil
		}

		// WalkDir never follows links, so nothing below a resolved root needs
		// resolving again: that costs an lstat per path component per file.
		canonical, aerr := filepath.Abs(path)
		if rerr != nil || aerr != nil {
			canonical = CanonicalMediaPath(path)
		}
		relativePath, _ := RelativeMediaPath(root, canonical)
		stableKey := StableMediaKey(libID, relativePath)
		id := StableID(canonical)

		st, serr := d.Info()
		if serr != nil {
			return serr
		}

		existing, found := sc.store.Get(id)
		// Preserve the old public item ID when the same library-relative file
		// appears under a different absolute mount path.
		if !found && stableKey != "" {
			if portable, ok := moved.find(stableKey); ok {
				id, existing, found = portable.ID, portable, true
			}
		}
		keep[id] = true
		// Self-healing artwork: an unchanged file still gets a probe job when
		// it has never been probed and thumbnail generation could give it a
		// poster, or when Plex-style local artwork appeared since last scan.
		// Items also rebuild when their library assignment went stale (e.g.
		// the library table was edited between scans). Everything else
		// unchanged is skipped entirely.
		libStale := found && (existing.LibraryID == nil || *existing.LibraryID != lib.ID)
		pathChanged := found && existing.FilePath != canonical
		unchanged := found && !libStale && !pathChanged &&
			existing.SizeBytes == st.Size() && existing.ModTime.Equal(st.ModTime()) &&
			existing.ParseVersion == ParserVersion &&
			len(existing.SidecarPaths) == sc.sidecarCount(path)+len(CachedSidecarPaths(sc.subtitleDir, existing))
		// Ebooks are never probed, so they must not wait for a first probe:
		// that rebuilt every coverless ebook on every scan.
		wantsFirstProbe := unchanged && probeWorthy(format) && sc.thumbFn != nil &&
			existing.PosterPath == "" && existing.TrackProbeUpdatedAt == nil
		wantsOptimizationProbe := unchanged && existing.Kind == api.KindAudiobook && format == api.FormatM4B &&
			((len(existing.ProbedAudioCodecs) > 0 && len(existing.ProbedAudioChannels) == 0) || !existing.ProbedCoverKnown)
		// A book whose container tags were never read (tag reading postdates its
		// first probe) is re-probed exactly once, so the credit can be recovered
		// from the file itself. ProbedTagsRead makes this a one-shot rather than
		// a standing condition, which would otherwise re-probe every untagged
		// book on every scan forever.
		wantsTagProbe := unchanged && existing.Kind == api.KindAudiobook && !existing.ProbedTagsRead
		wantsPosterRefresh := unchanged && existing.PosterPath != "" && !posterFileExists(existing.PosterPath)
		newLocalArt := false
		if unchanged && !wantsFirstProbe && existing.PosterPath == "" {
			b := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
			if sc.firstExisting(filepath.Dir(path), filepath.Dir(filepath.Dir(path)), artworkPosterNames, b) != "" {
				newLocalArt = true
			}
			// Orphaned thumbnail: the generated file survives while the item
			// reference was lost. Rebuild reattaches it in buildItem (no
			// re-probe: TrackProbeUpdatedAt carries over).
			if !newLocalArt && sc.thumbExists(id) {
				newLocalArt = true
			}
		}
		if unchanged && !wantsFirstProbe && !wantsOptimizationProbe && !wantsTagProbe &&
			!wantsPosterRefresh && !newLocalArt {
			res.Skipped++
			return nil
		}

		item := sc.buildItem(canonical, id, st, format, libID, lib.Kind)
		item.StableKey = stableKey
		item.SourceRelativePath = relativePath
		sc.store.Upsert(item)
		moved.add(item)
		// Skip ffprobe for formats it can't meaningfully report on (ebooks,
		// text). Video/audio still probe for tracks + thumbnails.
		if probeWorthy(format) {
			*pending = append(*pending, probeJob{ItemID: id, Path: canonical, Size: st.Size(), Mod: st.ModTime()})
		}
		if found {
			res.Updated++
		} else {
			res.Added++
		}
		return nil
	})
	if err == filepath.SkipDir {
		err = nil
	}
	return res, err
}

// probeWorthy reports whether ffprobe can extract useful metadata for the
// format. Ebooks (and unknown types) are registered in the catalog but never
// queued for probing — ffprobe fails on them and thumbnails don't apply.
func probeWorthy(f api.MediaFormat) bool {
	switch f {
	case api.FormatEPUB, api.FormatPDF, api.FormatUnknown:
		return false
	}
	return true
}

// inferKind resolves the item kind: audiobook/ebook by extension, else the
// configured library kind ("all" falls back to episode detection + movie).
func inferKind(path string, format api.MediaFormat, libKind string) api.MediaKind {
	switch format {
	case api.FormatM4B, api.FormatMP3, api.FormatM4A:
		return api.KindAudiobook
	case api.FormatEPUB, api.FormatPDF:
		return api.KindEbook
	case api.FormatMP4, api.FormatMOV, api.FormatMKV, api.FormatAVI, api.FormatWEBM,
		api.FormatM4V, api.FormatTS, api.FormatMPG, api.FormatMPEG, api.FormatM2TS:
		// Stray video inside an ebook library must not masquerade as a
		// book; everywhere else normal kind resolution applies.
		if libKind == string(api.KindEbook) {
			return api.KindMovie
		}
	}
	switch libKind {
	case string(api.KindTVShow):
		return api.KindTVShow
	case string(api.KindDocumentary):
		return api.KindDocumentary
	case string(api.KindAudiobook):
		return api.KindAudiobook
	case string(api.KindEbook):
		return api.KindEbook
	case string(api.KindAll):
		if looksEpisodic(filepath.Base(path)) {
			return api.KindTVShow
		}
		return api.KindMovie
	default:
		return api.KindMovie
	}
}

// looksEpisodic reports whether a filename carries SxxEyy / NxNN codes.
func looksEpisodic(base string) bool {
	name := strings.TrimSuffix(base, filepath.Ext(base))
	name = cleanMediaTitle(name)
	for _, re := range []*regexp.Regexp{reTVEpisodeShow, reTVBare, reTVCross} {
		if re.MatchString(name) {
			return true
		}
	}
	return false
}

// buildItem parses one discovered file into a full catalog Item.
func (sc *Scanner) buildItem(path, id string, st os.FileInfo, format api.MediaFormat, libraryID, libKind string) *Item {
	kind := inferKind(path, format, libKind)
	parsed := ParseFilename(path, string(kind))

	item := &Item{
		MediaItem: api.MediaItem{
			ID:               id,
			Title:            parsed.Title,
			Subtitle:         parsed.Subtitle,
			Kind:             kind,
			Year:             parsed.Year,
			DurationSeconds:  0,
			Format:           format,
			LibraryID:        &libraryID,
			Tags:             []string{},
			Summary:          "",
			ShowTitle:        nil,
			MetadataIDSource: nil,
			MetadataID:       nil,
			Edition:          nil,
			SplitPart:        nil,
		},
		FilePath:  path,
		SizeBytes: st.Size(),
		ModTime:   st.ModTime(),
	}
	if parsed.ShowTitle != "" {
		s := parsed.ShowTitle
		item.ShowTitle = &s
	}
	if parsed.Season != nil {
		item.SeasonNumber = intPtr(*parsed.Season)
	}
	if parsed.Episode != nil {
		item.EpisodeNumber = intPtr(*parsed.Episode)
	}
	if parsed.MetadataIDSource != "" {
		s := parsed.MetadataIDSource
		item.MetadataIDSource = &s
	}
	if parsed.MetadataID != "" {
		s := parsed.MetadataID
		item.MetadataID = &s
	}
	if parsed.Edition != "" {
		s := parsed.Edition
		item.Edition = &s
	}
	if parsed.SplitPart != "" {
		s := parsed.SplitPart
		item.SplitPart = &s
	}
	if parsed.Author != "" {
		a := parsed.Author
		item.Author = &a
	}
	if parsed.Series != "" {
		item.Series = parsed.Series
	}
	item.SeriesPosition = parsed.SeriesPosition
	// A book whose parser only found the author in the legacy Series slot
	// still needs it on the dedicated field.
	if item.Author == nil && parsed.Series != "" {
		a := parsed.Series
		item.Author = &a
	}
	item.SeriesNumber = parsed.SeriesNumber

	item.SidecarPaths = append(sc.findSidecars(path), CachedSidecarPaths(sc.subtitleDir, item)...)
	item.ParseVersion = ParserVersion

	// Artwork discovery.
	base := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
	parent := filepath.Dir(filepath.Dir(path))
	if p := sc.firstExisting(filepath.Dir(path), parent, artworkPosterNames, base); p != "" {
		item.PosterPath = p
		u := "/artwork/poster/" + id
		item.PosterURL = &u
		item.PosterSource = "local"
	}
	if b := sc.firstExisting(filepath.Dir(path), parent, artworkBackdropNames, base); b != "" {
		item.BackdropPath = b
		u := "/artwork/backdrop/" + id
		item.BackdropURL = &u
	}
	// Orphan reattach: a generated thumbnail whose reference was lost (e.g.
	// dropped by an older rebuild) still lives at <thumbDir>/<id>.jpg.
	if item.PosterPath == "" && sc.thumbExists(id) {
		item.PosterPath = filepath.Join(sc.thumbDir, id+".jpg")
		u := "/artwork/poster/" + id
		item.PosterURL = &u
		item.PosterSource = "thumbnail"
	}

	// Preserve progress already recorded for this item (rescan safety).
	if prev, ok := sc.store.ProgressFor(id); ok {
		item.ProgressSeconds = prev.Seconds
	}
	// Preserve enrichment- and probe-carried state across rebuilds (parser
	// version bumps, library reassignment): these are not parse outputs and
	// would otherwise vanish until the next probe/enrich pass.
	if prev, ok := sc.store.Get(id); ok {
		item.Summary = prev.Summary
		item.Tags = prev.Tags
		if item.SeriesPosition == "" {
			item.SeriesPosition = prev.SeriesPosition
		}
		// Only let a prior catalog entry win when it actually carries a
		// value. Overwriting unconditionally with a nil pointer erased the
		// parser-derived author on every rebuild, so no book ever surfaced
		// an author even with a correct Author/Book/Book.m4b layout.
		// Only let a prior catalog entry win when it actually carries a
		// value. Overwriting unconditionally with a nil pointer erased the
		// parser-derived author on every rebuild, so no book ever surfaced
		// an author even with a correct Author/Book/Book.m4b layout. Upstream
		// took the other half of this decision -- never clobber a value the
		// probe just set -- which is right for provider data but wrong for a
		// tag read correcting its own earlier output, so both are honoured.
		if prev.Author != nil && *prev.Author != "" {
			item.Author = prev.Author
			// Provenance must survive the rebuild, or a tag-derived credit would
			// look layout- or provider-supplied and become uncorrectable.
			item.AuthorFromTags = prev.AuthorFromTags
		}
		if prev.Narrator != nil && *prev.Narrator != "" {
			item.Narrator = prev.Narrator
			// Provenance must survive the rebuild, or a tag-derived value would
			// look provider-supplied and become uncorrectable.
			item.NarratorFromTags = prev.NarratorFromTags
		}
		item.ProbedWidth = prev.ProbedWidth
		item.ProbedHeight = prev.ProbedHeight
		item.ProbedCodec = prev.ProbedCodec
		if len(item.ProbedAudioCodecs) == 0 {
			item.ProbedAudioCodecs = append([]string(nil), prev.ProbedAudioCodecs...)
		}
		if len(item.ProbedAudioChannels) == 0 {
			item.ProbedAudioChannels = append([]int(nil), prev.ProbedAudioChannels...)
		}
		if len(item.ProbedAudioBitrates) == 0 {
			item.ProbedAudioBitrates = append([]int(nil), prev.ProbedAudioBitrates...)
		}
		if item.ProbedVideoStreams == 0 {
			item.ProbedVideoStreams = prev.ProbedVideoStreams
		}
		if !item.ProbedHasCover {
			item.ProbedHasCover = prev.ProbedHasCover
		}
		if !item.ProbedCoverKnown {
			item.ProbedCoverKnown = prev.ProbedCoverKnown
		}
		if item.TrackProbeUpdatedAt == nil {
			item.ProbedUnsupportedStreams = prev.ProbedUnsupportedStreams
		}
		item.ProbedBitrate = prev.ProbedBitrate
		item.TrackProbeUpdatedAt = prev.TrackProbeUpdatedAt
		if item.DurationSeconds == 0 {
			item.DurationSeconds = prev.DurationSeconds
		}
		// Keep provider artwork when local discovery came up empty. Thumbnails
		// included: the generated file survives rebuilds even when the reference
		// was dropped (see orphan reattach below).
		if posterFileExists(prev.PosterPath) && (item.PosterPath == "" ||
			(item.PosterSource == "thumbnail" && prev.PosterSource != "thumbnail")) {
			item.PosterPath = prev.PosterPath
			item.PosterURL = prev.PosterURL
			item.PosterSource = prev.PosterSource
		}
		if item.BackdropPath == "" && prev.BackdropPath != "" {
			item.BackdropPath = prev.BackdropPath
			item.BackdropURL = prev.BackdropURL
		}
	}
	return item
}

// SidecarTracks builds the sidecar:N track list for an item, mirroring
// SonderHTTPServer.sidecarSubtitleTracks: labels are the subtitle filename
// minus extension, language codes are nil, URLs point at /subtitles/{id}/{n}.
func SidecarTracks(item *Item) []api.PlaybackTrack {
	out := make([]api.PlaybackTrack, 0, len(item.SidecarPaths))
	for i, sp := range item.SidecarPaths {
		bn := filepath.Base(sp)
		label := strings.TrimSuffix(bn, filepath.Ext(bn))
		u := "/subtitles/" + item.ID + "/" + strconv.Itoa(i)
		out = append(out, api.PlaybackTrack{
			ID:    "sidecar:" + strconv.Itoa(i),
			Label: label,
			Kind:  api.TrackSidecar,
			URL:   &u,
		})
	}
	return out
}

// MergedSubtitleTracks returns embedded then sidecar tracks in the order the
// Swift server composes them for playback sessions.
func MergedSubtitleTracks(item *Item) []api.PlaybackTrack {
	return append(append([]api.PlaybackTrack(nil), item.EmbeddedSubtitleTracks...), SidecarTracks(item)...)
}

// dirListing is one directory's contents as seen during a scan.
type dirListing struct {
	path    string
	entries []os.DirEntry
	// files maps lowercased names of non-directories to their actual names.
	// It is built on the first artwork lookup.
	files map[string]string
}

func (l *dirListing) filesByLowerName() map[string]string {
	if l.files == nil {
		l.files = make(map[string]string, len(l.entries))
		for _, e := range l.entries {
			if !e.IsDir() {
				l.files[strings.ToLower(e.Name())] = e.Name()
			}
		}
	}
	return l.files
}

// memoizeListings turns listing reuse on or off, dropping what is held.
func (sc *Scanner) memoizeListings(on bool) {
	sc.dirlistMu.Lock()
	defer sc.dirlistMu.Unlock()
	sc.dirlistOn = on
	sc.dirlistings = [2]*dirListing{}
}

// listDir returns the contents of dir, or nil when it cannot be read. During a
// scan the two most recently used listings are reused; failures never are.
func (sc *Scanner) listDir(dir string) *dirListing {
	sc.dirlistMu.Lock()
	defer sc.dirlistMu.Unlock()
	recent := &sc.dirlistings
	if recent[0] != nil && recent[0].path == dir {
		return recent[0]
	}
	if recent[1] != nil && recent[1].path == dir {
		recent[0], recent[1] = recent[1], recent[0]
		return recent[0]
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	l := &dirListing{path: dir, entries: entries}
	if sc.dirlistOn {
		recent[0], recent[1] = l, recent[0]
	}
	return l
}

// findSidecars lists subtitle files adjacent to media whose base name has the
// media's base name as a prefix (Swift SonderMediaParser.localAssets rule).
func (sc *Scanner) findSidecars(mediaPath string) []string {
	folder := filepath.Dir(mediaPath)
	base := strings.TrimSuffix(filepath.Base(mediaPath), filepath.Ext(mediaPath))
	listing := sc.listDir(folder)
	if listing == nil {
		return nil
	}
	var out []string
	for _, e := range listing.entries {
		if isSubtitleSidecar(e, base) {
			out = append(out, filepath.Join(folder, e.Name()))
		}
	}
	sort.Strings(out)
	return out
}

// sidecarCount is len(findSidecars(path)) without building the paths.
func (sc *Scanner) sidecarCount(mediaPath string) int {
	listing := sc.listDir(filepath.Dir(mediaPath))
	if listing == nil {
		return 0
	}
	base := strings.TrimSuffix(filepath.Base(mediaPath), filepath.Ext(mediaPath))
	n := 0
	for _, e := range listing.entries {
		if isSubtitleSidecar(e, base) {
			n++
		}
	}
	return n
}

// isSubtitleSidecar reports whether a directory entry is a subtitle file
// belonging to the media with the given base name (no extension).
func isSubtitleSidecar(e os.DirEntry, base string) bool {
	if e.IsDir() {
		return false
	}
	en := e.Name()
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(en), "."))
	if !subtitleExts[ext] {
		return false
	}
	bn := strings.TrimSuffix(en, filepath.Ext(en))
	return strings.HasPrefix(bn, base)
}

// firstExisting finds the first present artwork file in folder or parent.
// Exact-case probes run first; if none hit, a case-insensitive listing
// fallback catches Cover.jpg / Poster.PNG style names on case-sensitive
// mounts (ext4 NFS shares) without hurting case-correct folders.
func (sc *Scanner) firstExisting(folder, parent string, names []string, base string) string {
	candidates := append([]string{}, names...)
	candidates = append(candidates,
		base+".jpg", base+".png",
		base+"-poster.jpg", base+"-poster.png",
	)
	for _, dir := range []string{folder, parent} {
		var files map[string]string
		listing := sc.listDir(dir)
		if listing != nil {
			files = listing.filesByLowerName()
		}
		for _, n := range candidates {
			// Only stat names the listing holds in some casing. Non-ASCII names
			// are always tried: a filesystem may match them under a different
			// Unicode normalization than the one it lists.
			if listing != nil && isASCII(n) {
				if _, listed := files[strings.ToLower(n)]; !listed {
					continue
				}
			}
			p := filepath.Join(dir, n)
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				return p
			}
		}
		// Exhaust the title's own folder (including case variants on NFS)
		// before falling back to shared parent artwork.
		for _, n := range candidates {
			if actual, ok := files[strings.ToLower(n)]; ok {
				return filepath.Join(dir, actual)
			}
		}
	}
	return ""
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] > unicode.MaxASCII {
			return false
		}
	}
	return true
}
