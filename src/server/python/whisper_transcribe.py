#!/usr/bin/env python3
"""
Standalone faster-whisper transcription runner for Mark't Down (whisper_fallback).
Outputs JSON on stdout and keeps all diagnostics on stderr.
"""

import argparse
import json
import logging
import os
import sys
from typing import List, Optional

ALLOWED_MODELS = {
    "tiny",
    "tiny.en",
    "base",
    "base.en",
    "small",
    "small.en",
    "distil-small.en",
    "medium",
    "medium.en",
    "distil-medium.en",
    "large-v1",
    "large-v2",
    "large-v3",
    "large",
    "distil-large-v2",
    "distil-large-v3",
    "large-v3-turbo",
    "turbo",
}


def resolve_device_and_compute(device_arg: str, compute_arg: str) -> tuple[str, str]:
    device = device_arg
    if device == "auto":
        try:
            import ctranslate2

            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"

    compute_type = compute_arg
    if compute_type == "auto":
        compute_type = "float16" if device == "cuda" else "int8"

    return device, compute_type


def run_transcription(
    audio_path: str,
    model_size: str,
    device: str,
    compute_type: str,
    language: Optional[str],
    beam_size: int,
    use_vad: bool,
) -> dict:
    # Ensure faster_whisper and huggingface_hub logs go to stderr, keeping stdout pure JSON.
    logging.basicConfig(stream=sys.stderr, level=logging.WARNING)
    logging.getLogger("faster_whisper").setLevel(logging.WARNING)

    from faster_whisper import WhisperModel

    resolved_device, resolved_compute = resolve_device_and_compute(device, compute_type)

    model = WhisperModel(
        model_size,
        device=resolved_device,
        compute_type=resolved_compute,
    )

    transcribe_kwargs = {
        "beam_size": beam_size,
        "without_timestamps": True,
        "vad_filter": use_vad,
        "condition_on_previous_text": True,
    }
    if language:
        transcribe_kwargs["language"] = language

    try:
        segments_iter, info = model.transcribe(audio_path, **transcribe_kwargs)
        segment_texts: List[str] = []
        for segment in segments_iter:
            text = (segment.text or "").strip()
            if text:
                segment_texts.append(text)
    except Exception as exc:
        if use_vad:
            sys.stderr.write(f"[whisper_transcribe] VAD failed ({exc}); retrying without VAD.\n")
            transcribe_kwargs["vad_filter"] = False
            segments_iter, info = model.transcribe(audio_path, **transcribe_kwargs)
            segment_texts = []
            for segment in segments_iter:
                text = (segment.text or "").strip()
                if text:
                    segment_texts.append(text)
        else:
            raise

    return {
        "language": getattr(info, "language", None) or (language or "unknown"),
        "languageProbability": round(float(getattr(info, "language_probability", 0.0)), 4),
        "duration": round(float(getattr(info, "duration", 0.0)), 3),
        "modelSize": model_size,
        "device": resolved_device,
        "computeType": resolved_compute,
        "segments": segment_texts,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Transcribe audio with faster-whisper WhisperModel.")
    parser.add_argument("--audio", required=True, help="Path to temporary audio file.")
    parser.add_argument("--model", default="base", help="Whisper model size (e.g., tiny, base, small).")
    parser.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda"])
    parser.add_argument("--compute-type", default="auto", help="CTranslate2 compute type (auto, int8, float16, float32).")
    parser.add_argument("--language", default="", help="Optional ISO 639-1 language code.")
    parser.add_argument("--beam-size", type=int, default=5, help="Beam search size.")
    parser.add_argument("--no-vad", action="store_true", help="Disable Silero VAD filtering.")
    args = parser.parse_args()

    if args.model not in ALLOWED_MODELS:
        sys.stderr.write(f"Unsupported Whisper model size: {args.model}\n")
        return 2

    audio_path = os.path.abspath(args.audio)
    if not os.path.isfile(audio_path):
        sys.stderr.write(f"Audio file not found: {audio_path}\n")
        return 3

    try:
        result = run_transcription(
            audio_path=audio_path,
            model_size=args.model,
            device=args.device,
            compute_type=args.compute_type,
            language=args.language.strip() or None,
            beam_size=max(1, min(args.beam_size, 10)),
            use_vad=not args.no_vad,
        )
        sys.stdout.write(json.dumps(result, ensure_ascii=False))
        sys.stdout.flush()
        return 0
    except Exception as exc:
        sys.stderr.write(f"Transcription failed: {exc}\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
