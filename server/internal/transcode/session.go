// Package transcode runs ffmpeg as a sidecar producing fragmented MP4 on
// stdout, with a session registry that reuses warm sessions for nearby seeks
// and kills processes when clients disconnect.
package transcode

import (
	"context"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"tm-sonder/server/internal/library"
)

const (
	// SeekWindow is how far a new request may be from a running session's
	// position and still attach instead of respawning ffmpeg.
	SeekWindow = 30 * time.Second

	// KillGrace bounds how long Wait waits for the pipe to drain after cancel.
	KillGrace = time.Second

	chunkSize = 64 << 10
)

// SessionIdleTTL is how long a session with zero attached readers keeps
// running before it is reaped. Every Attach starts its own encoder, so nothing
// can rejoin an abandoned one: waiting only burns CPU, reads the media mount
// and holds one of the MaxConcurrent slots the next movie needs. It is a var
// so tests can change it.
var SessionIdleTTL time.Duration

type Mode string

const (
	ModeAuto   Mode = "auto"
	ModeRemux  Mode = "remux"
	ModeEncode Mode = "encode"
)

// Config carries the ffmpeg settings from server config.
type Config struct {
	FFmpegPath    string
	HWAccel       string // videotoolbox|none|vaapi|qsv
	Preset        string
	MaxConcurrent int
}

// Request describes one transcoded stream.
type Request struct {
	Path          string
	Mode          Mode
	StartSeconds  float64
	BurnSubtitleN int // embedded-subtitle:N for burn-in; -1 disables
	AudioTrackN   int // embedded-audio:N to map; -1 selects the first audio track
	// CopyAudio is true only when the mapped audio codec can be copied into
	// fragmented MP4. Remux mode still copies the video but re-encodes audio
	// to AAC when the source codec (DTS, TrueHD, FLAC, ...) is not playable.
	CopyAudio bool
	// Viewer identifies who is watching, so a seek replaces only their stream.
	Viewer string
}

func (r Request) key() string {
	return fmt.Sprintf("%s|%s|%s|%d|%d|%t", r.Viewer, r.Path, r.Mode, r.BurnSubtitleN, r.AudioTrackN, r.CopyAudio)
}

// mp4SafeAudio lists audio codecs that can be copied into fragmented MP4 and
// played by AVPlayer. Anything else (DTS, TrueHD, FLAC, Vorbis, PCM...) must be
// re-encoded to AAC even when the video stream is remuxed.
var mp4SafeAudio = map[string]bool{
	"aac": true, "mp3": true, "ac3": true, "eac3": true, "alac": true,
}

// Session is one live ffmpeg process feeding zero or more attached readers.
type Session struct {
	req        Request
	start      time.Time // wall clock when spawned
	posSeconds float64   // media position at spawn

	cancel context.CancelFunc

	mu      sync.Mutex
	readers map[*reader]struct{}
	idle    *time.Timer
	done    chan struct{}
	dead    bool
	ready   chan struct{} // distributor waits until the initial reader is attached
}

type reader struct {
	sess *Session
	ch   chan []byte
	done chan struct{}
	pend []byte // bytes left from last chunk; owned by single Read caller
	once sync.Once
}

func (r *reader) Read(p []byte) (int, error) {
	if len(r.pend) > 0 {
		n := copy(p, r.pend)
		r.pend = r.pend[n:]
		return n, nil
	}
	var b []byte
	// Drain queued output before reporting EOF after ffmpeg finishes.
	select {
	case b = <-r.ch:
	default:
		select {
		case b = <-r.ch:
		case <-r.done:
			return 0, io.EOF
		}
	}
	n := copy(p, b)
	if n < len(b) {
		r.pend = b[n:]
	}
	return n, nil
}

func (r *reader) Close() error {
	r.sess.closeReader(r)
	return nil
}

func (s *Session) closeReader(r *reader) {
	r.once.Do(func() {
		// Wake a blocked distributor before taking the session lock.
		close(r.done)
		s.mu.Lock()
		delete(s.readers, r)
		s.maybeScheduleIdleLocked()
		s.mu.Unlock()
	})
}

// stopIdle cancels a pending idle-reap timer, if any.
func (s *Session) stopIdle() {
	s.mu.Lock()
	if s.idle != nil {
		s.idle.Stop()
		s.idle = nil
	}
	s.mu.Unlock()
}

// maybeScheduleIdleLocked arms the idle reaper once the last reader detaches,
// so a disconnected client cannot leave ffmpeg running to the end of the file.
// Caller must hold s.mu.
func (s *Session) maybeScheduleIdleLocked() {
	select {
	case <-s.done:
		return
	default:
	}
	if len(s.readers) > 0 {
		return
	}
	if s.idle != nil {
		s.idle.Stop()
	}
	s.idle = time.AfterFunc(SessionIdleTTL, func() {
		s.mu.Lock()
		stillIdle := len(s.readers) == 0
		s.mu.Unlock()
		if stillIdle {
			s.stop()
		}
	})
}

