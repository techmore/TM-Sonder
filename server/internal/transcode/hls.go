package transcode

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

// hlsStartBurst is how much media, in seconds, the encoder reads at full speed
// before it settles to real-time pacing. A player needs three two-second
// segments to start, so pacing from the first frame costs it about six seconds.
const hlsStartBurst = "10"

// HLSSession serves atomic TS segments to native HLS players. Shared encoder
// limits, input pacing, rolling segments and idle eviction bound resources.
type HLSSession struct {
	ID, ItemID, dir string
	owner           string
	generation      string
	cancel          context.CancelFunc
	done            chan struct{}
	mu              sync.Mutex
	touched         time.Time
}

func (m *Manager) StartHLS(ctx context.Context, root, itemID, owner, generation string, req Request, release func()) (*HLSSession, error) {
	m.hlsStart.Lock()
	defer m.hlsStart.Unlock()
	if err := ctx.Err(); err != nil {
		release()
		return nil, err
	}
	if len(owner) >= 20 && len(owner) <= 100 {
		var previous []*HLSSession
		var reusable *HLSSession
		m.hls.Range(func(_, value any) bool {
			old := value.(*HLSSession)
			if old.owner == owner {
				select {
				case <-old.done:
				default:
					if generation != "" && old.generation == generation && old.ItemID == itemID {
						reusable = old
						return true
					}
				}
				old.cancel()
				previous = append(previous, old)
			}
			return true
		})
		if reusable != nil {
			reusable.mu.Lock()
			reusable.touched = time.Now()
			reusable.mu.Unlock()
			release()
			return reusable, nil
		}
		for _, old := range previous {
			select {
			case <-old.done:
			case <-ctx.Done():
				release()
				return nil, ctx.Err()
			}
		}
	} else {
		owner = ""
	}
	select {
	case m.sem <- struct{}{}:
	case <-ctx.Done():
		release()
		return nil, ctx.Err()
	}
	fail := func(err error) (*HLSSession, error) { <-m.sem; release(); return nil, err }
	if err := os.MkdirAll(root, 0700); err != nil {
		return fail(err)
	}
	entries, _ := os.ReadDir(root)
	for _, entry := range entries {
		if !entry.IsDir() || len(entry.Name()) != 32 {
			continue
		}
		if _, active := m.hls.Load(entry.Name()); active {
			continue
		}
		if info, err := entry.Info(); err == nil && time.Since(info.ModTime()) > 5*time.Minute {
			os.RemoveAll(filepath.Join(root, entry.Name()))
		}
	}
	nonce := make([]byte, 16)
	if _, err := rand.Read(nonce); err != nil {
		return fail(err)
	}
	id := hex.EncodeToString(nonce)
	dir := filepath.Join(root, id)
	if err := os.Mkdir(dir, 0700); err != nil {
		return fail(err)
	}
	runCtx, cancel := context.WithCancel(context.Background())
	s := &HLSSession{ID: id, ItemID: itemID, dir: dir, owner: owner, generation: generation, cancel: cancel, done: make(chan struct{}), touched: time.Now()}
	req.Mode = ModeEncode
	req.CopyAudio = false
	cfg := m.cfg
	cfg.HWAccel = "none"
	args := buildArgs(req, cfg)
	args = args[:len(args)-5]
	if i := indexOfArg(args, "-vf"); i >= 0 {
		args[i+1] += ",scale=w=min(1280\\,iw):h=-2"
	} else {
		args = append(args, "-vf", "scale=w=min(1280\\,iw):h=-2")
	}
	input := indexOfArg(args, "-i")
	paced := append([]string{}, args[:input]...)
	paced = append(paced, "-readrate", "1", "-readrate_initial_burst", hlsStartBurst)
	args = append(paced, args[input:]...)
	args = append(args, "-maxrate", "4M", "-bufsize", "8M", "-ac", "2", "-f", "hls", "-hls_time", "2", "-hls_list_size", "90", "-hls_delete_threshold", "15", "-hls_flags", "delete_segments+independent_segments+temp_file", "-hls_segment_filename", filepath.Join(dir, "segment%06d.ts"), filepath.Join(dir, "index.m3u8"))
	cmd := hlsCommand(runCtx, m.cfg.FFmpegPath, args)
	if err := cmd.Start(); err != nil {
		cancel()
		os.RemoveAll(dir)
		return fail(err)
	}
	m.hls.Store(id, s)
	go func() {
		if err := cmd.Wait(); err != nil && runCtx.Err() == nil && dirEmpty(dir) {
			// Older ffmpeg builds reject the burst option before writing
			// anything. Run them paced from the start, as before.
			i := indexOfArg(args, "-readrate_initial_burst")
			plain := append(append([]string{}, args[:i]...), args[i+2:]...)
			_ = hlsCommand(runCtx, m.cfg.FFmpegPath, plain).Run()
		}
		close(s.done)
		<-m.sem
		release()
	}()
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for range ticker.C {
			s.mu.Lock()
			idle := time.Since(s.touched) > 90*time.Second
			s.mu.Unlock()
			if idle {
				cancel()
				<-s.done
				m.hls.Delete(id)
				os.RemoveAll(dir)
				return
			}
		}
	}()
	return s, nil
}

func hlsCommand(ctx context.Context, ffmpeg string, args []string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, ffmpeg, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = KillGrace
	cmd.Stderr = os.Stderr
	return cmd
}

func dirEmpty(dir string) bool {
	entries, err := os.ReadDir(dir)
	return err == nil && len(entries) == 0
}

func (m *Manager) HLS(id, itemID string) (*HLSSession, bool) {
	value, ok := m.hls.Load(id)
	if !ok {
		return nil, false
	}
	s := value.(*HLSSession)
	return s, s.ItemID == itemID
}

func (s *HLSSession) ReadAsset(ctx context.Context, name string) ([]byte, error) {
	if name != "index.m3u8" && !(strings.HasPrefix(name, "segment") && strings.HasSuffix(name, ".ts") && filepath.Base(name) == name && !strings.Contains(name, "..")) {
		return nil, os.ErrNotExist
	}
	s.mu.Lock()
	s.touched = time.Now()
	s.mu.Unlock()
	timeout := time.NewTimer(20 * time.Second)
	defer timeout.Stop()
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		data, err := os.ReadFile(filepath.Join(s.dir, name))
		if err == nil && (name != "index.m3u8" || strings.Count(string(data), "#EXTINF:") >= 3 || strings.Contains(string(data), "#EXT-X-ENDLIST")) {
			return data, nil
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-timeout.C:
			return nil, errors.New("HLS segment timed out")
		case <-s.done:
			if err == nil {
				return data, nil
			}
			return nil, errors.New("HLS encoder stopped")
		case <-ticker.C:
		}
	}
}
