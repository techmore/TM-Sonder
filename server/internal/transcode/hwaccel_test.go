package transcode

import (
	"context"
	"io"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// ffmpeg checks option placement before it opens any device, so this holds on
// machines without a GPU.
func TestHardwareOptionsAreAcceptedByFFmpeg(t *testing.T) {
	item := makeFixture(t)
	for _, hw := range []string{"vaapi", "qsv"} {
		args := buildArgs(Request{Path: item.FilePath, Mode: ModeEncode, BurnSubtitleN: -1}, Config{HWAccel: hw})
		out, err := exec.Command(ffmpegPath(t), args...).CombinedOutput()
		if err != nil && strings.Contains(string(out), "cannot be applied") {
			t.Errorf("%s: ffmpeg rejects the command line: %.300s", hw, out)
		}
	}
}

func TestEncodeFallsBackToSoftwareWithoutAGPU(t *testing.T) {
	item := makeFixture(t)
	for _, hw := range []string{"vaapi", "qsv"} {
		t.Run(hw, func(t *testing.T) {
			m := NewManager(Config{FFmpegPath: ffmpegPath(t), HWAccel: hw, MaxConcurrent: 1})
			defer m.StopAll()
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			s, err := m.spawn(ctx, Request{Path: item.FilePath, Mode: ModeEncode, BurnSubtitleN: -1})
			if err != nil {
				t.Fatal(err)
			}
			r := s.attach()
			close(s.ready)
			defer r.Close()
			out, _ := io.ReadAll(r)
			if len(out) < 50<<10 || string(out[4:8]) != "ftyp" {
				t.Fatalf("viewer received %d bytes, want a playable stream", len(out))
			}
		})
	}
}

func TestBurnedSubtitlesAreDrawnWhenHardwareIsConfigured(t *testing.T) {
	args := buildArgs(Request{Path: "/m.mkv", Mode: ModeEncode, BurnSubtitleN: 1}, Config{HWAccel: "vaapi"})
	if !containsArg(args, "subtitles='/m.mkv':si=1") || !containsArg(args, "libx264") {
		t.Fatalf("subtitles missing: %v", args)
	}
}