// drainReaders closes every attached reader, signalling EOF. Called when the
// ffmpeg process ends.
func (s *Session) drainReaders() {
	s.mu.Lock()
	rs := make([]*reader, 0, len(s.readers))
	for r := range s.readers {
		rs = append(rs, r)
		delete(s.readers, r)
	}
	s.mu.Unlock()
	for _, r := range rs {
		r.once.Do(func() { close(r.done) })
	}
}

// Manager owns the registry and concurrency semaphore.
type Manager struct {
	cfg Config

	mu        sync.Mutex
	sessions  map[string]*Session
	sem       chan struct{}
	hls       sync.Map
	hlsStart  sync.Mutex
	vod       sync.Map
	vodMu     sync.Mutex
	vodSerial chan struct{}
}

func NewManager(cfg Config) *Manager {
	if cfg.MaxConcurrent < 1 {
		cfg.MaxConcurrent = 2
	}
	if cfg.Preset == "" {
		cfg.Preset = "veryfast"
	}
	if cfg.HWAccel == "" {
		// Mirror config.DefaultHWAccel: VideoToolbox is macOS-only, and asking
		// ffmpeg for h264_videotoolbox on Linux fails every encode.
		if runtime.GOOS == "darwin" {
			cfg.HWAccel = "videotoolbox"
		} else {
			cfg.HWAccel = "none"
		}
	}
	return &Manager{
		cfg:       cfg,
		sessions:  make(map[string]*Session),
		sem:       make(chan struct{}, cfg.MaxConcurrent),
		vodSerial: make(chan struct{}, 1),
	}
}

// stopWait bounds how long StopAll waits for encoders that were told to stop.
const stopWait = 3 * time.Second

// StopAll terminates every running ffmpeg (shutdown path). It waits for them:
// cancelling only asks a goroutine to kill the process, so returning at once
// lets the server exit first and leave an encoder running with its files.
func (m *Manager) StopAll() {
	var stopping []<-chan struct{}
	m.hls.Range(func(_, value any) bool {
		s := value.(*HLSSession)
		s.cancel()
		stopping = append(stopping, s.done)
		return true
	})
	m.vod.Range(func(_, value any) bool {
		a := value.(*VODAsset)
		a.cancel()
		if a.done != nil {
			stopping = append(stopping, a.done)
		}
		return true
	})
	m.mu.Lock()
	ss := make([]*Session, 0, len(m.sessions))
	for _, s := range m.sessions {
		ss = append(ss, s)
	}
	m.mu.Unlock()
	for _, s := range ss {
		s.stop()
	}
	deadline := time.After(stopWait)
	for _, done := range stopping {
		select {
		case <-done:
		case <-deadline:
			return
		}
	}
	m.hls.Range(func(id, value any) bool {
		s := value.(*HLSSession)
		select {
		case <-s.done:
			m.hls.Delete(id)
			os.RemoveAll(s.dir)
		default: // started after the stop; its own reaper owns it
		}
		return true
	})
}

// sessionCount reports live registered sessions (test/introspection aid).
func (m *Manager) sessionCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.sessions)
}

// Attach starts a complete fragmented MP4 stream for each request. Joining a
// running stdout stream loses initialization atoms and may begin inside mdat.
// A viewer who seeks replaces their own stream; other viewers keep theirs.
func (m *Manager) Attach(ctx context.Context, viewer string, item *library.Item, mode Mode, startSeconds float64, burnSub, audioTrack int) (io.ReadCloser, func(), error) {
	if mode == ModeAuto {
		mode = m.pickMode(item)
	}
	if audioTrack < 0 {
		audioTrack = 0
	}
	req := Request{
		Path: item.FilePath, Mode: mode, StartSeconds: startSeconds,
		BurnSubtitleN: burnSub, AudioTrackN: audioTrack,
		CopyAudio: audioCopyable(item, audioTrack), Viewer: viewer,
	}

	m.mu.Lock()
	s, exists := m.sessions[req.key()]
	delete(m.sessions, req.key())
	m.mu.Unlock()

	// Stop outside the registry lock: stop() waits for the distributor
	// goroutine, which itself needs m.mu to unregister.
	if exists && !s.isDead() {
		s.stop()
	}

	s, err := m.spawn(ctx, req)
	if err != nil {
		return nil, nil, err
	}
	r := s.attach()
	close(s.ready)
	go watchContext(ctx, s, r)

	cleanup := func() {
		s.closeReader(r)
	}
	return r, cleanup, nil
}

