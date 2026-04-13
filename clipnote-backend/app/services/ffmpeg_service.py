"""
app/services/ffmpeg_service.py
──────────────────────────────────────────────────────────────────────────────
Subprocess wrapper for FFmpeg and FFprobe.

Design rules:
  - All operations work on LOCAL file paths.
    Workers download from S3, call this service, upload results.
  - Every public method accepts an optional `on_progress` callback:
        on_progress(pct: int, step: str) -> None
    Pass in reporter.update to hook live progress into Redis.
  - All errors surface as ProcessingError with enough context to debug.
  - FFmpeg progress is parsed from `-progress pipe:1` output, which writes
    key=value lines like "out_time_ms=4200000\n" continuously.
"""

from __future__ import annotations

import json
import subprocess
from typing import Any, Callable

from app.core.config import get_settings
from app.core.exceptions import ProcessingError

settings = get_settings()

ProgressCallback = Callable[[int, str], None]
_NOOP: ProgressCallback = lambda pct, step: None


def _run_simple(cmd: list[str], timeout: int | None = None) -> subprocess.CompletedProcess:
    timeout = timeout or settings.ffmpeg_timeout_seconds
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise ProcessingError(f"Command timed out after {timeout}s") from exc
    except FileNotFoundError as exc:
        raise ProcessingError(f"Binary not found: {exc}") from exc
    if result.returncode != 0:
        raise ProcessingError(
            f"Command failed (exit {result.returncode}).\n"
            f"cmd: {' '.join(cmd[:6])}...\n"
            f"stderr: {result.stderr[-3000:]}"
        )
    return result


