#!/usr/bin/env python3
"""Cut a continuous typing recording into a sound pack.

Finds every strike in a high-passed energy envelope, pairs it with the
quieter key-up that follows 30-250 ms later, drops clipped or overlapping
takes, and levels the rest toward the bundled MX Blue pack so switching packs
does not jump in volume. Strikes with the lowest spectral centroid (large keys
sound deeper) become Space, the next lowest Enter and Backspace; that is a
heuristic, since a recording does not say which key was struck.

Usage:
  scripts/slice-recording.py <audio-file> <output-dir> --id ID --name NAME \\
      --author AUTHOR --title TITLE --freesound-id N [--description TEXT]

Needs ffmpeg and numpy.
"""

import argparse
import json
import subprocess
import wave
from pathlib import Path

import numpy as np

RATE = 48_000
HOP = RATE // 1000  # 1 ms envelope frames
TARGET_DOWN_RMS = 0.043  # median of MX Blue's regular presses, first 30 ms
TARGET_WIDE_RMS = 0.050
TARGET_UP_RMS = 0.020
KEEP_VARIATION = 0.3  # share of each take's natural loudness difference kept
DEFAULT_TAKES = 18
WIDE_TAKES = 6
UP_TAKES = 8


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)


def onsets(mono: np.ndarray) -> list[int]:
    hp = np.diff(mono, prepend=mono[0])
    frames = len(hp) // HOP
    env = np.sqrt((hp[: frames * HOP].reshape(frames, HOP) ** 2).mean(axis=1))
    env = np.convolve(env, np.ones(3) / 3, mode="same")
    rise = env - np.array([env[max(0, i - 8) : i].max(initial=0.0) for i in range(frames)])
    threshold = max(5 * np.median(env), 0.06 * np.percentile(env, 99.5))
    found: list[int] = []
    for i in range(1, frames - 1):
        window = rise[max(0, i - 15) : i + 16]
        if rise[i] > threshold and rise[i] == window.max() and (not found or i - found[-1] >= 25):
            found.append(i)
    return [i * HOP for i in found]