// watchContext detaches the reader when the client context ends (disconnect or
// handler return). Once the last reader is gone the session is reaped after
// SessionIdleTTL, so no ffmpeg process outlives its clients.
func watchContext(ctx context.Context, s *Session, r *reader) {
	select {
	case <-ctx.Done():
		s.closeReader(r)
	case <-s.done:
	}
}

// pickMode implements the remux-first fast path using the probed video codec.
// Audio compatibility is applied separately via Request.CopyAudio.
func (m *Manager) pickMode(item *library.Item) Mode {
	if item.ProbedCodec != nil {
		switch *item.ProbedCodec {
		case "h264", "avc1":
			return ModeRemux
		}
	}
	return ModeEncode
}

// audioCopyable reports whether the selected audio stream can be copied into
// MP4. When the track index is unknown or no codec information was probed it
// returns false, so remux always falls back to a safe AAC re-encode.
func audioCopyable(item *library.Item, trackN int) bool {
	codecs := item.ProbedAudioCodecs
	if len(codecs) == 0 {
		return false
	}
	if trackN < 0 || trackN >= len(codecs) {
		for _, c := range codecs {
			if !mp4SafeAudio[strings.ToLower(c)] {
				return false
			}
		}
		return true
	}
	return mp4SafeAudio[strings.ToLower(codecs[trackN])]
}

func absDiff(a, b float64) float64 {
	if a > b {
		return a - b
	}
	return b - a
}

func (s *Session) attach() *reader {
	r := &reader{sess: s, ch: make(chan []byte, 32), done: make(chan struct{})}
	s.mu.Lock()
	if s.idle != nil {
		s.idle.Stop()
		s.idle = nil
	}
	s.readers[r] = struct{}{}
	s.mu.Unlock()
	return r
}

func (s *Session) isDead() bool {
	select {
	case <-s.done:
		return true
	default:
		return false
	}
}

func (s *Session) stop() {
	s.mu.Lock()
	if s.dead {
		s.mu.Unlock()
		return
	}
	s.dead = true
	s.cancel()
	s.mu.Unlock()
	<-s.done
}

// spawn starts ffmpeg with stdout piped and a distributor goroutine. The
// caller's context bounds the wait for a free concurrency slot; the process
// itself is owned by the session.
func (m *Manager) spawn(reqCtx context.Context, req Request) (*Session, error) {
	select {
	case m.sem <- struct{}{}: // bounded by MaxConcurrent
	case <-reqCtx.Done():
		return nil, reqCtx.Err()
	}

	ctx, cancel := context.WithCancel(context.Background())
	cmd, stdout, err := startEncoder(ctx, req, m.cfg)
	if err != nil {
		cancel()
		<-m.sem
		return nil, err
	}

	s := &Session{
		req:        req,
		start:      time.Now(),
		posSeconds: req.StartSeconds,
		cancel:     cancel,
		readers:    make(map[*reader]struct{}),
		done:       make(chan struct{}),
		ready:      make(chan struct{}),
	}

	go func() {
		defer func() {
			s.stopIdle()
			s.drainReaders()
			close(s.done)
			cmd.Wait()
			<-m.sem
			m.mu.Lock()
			if cur, ok := m.sessions[req.key()]; ok && cur == s {
				delete(m.sessions, req.key())
			}
			m.mu.Unlock()
		}()
		select {
		case <-s.ready:
		case <-ctx.Done():
			return
		}
		buf := make([]byte, chunkSize)
		produced := false
		for {
			n, err := stdout.Read(buf)
			if n > 0 {
				produced = true
				s.mu.Lock()
				rs := make([]*reader, 0, len(s.readers))
				for r := range s.readers {
					rs = append(rs, r)
				}
				s.mu.Unlock()
				chunk := append([]byte(nil), buf[:n]...)
				for _, r := range rs {
					select {
					case r.ch <- chunk:
					case <-r.done:
					case <-ctx.Done():
						return
					}
				}
			}
			if err != nil {
				if produced || ctx.Err() != nil || req.Mode != ModeEncode || m.cfg.HWAccel == "none" {
					return
				}
				// The hardware encoder gave up before writing anything: no
				// device, or a source it cannot handle. The viewer has not
				// received a byte yet, so software can take over.
				log.Printf("transcode: %s encoder failed (%v); using software", m.cfg.HWAccel, cmd.Wait())
				software := m.cfg
				software.HWAccel = "none"
				next, out, err := startEncoder(ctx, req, software)
				if err != nil {
					log.Print(err)
					return
				}
				cmd, stdout, produced = next, out, true
			}
		}
	}()

	m.mu.Lock()
	m.sessions[req.key()] = s
	m.mu.Unlock()
	return s, nil
}