def _run_with_progress(
    cmd: list[str],
    duration_seconds: float,
    on_progress: ProgressCallback,
    step: str,
    pct_start: int = 0,
    pct_end: int = 100,
    timeout: int | None = None,
) -> None:
    timeout = timeout or settings.ffmpeg_timeout_seconds
    pct_range = pct_end - pct_start
    progress_flags = ["-progress", "pipe:1", "-nostats"]
    augmented = cmd[:-1] + progress_flags + [cmd[-1]]

    try:
        proc = subprocess.Popen(augmented, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    except FileNotFoundError as exc:
        raise ProcessingError(f"FFmpeg binary not found: {exc}") from exc

    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            line = line.strip()
            if line.startswith("out_time_ms=") and duration_seconds > 0:
                try:
                    elapsed_ms = int(line.split("=", 1)[1])
                    frac = min(elapsed_ms / (duration_seconds * 1_000_000), 1.0)
                    on_progress(pct_start + int(frac * pct_range), step)
                except (ValueError, ZeroDivisionError):
                    pass
        proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        proc.kill()
        raise ProcessingError(f"FFmpeg timed out after {timeout}s")

    if proc.returncode != 0:
        stderr = proc.stderr.read() if proc.stderr else ""
        raise ProcessingError(
            f"FFmpeg failed (exit {proc.returncode}).\ncmd: {' '.join(cmd[:6])}...\nstderr: {stderr[-3000:]}"
        )
    on_progress(pct_end, step)


class FFmpegService:

    # ── 1. ffprobe metadata ───────────────────────────────────────────────────
    def probe(self, input_path: str) -> dict[str, Any]:
        """
        FFmpeg command:
            ffprobe -v quiet -print_format json -show_streams -show_format <input>
        """
        cmd = [
            settings.ffprobe_path, "-v", "quiet",
            "-print_format", "json", "-show_streams", "-show_format",
            input_path,
        ]
        result = _run_simple(cmd, timeout=30)
        try:
            return json.loads(result.stdout)
        except json.JSONDecodeError as exc:
            raise ProcessingError("ffprobe returned invalid JSON") from exc

    def extract_video_metadata(self, input_path: str) -> dict[str, Any]:
        raw = self.probe(input_path)
        streams = raw.get("streams", [])
        fmt = raw.get("format", {})
        video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
        audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
        duration = float(fmt.get("duration") or 0)
        width = int(video_stream.get("width", 0)) if video_stream else 0
        height = int(video_stream.get("height", 0)) if video_stream else 0
        fps = 0.0
        if video_stream:
            raw_fps = video_stream.get("avg_frame_rate", "0/1")
            try:
                num, den = raw_fps.split("/")
                fps = float(num) / float(den) if float(den) != 0 else 0.0
            except (ValueError, ZeroDivisionError):
                fps = 0.0
        return {
            "duration_seconds": round(duration, 3),
            "width": width, "height": height, "fps": round(fps, 3),
            "codec": video_stream.get("codec_name") if video_stream else None,
            "file_size": int(fmt.get("size") or 0),
            "has_audio": audio_stream is not None,
        }

    # ── 2. Thumbnail ──────────────────────────────────────────────────────────
    def generate_thumbnail(
        self, input_path: str, output_path: str,
        timestamp: float = 1.0, width: int = 640,
        on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        FFmpeg command:
            ffmpeg -ss <ts> -i <input> -vframes 1 -vf scale=640:-2 -q:v 3 -y <o>

        Flags:
          -ss before -i  fast seek (nearest keyframe, fine for thumbnails)
          -vframes 1     stop after one frame
          -vf scale=W:-2 width W, height auto-padded to even number
          -q:v 3         JPEG quality (1=best, 31=worst)
        """
        on_progress(10, "seeking to thumbnail frame")
        cmd = [
            settings.ffmpeg_path, "-ss", str(timestamp), "-i", input_path,
            "-vframes", "1", "-vf", f"scale={width}:-2", "-q:v", "3", "-y", output_path,
        ]
        _run_simple(cmd, timeout=60)
        on_progress(100, "thumbnail done")

    def generate_thumbnail_grid(
        self, input_path: str, output_path: str,
        duration_seconds: float, cols: int = 5, rows: int = 5,
        thumb_width: int = 160, on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        Sprite sheet for timeline scrubber.

        FFmpeg command:
            ffmpeg -i <input> -vf "fps=<N>,scale=160:-2,tile=5x5" -frames:v 1 -y <o>

        fps = (cols*rows) / duration  — one frame per interval
        tile=WxH                       — assemble into grid
        """
        on_progress(10, "calculating sprite intervals")
        n_frames = cols * rows
        frame_rate = n_frames / max(duration_seconds, 1)
        cmd = [
            settings.ffmpeg_path, "-i", input_path,
            "-vf", f"fps={frame_rate:.4f},scale={thumb_width}:-2,tile={cols}x{rows}",
            "-frames:v", "1", "-y", output_path,
        ]
        _run_simple(cmd, timeout=120)
        on_progress(100, "sprite sheet done")

    # ── 3. Proxy video ────────────────────────────────────────────────────────
    def generate_proxy(
        self, input_path: str, output_path: str,
        max_height: int = 720, duration_seconds: float = 0,
        on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        FFmpeg command:
            ffmpeg -i <input>
              -vf "scale=-2:720"
              -c:v libx264 -preset fast -crf 23
              -c:a aac -b:a 128k
              -movflags +faststart
              -progress pipe:1 -nostats -y <o>

        Flags:
          scale=-2:720   height 720, width auto (must be divisible by 2)
          preset fast    good speed/quality tradeoff
          crf 23         constant quality (18=near lossless, 28=smaller file)
          +faststart     moov atom at start → browser can stream immediately
        """
        on_progress(5, "starting proxy encode")
        cmd = [
            settings.ffmpeg_path, "-i", input_path,
            "-vf", f"scale=-2:{max_height}",
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-c:a", "aac", "-b:a", "128k",
            "-movflags", "+faststart", "-y", output_path,
        ]
        _run_with_progress(cmd, duration_seconds=duration_seconds, on_progress=on_progress,
                           step="encoding proxy", pct_start=5, pct_end=98)
        on_progress(100, "proxy done")

    # ── 4. Clip trimming ──────────────────────────────────────────────────────
    def trim_clip(
        self, input_path: str, output_path: str,
        start_time: float, end_time: float,
        duration_seconds: float = 0, re_encode: bool = False,
        on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        Stream-copy (default, fast, nearest-keyframe accuracy):
            ffmpeg -ss <start> -i <input> -t <dur>
              -c copy -avoid_negative_ts 1 -y <o>

        Re-encode (slow, frame-accurate, use for dataset exports):
            ffmpeg -i <input> -ss <start> -t <dur>
              -c:v libx264 -preset fast -crf 18
              -c:a aac -b:a 128k -movflags +faststart -y <o>

        Note: -ss before -i = fast seek; -ss after -i = slow accurate seek.
        Stream-copy uses fast seek (fine for annotation clips).
        Re-encode uses slow seek (-ss after -i) for frame accuracy.
        """
        duration = end_time - start_time
        on_progress(5, "trimming clip")
        if re_encode:
            cmd = [
                settings.ffmpeg_path, "-i", input_path,
                "-ss", str(start_time), "-t", str(duration),
                "-c:v", "libx264", "-preset", "fast", "-crf", "18",
                "-c:a", "aac", "-b:a", "128k",
                "-movflags", "+faststart", "-y", output_path,
            ]
            _run_with_progress(cmd, duration_seconds=duration_seconds or duration,
                               on_progress=on_progress, step="re-encoding clip",
                               pct_start=5, pct_end=98)
        else:
            cmd = [
                settings.ffmpeg_path,
                "-ss", str(start_time), "-i", input_path,
                "-t", str(duration),
                "-c", "copy", "-avoid_negative_ts", "1", "-y", output_path,
            ]
            _run_simple(cmd, timeout=120)
        on_progress(100, "clip done")

    # ── 5. Frame extraction ───────────────────────────────────────────────────
    def extract_frame(
        self, input_path: str, output_path: str,
        timestamp: float, on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        Fast seek + single PNG frame.

        FFmpeg command:
            ffmpeg -ss <ts> -i <input> -vframes 1 -f image2 -y <o>

        Fast seek (-ss before -i) is fine for annotation; use
        extract_frame_accurate() when exact pixel content matters.
        """
        on_progress(20, f"seeking to {timestamp:.3f}s")
        cmd = [
            settings.ffmpeg_path, "-ss", str(timestamp), "-i", input_path,
            "-vframes", "1", "-f", "image2", "-y", output_path,
        ]
        _run_simple(cmd, timeout=60)
        on_progress(100, "frame extracted")

    def extract_frame_accurate(
        self, input_path: str, output_path: str,
        timestamp: float, on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        Frame-accurate extraction (slow — decodes from start).

        FFmpeg command:
            ffmpeg -i <input> -ss <ts> -vframes 1 -f image2 -y <o>

        -ss after -i forces full decode. Much slower on long videos.
        Use only when the exact frame pixel content is required
        (e.g. ML dataset annotation where ground truth matters).
        """
        on_progress(10, "decoding to exact frame (slow seek)")
        cmd = [
            settings.ffmpeg_path, "-i", input_path,
            "-ss", str(timestamp), "-vframes", "1", "-f", "image2", "-y", output_path,
        ]
        _run_simple(cmd, timeout=120)
        on_progress(100, "frame extracted (accurate)")

    # ── 6. Burn annotations into video ────────────────────────────────────────
    def burn_annotations(
        self, input_path: str, overlay_image_path: str, output_path: str,
        duration_seconds: float = 0, on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        Composite an RGBA overlay PNG onto every video frame.

        FFmpeg command:
            ffmpeg -i <video> -i <overlay_rgba.png>
              -filter_complex "[0:v][1:v]overlay=0:0,format=yuv420p"
              -c:v libx264 -preset fast -crf 20
              -c:a copy
              -movflags +faststart
              -progress pipe:1 -nostats -y <o>

        Flags:
          overlay=0:0       top-left aligned; use (W-w)/2:(H-h)/2 to centre
          format=yuv420p    required for browser H.264 compatibility
          -c:a copy         pass audio through without re-encode
          crf 20            slightly better quality than proxy encode
        """
        on_progress(5, "compositing annotation overlay")
        cmd = [
            settings.ffmpeg_path,
            "-i", input_path, "-i", overlay_image_path,
            "-filter_complex", "[0:v][1:v]overlay=0:0,format=yuv420p",
            "-c:v", "libx264", "-preset", "fast", "-crf", "20",
            "-c:a", "copy", "-movflags", "+faststart", "-y", output_path,
        ]
        _run_with_progress(cmd, duration_seconds=duration_seconds, on_progress=on_progress,
                           step="burning in annotations", pct_start=5, pct_end=98)
        on_progress(100, "export done")

    def burn_blur_regions(
        self, input_path: str, output_path: str,
        blur_regions: list[dict], duration_seconds: float = 0,
        on_progress: ProgressCallback = _NOOP,
    ) -> None:
        """
        Blur specific rectangular regions across all frames (PII redaction).

        FFmpeg filter chain (N=2 regions example):
            [0:v]split[m0][b0raw];
            [b0raw]crop=300:200:100:80,avgblur=20,setpts=PTS[b0];
            [m0][b0]overlay=100:80[main0];
            [main0]split[m1][b1raw];
            [b1raw]crop=150:100:500:300,avgblur=20,setpts=PTS[b1];
            [m1][b1]overlay=500:300

        Flags:
          crop=W:H:X:Y    extract region
          avgblur=20       fast box blur approximating Gaussian (radius 20)
          setpts=PTS       preserve timestamps after crop
          overlay=X:Y      paste blurred region back in place
        """
        if not blur_regions:
            import shutil
            shutil.copy(input_path, output_path)
            on_progress(100, "no blur regions — copied")
            return

        on_progress(5, "building blur filter chain")
        filter_parts = []
        n = len(blur_regions)
        prev = "0:v"
        for i, r in enumerate(blur_regions):
            x = int(r["x"]); y = int(r["y"])
            w = int(r["width"]); h = int(r["height"])
            radius = int(r.get("blurRadius", 20))
            is_last = (i == n - 1)
            out = "" if is_last else f"[main{i}]"
            filter_parts.append(
                f"[{prev}]split[m{i}][b{i}r];"
                f"[b{i}r]crop={w}:{h}:{x}:{y},avgblur={radius},setpts=PTS[b{i}];"
                f"[m{i}][b{i}]overlay={x}:{y}{out}"
            )
            prev = f"main{i}"

        cmd = [
            settings.ffmpeg_path, "-i", input_path,
            "-filter_complex", ";".join(filter_parts),
            "-c:v", "libx264", "-preset", "fast", "-crf", "20",
            "-c:a", "copy", "-movflags", "+faststart", "-y", output_path,
        ]
        _run_with_progress(cmd, duration_seconds=duration_seconds, on_progress=on_progress,
                           step="blurring regions", pct_start=5, pct_end=98)
        on_progress(100, "blur export done")


ffmpeg_service = FFmpegService()
