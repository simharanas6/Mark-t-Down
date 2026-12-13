#!/usr/bin/env python3
"""
yt-dlp extraction worker for Mark't Down (`video_adapter`).
Extracts title, creator metadata, clean description, thumbnail PNG, and native
subtitles/captions. When no native captions exist, extracts a temporary audio
file inside `--work-dir` for `whisper_fallback`.
Outputs JSON on stdout; diagnostics go to stderr.
"""

import argparse
import glob
import io
import json
import os
import sys
from typing import Optional


def download_thumbnail_png(thumbnail_url: Optional[str], work_dir: str) -> Optional[str]:
    if not thumbnail_url or not thumbnail_url.startswith(("http://", "https://")):
        return None
    try:
        import httpx
        from PIL import Image

        with httpx.Client(timeout=12.0, follow_redirects=True) as client:
            resp = client.get(thumbnail_url)
            if resp.status_code != 200 or len(resp.content) < 500:
                return None
            out_path = os.path.join(work_dir, "thumbnail.png")
            with Image.open(io.BytesIO(resp.content)) as pil_img:
                converted = pil_img.convert("RGBA") if pil_img.mode not in ("RGB", "RGBA") else pil_img
                converted.save(out_path, format="PNG")
            return out_path
    except Exception:
        return None


def pick_subtitle_langs(info: dict) -> list[str]:
    subtitles = info.get("subtitles") or {}
    auto_captions = info.get("automatic_captions") or {}
    preferred = ["en", "en-US", "en-GB", "en-orig"]
    for lang in preferred:
        if lang in subtitles or lang in auto_captions:
            return [lang]
    if subtitles:
        return [next(iter(subtitles.keys()))]
    if auto_captions:
        return [next(iter(auto_captions.keys()))]
    return []


def extract_native_captions(url: str, work_dir: str, info: dict) -> str:
    import yt_dlp

    langs = pick_subtitle_langs(info)
    if not langs:
        return ""

    sub_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": True,
        "subtitleslangs": langs,
        "subtitlesformat": "vtt/srt/best",
        "outtmpl": os.path.join(work_dir, "captions.%(ext)s"),
        "socket_timeout": 20,
    }
    try:
        with yt_dlp.YoutubeDL(sub_opts) as ydl:
            ydl.download([url])
    except Exception as exc:
        sys.stderr.write(f"[ytdlp_extract] Subtitle download skipped ({exc})\n")
        return ""

    candidates = sorted(
        glob.glob(os.path.join(work_dir, "captions*.vtt"))
        + glob.glob(os.path.join(work_dir, "captions*.srt"))
    )
    for path in candidates:
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read().strip()
            if content:
                return content
        except Exception:
            continue
    return ""


def download_temp_audio(url: str, work_dir: str) -> Optional[str]:
    import yt_dlp

    audio_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "format": "bestaudio/best",
        "outtmpl": os.path.join(work_dir, "audio.%(ext)s"),
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "m4a",
                "preferredquality": "128",
            }
        ],
        "socket_timeout": 25,
    }
    with yt_dlp.YoutubeDL(audio_opts) as ydl:
        ydl.download([url])

    for ext in ("m4a", "mp3", "wav", "opus", "ogg", "webm", "mp4"):
        matches = sorted(glob.glob(os.path.join(work_dir, f"audio*.{ext}")))
        if matches and os.path.isfile(matches[0]) and os.path.getsize(matches[0]) > 0:
            return matches[0]
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract video metadata, captions, or temp audio via yt-dlp.")
    parser.add_argument("--url", required=True)
    parser.add_argument("--work-dir", required=True)
    args = parser.parse_args()

    os.makedirs(args.work_dir, exist_ok=True)

    import contextlib

    real_stdout = sys.stdout
    try:
        import yt_dlp

        with contextlib.redirect_stdout(sys.stderr):
            meta_opts = {
                "quiet": True,
                "no_warnings": True,
                "noplaylist": True,
                "skip_download": True,
                "socket_timeout": 20,
            }
            with yt_dlp.YoutubeDL(meta_opts) as ydl:
                info = ydl.extract_info(args.url, download=False) or {}

            title = (info.get("title") or info.get("fulltitle") or "").strip()
            creator = (info.get("uploader") or info.get("channel") or info.get("creator") or "").strip()
            description = (info.get("description") or "").strip()
            thumbnail_path = download_thumbnail_png(info.get("thumbnail"), args.work_dir)

            native_captions = extract_native_captions(args.url, args.work_dir, info)
            temp_audio_path: Optional[str] = None
            if not native_captions:
                temp_audio_path = download_temp_audio(args.url, args.work_dir)

        payload = {
            "title": title,
            "creator": creator,
            "description": description,
            "thumbnailPath": thumbnail_path,
            "nativeCaptions": native_captions,
            "tempAudioFilePath": temp_audio_path,
        }
        real_stdout.write(json.dumps(payload, ensure_ascii=False))
        real_stdout.flush()
        return 0
    except Exception as exc:
        sys.stderr.write(f"yt-dlp extraction failed: {exc}\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