// startEncoder launches ffmpeg for req with its output on the returned pipe.
func startEncoder(ctx context.Context, req Request, cfg Config) (*exec.Cmd, io.ReadCloser, error) {
	cmd := exec.CommandContext(ctx, cfg.FFmpegPath, buildArgs(req, cfg)...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		// Setpgid makes the child its own group leader; kill the whole group
		// so ffmpeg cannot orphan helpers.
		syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		return syscall.ECANCELED
	}
	cmd.WaitDelay = KillGrace

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, nil, fmt.Errorf("transcode: stdout pipe: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return nil, nil, fmt.Errorf("transcode: start ffmpeg: %w", err)
	}
	return cmd, stdout, nil
}

// buildArgs assembles the ffmpeg command line: fragmented MP4 to stdout,
// remux or encode modes, HWAccel variants, optional subtitle burn-in.
func buildArgs(req Request, cfg Config) []string {
	// Honor the client's chosen audio track; "0:a:N?" keeps the stream
	// optional so a file with fewer tracks still transcodes.
	audioMap := "0:a:0?"
	if req.AudioTrackN > 0 {
		audioMap = fmt.Sprintf("0:a:%d?", req.AudioTrackN)
	}
	if req.BurnSubtitleN >= 0 && (cfg.HWAccel == "vaapi" || cfg.HWAccel == "qsv") {
		// Subtitles are drawn on software frames.
		cfg.HWAccel = "none"
	}
	args := []string{"-hide_banner", "-loglevel", "error"}
	if req.Mode == ModeEncode {
		// Decoder options belong to the input, so they must precede "-i".
		switch cfg.HWAccel {
		case "vaapi":
			args = append(args, "-init_hw_device", "vaapi=gpu", "-filter_hw_device", "gpu",
				"-hwaccel", "vaapi", "-hwaccel_device", "gpu", "-hwaccel_output_format", "vaapi")
		case "qsv":
			args = append(args, "-hwaccel", "qsv")
		}
	}
	args = append(args,
		"-ss", strconv.FormatFloat(req.StartSeconds, 'f', 3, 64),
		"-i", req.Path,
		"-map", "0:v:0",
		"-map", audioMap,
	)

	switch {
	case req.Mode == ModeRemux:
		if req.CopyAudio {
			args = append(args, "-c:v", "copy", "-c:a", "copy")
		} else {
			// Video is remuxed for free; audio is re-encoded because the
			// source codec cannot live in MP4 / play in AVPlayer.
			args = append(args, "-c:v", "copy", "-c:a", "aac", "-b:a", "192k")
		}
	case req.Mode == ModeEncode && cfg.HWAccel == "videotoolbox":
		args = append(args, "-c:v", "h264_videotoolbox", "-b:v", "4M")
		extra := []string{"-c:a", "aac", "-b:a", "192k"}
		args = append(args, extra...)
	case req.Mode == ModeEncode && cfg.HWAccel == "vaapi":
		// Frames arrive on the GPU, or in memory when the GPU cannot decode the
		// source. Either way the H.264 encoder needs them there as 8-bit nv12.
		args = append(args,
			"-vf", "format=nv12|p010|vaapi,hwupload,scale_vaapi=format=nv12",
			"-c:v", "h264_vaapi", "-b:v", "4M")
		args = append(args, "-c:a", "aac", "-b:a", "192k")
	case req.Mode == ModeEncode && cfg.HWAccel == "qsv":
		args = append(args,
			"-c:v", "h264_qsv", "-global_quality", "23")
		args = append(args, "-c:a", "aac", "-b:a", "192k")
	default: // software encode
		args = append(args,
			"-c:v", "libx264",
			"-preset", cfg.Preset,
			"-crf", "20",
			"-pix_fmt", "yuv420p",
			"-force_key_frames", "expr:gte(t,n_forced*2)")
		args = append(args, "-c:a", "aac", "-b:a", "192k")
	}

	if req.BurnSubtitleN >= 0 && req.Mode != ModeRemux {
		vf := fmt.Sprintf("subtitles='%s':si=%d", escapeFilterPath(req.Path), req.BurnSubtitleN)
		if idx := indexOfArg(args, "-vf"); idx >= 0 {
			args[idx+1] = args[idx+1] + "," + vf
		} else {
			args = append(args, "-vf", vf)
		}
	}

	args = append(args,
		"-movflags", "frag_keyframe+empty_moov",
		"-f", "mp4",
		"pipe:1")
	return args
}

func indexOfArg(args []string, name string) int {
	for i, a := range args {
		if a == name {
			return i
		}
	}
	return -1
}

// escapeFilterPath quotes a filesystem path for use inside an ffmpeg filter
// graph option value.
func escapeFilterPath(p string) string {
	r := strings.NewReplacer("\\", "\\\\", "'", "\\'", ":", "\\:", ",", "\\,", "[", "\\[", "]", "\\]")
	return r.Replace(p)
}
