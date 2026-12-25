package transcode

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// firstPlaylist starts live HLS for path and returns how long a player waits
// for a playlist it can start from.
func firstPlaylist(t *testing.T, ffmpeg, path string) time.Duration {
	t.Helper()
	m := NewManager(Config{FFmpegPath: ffmpeg, HWAccel: "none", MaxConcurrent: 1})
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	began := time.Now()
	s, err := m.StartHLS(ctx, t.TempDir(), "movie", "", "", Request{Path: path, BurnSubtitleN: -1}, func() {})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { s.cancel(); <-s.done }()
	data, err := s.ReadAsset(ctx, "index.m3u8")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), "segment000000.ts") {
		t.Fatalf("playlist has no first segment: %s", data)
	}
	return time.Since(began)
}

// The first three segments must not be paced to real time: they hold six
// seconds of video, which is how long the player would sit on a spinner.
func TestLiveHLSStartsFasterThanRealTime(t *testing.T) {
	item := makeFixture(t)
	if took := firstPlaylist(t, ffmpegPath(t), item.FilePath); took > 4*time.Second {
		t.Fatalf("playable playlist took %v for a 6s clip", took)
	}
}

func TestLiveHLSFallsBackWhenFFmpegLacksTheBurstOption(t *testing.T) {
	encoder := filepath.Join(t.TempDir(), "ffmpeg")
	script := `#!/bin/sh
for output do
  [ "$output" = -readrate_initial_burst ] && exit 1
done
dir=${output%/*}
printf 'segment' > "$dir/segment000000.ts"
printf '#EXTM3U\n#EXTINF:2,\nsegment000000.ts\n#EXT-X-ENDLIST\n' > "$output"
exec sleep 60
`
	if err := os.WriteFile(encoder, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	firstPlaylist(t, encoder, "/media/movie.mkv")
}