def peak_after(mono: np.ndarray, at: int) -> float:
    return float(np.abs(mono[at : at + RATE * 15 // 1000]).max())


def envelope(take: np.ndarray) -> np.ndarray:
    hp = np.diff(take.mean(axis=1), prepend=take[0].mean())
    frames = len(hp) // HOP
    return np.sqrt((hp[: frames * HOP].reshape(frames, HOP) ** 2).mean(axis=1))


def cut(audio: np.ndarray, start: int, end: int, min_ms: int) -> np.ndarray | None:
    """Cuts one strike, stopping before any second transient that fast typing
    packs into the window, and dropping the tail once it has decayed."""
    take = audio[max(0, start - RATE // 1000) : end]
    env = envelope(take)
    if len(env) < min_ms:
        return None
    head = int(np.argmax(env[:12]))
    peak = env[head]
    stop = len(env)
    for k in range(head + 12, len(env)):
        if env[k] > 0.3 * peak and env[k] > 2.5 * env[head + 4 : k].min():
            stop = k - 2
            break
    quiet = np.nonzero(env[head:stop] > 0.03 * peak)[0]
    stop = min(stop, head + int(quiet[-1]) + 6) if len(quiet) else stop
    if stop < min_ms:
        return None
    take = take[: stop * HOP].copy()
    fade = min(len(take) // 4, RATE * 8 // 1000)
    take[-fade:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fade)))[:, None]
    return take


def tail_ratio(take: np.ndarray) -> float:
    """How much energy rings on after the first 10 ms; lower is cleaner."""
    split = RATE * 10 // 1000
    head = np.sqrt((take[:split] ** 2).mean())
    tail = np.sqrt((take[split:] ** 2).mean()) if len(take) > split else 0.0
    return float(tail / max(head, 1e-9))


def rms30(take: np.ndarray) -> float:
    return float(np.sqrt((take[: RATE * 30 // 1000] ** 2).mean()))


def centroid(take: np.ndarray) -> float:
    head = take[: RATE * 30 // 1000].mean(axis=1)
    spectrum = np.abs(np.fft.rfft(head * np.hanning(len(head))))
    freqs = np.fft.rfftfreq(len(head), 1 / RATE)
    return float((spectrum * freqs).sum() / max(spectrum.sum(), 1e-12))


def level(take: np.ndarray, target: float, extra_db: float) -> np.ndarray:
    gain = (target / max(rms30(take), 1e-9)) ** (1 - KEEP_VARIATION) * 10 ** (extra_db / 20)
    gain = min(gain, 0.9 / max(np.abs(take).max(), 1e-9))
    return take * gain


def spread(items: list, count: int) -> list:
    if len(items) <= count:
        return items
    return [items[round(i * (len(items) - 1) / (count - 1))] for i in range(count)]


def slice_recording(audio: np.ndarray) -> tuple[list[np.ndarray], list[np.ndarray]]:
    mono = audio.mean(axis=1)
    times = onsets(mono)
    presses, releases = [], []
    i = 0
    while i < len(times):
        t = times[i]
        nxt = times[i + 1] if i + 1 < len(times) else len(mono)
        p = peak_after(mono, t)
        gap = (nxt - t) * 1000 / RATE
        paired = i + 1 < len(times) and 30 <= gap <= 250 and peak_after(mono, nxt) <= 0.8 * p
        press_end = min(nxt - RATE * 3 // 1000, t + RATE * 140 // 1000)
        if p < 0.98 and (take := cut(audio, t, press_end, 35)) is not None:
            presses.append(take)
        if paired:
            after = times[i + 2] if i + 2 < len(times) else len(mono)
            up_end = min(after - RATE * 3 // 1000, nxt + RATE * 110 // 1000)
            if (take := cut(audio, nxt, up_end, 25)) is not None:
                releases.append(take)
            i += 2
        else:
            i += 1
    return presses, releases


def write_wav(path: Path, take: np.ndarray) -> None:
    pcm = (np.clip(take, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm.tobytes())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("audio", type=Path)
    parser.add_argument("output", type=Path)
    for flag in ("--id", "--name", "--author", "--title", "--freesound-id"):
        parser.add_argument(flag, required=True)
    parser.add_argument("--description", help="one line on how the pack sounds")
    parser.add_argument(
        "--gain-db", type=float, default=0.0,
        help="extra gain so a rendered typing run matches MX Blue's loudness (-32 LUFS)",
    )
    args = parser.parse_args()

    presses, releases = slice_recording(decode(args.audio))
    by_loudness = sorted(presses, key=rms30)
    middle = by_loudness[len(by_loudness) * 15 // 100 : len(by_loudness) * 90 // 100]
    middle = sorted(middle, key=tail_ratio)[: max(len(middle) * 3 // 5, DEFAULT_TAKES + WIDE_TAKES * 2)]
    by_depth = sorted(middle, key=centroid)
    space = spread(sorted(by_depth[:WIDE_TAKES], key=rms30), WIDE_TAKES)
    wide = spread(sorted(by_depth[WIDE_TAKES : WIDE_TAKES * 2], key=rms30), WIDE_TAKES)
    rest = sorted(by_depth[WIDE_TAKES * 2 :], key=rms30)
    regular = spread(rest, DEFAULT_TAKES)
    clean_ups = sorted(releases, key=tail_ratio)[: max(len(releases) * 3 // 5, UP_TAKES)]
    ups = spread(sorted(clean_ups, key=rms30)[len(clean_ups) // 10 :], UP_TAKES)
    if len(regular) < 8 or len(ups) < 3:
        raise SystemExit(f"too few clean takes: {len(regular)} presses, {len(ups)} releases")

    out = args.output
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.wav"):
        old.unlink()

    def save(prefix: str, takes: list[np.ndarray], target: float) -> list[str]:
        names = []
        for n, take in enumerate(takes, 1):
            name = f"{prefix}-{n:02}.wav"
            write_wav(out / name, level(take, target, args.gain_db))
            names.append(name)
        return names

    up = save("up", ups, TARGET_UP_RMS)
    groups = {"default": {"down": save("down", regular, TARGET_DOWN_RMS), "up": up}}
    if len(space) == WIDE_TAKES:
        groups["space"] = {"down": save("space", space, TARGET_WIDE_RMS), "up": up}
    if len(wide) == WIDE_TAKES:
        wide_names = save("wide", wide, TARGET_WIDE_RMS)
        groups["enter"] = {"down": wide_names, "up": up}
        groups["backspace"] = {"down": wide_names, "up": up}

    url = f"https://freesound.org/s/{args.freesound_id}/"
    pack = {
        "formatVersion": 1,
        "id": args.id,
        "name": args.name,
        **({"description": args.description} if args.description else {}),
        "author": args.author,
        "license": f'Recording: "{args.title}" by {args.author}, {url} (CC0 1.0). '
        "Sliced and leveled by scripts/slice-recording.py.",
        "source": url,
        "groups": groups,
    }
    (out / "pack.json").write_text(json.dumps(pack, indent=2, ensure_ascii=False) + "\n")
    (out / "LICENSE").write_text(
        "CC0 1.0 Universal\n\nTo the extent possible under law, the authors have waived all copyright "
        "and related or neighboring rights to this work.\n"
        "Full text: https://creativecommons.org/publicdomain/zero/1.0/legalcode\n"
    )
    print(
        f"{args.name}: {len(presses)} strikes and {len(releases)} key-ups found; "
        f"kept {len(regular)} regular, {len(space)} space, {len(wide)} wide, {len(ups)} up -> {out}"
    )


if __name__ == "__main__":
    main()
