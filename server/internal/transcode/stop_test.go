package transcode

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// busyEncoder keeps adding files next to its output until it is killed.
func busyEncoder(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "ffmpeg")
	script := `#!/bin/sh
for output do :; done
dir=${output%/*}
i=0
while :; do i=$((i+1)); echo x > "$dir/segment$i.ts"; done
`
	if err := os.WriteFile(path, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	return path
}

func waitForSegment(t *testing.T, dir string) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if _, err := os.Stat(filepath.Join(dir, "segment1.ts")); err == nil {
			return
		}
	}
	t.Fatal("encoder never started")
}

// Once StopAll returns the server exits, so nothing may still be writing.
func TestStopAllWaitsForEncodersAndRemovesTheirFiles(t *testing.T) {
	t.Run("live HLS", func(t *testing.T) {
		m := NewManager(Config{FFmpegPath: busyEncoder(t), HWAccel: "none", MaxConcurrent: 1})
		s, err := m.StartHLS(context.Background(), t.TempDir(), "movie", "", "", Request{Path: "/m.mkv", BurnSubtitleN: -1}, func() {})
		if err != nil {
			t.Fatal(err)
		}
		waitForSegment(t, s.dir)
		m.StopAll()
		if _, err := os.Stat(s.dir); !os.IsNotExist(err) {
			t.Fatalf("session files left behind after StopAll: %v", err)
		}
	})
	t.Run("prepared movie", func(t *testing.T) {
		m := NewManager(Config{FFmpegPath: busyEncoder(t), HWAccel: "none", MaxConcurrent: 1})
		a, err := m.PrepareVOD(t.TempDir(), "movie", "v1", Request{Path: "/m.mkv", BurnSubtitleN: -1}, 60, func() {})
		if err != nil {
			t.Fatal(err)
		}
		waitForSegment(t, a.dir)
		m.StopAll()
		if _, err := os.Stat(a.dir); !os.IsNotExist(err) {
			t.Fatalf("partial movie left behind after StopAll: %v", err)
		}
	})
}
