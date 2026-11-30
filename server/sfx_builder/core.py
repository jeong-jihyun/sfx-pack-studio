"""ffmpeg로 무음 제거·음량 맞춤·WAV 변환, 파일명 정리, 목록 CSV, 설명 초안, 품질 검사."""
import csv, json, re, subprocess, shutil, wave, struct
from pathlib import Path

AUDIO_EXT = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aiff", ".aif"}
BANNED = ["disney", "marvel", "pokemon", "nintendo", "star wars", "best ever", "100% free"]


def load_settings(path=None):
    p = Path(path) if path else Path(__file__).with_name("settings.json")
    return json.loads(p.read_text(encoding="utf-8"))


def need_ffmpeg():
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg가 설치되어 있지 않습니다. 먼저 ffmpeg를 설치하세요.")


def list_audio(folder):
    f = Path(folder)
    if not f.is_dir():
        raise NotADirectoryError(f"폴더가 아닙니다: {folder}")
    return sorted(p for p in f.iterdir() if p.suffix.lower() in AUDIO_EXT)


def safe_name(stem, prefix, idx):
    s = re.sub(r"[^0-9A-Za-z]+", "_", stem).strip("_").lower() or "sound"
    return f"{prefix}_{idx:02d}_{s}.wav"


def process_file(src, dst, st, trim_start=True, trim_end=True, normalize=True,
                 fade_in_ms=0, fade_out_ms=0, trim=None, cut=None, denoise=None):
    """앞 무음·뒤 무음 자르기(각각 따로) → 페이드 인·아웃 → 음량 맞춤 → 16비트 WAV.

    cut=(시작초, 끝초): 사용자가 편집 화면에서 고른 구간만 남긴다.
    denoise="light"|"strong": 잡음 줄이기(afftdn).
    1차: 구간 자르기 → 잡음 줄이기 → 무음 자르기로 임시 WAV를 만든다 (페이드 길이를 정확히 재려고).
    2차: 페이드·음량 맞춤을 적용해 최종 WAV를 만든다.
    소리 전체가 무음 기준보다 작아 다 잘려 버리면, 자르지 않고 다시 만든다.
    돌려주는 값: {"trim_skipped": bool}
    """
    if trim is not None:  # 예전 호출 방식(trim=True/False) 호환
        trim_start = trim_end = trim
    tmp = Path(dst).with_suffix(".trim.wav")
    try:
        pre = _pre_filter(st, cut, denoise, src)
        _ffmpeg(src, tmp, pre + _trim_filter(st, trim_start, trim_end), st)
        skipped = False
        if (trim_start or trim_end) and wav_info(tmp)["seconds"] < 0.01:
            _ffmpeg(src, tmp, pre, st)
            skipped = True
        dur = wav_info(tmp)["seconds"]
        parts = []
        fi = min(max(fade_in_ms, 0), st["fade_max_ms"]) / 1000
        fo = min(max(fade_out_ms, 0), st["fade_max_ms"]) / 1000
        if fi > 0:
            parts.append(f"afade=t=in:st=0:d={min(fi, dur / 2):.3f}")
        if fo > 0:
            d = min(fo, dur / 2)
            parts.append(f"afade=t=out:st={max(dur - d, 0):.3f}:d={d:.3f}")
        if normalize:
            parts.append(f"loudnorm=I={st['target_lufs']}:TP=-1.5:LRA=11")
        _ffmpeg(tmp, dst, parts, st)
        return {"trim_skipped": skipped}
    finally:
        Path(tmp).unlink(missing_ok=True)


def noise_floor_db(src, st):
    """파일에서 가장 조용한 구간들(50ms 단위, 하위 n%)의 평균 크기(dB). 잡음 줄이기의 기준으로 쓴다."""
    import math
    rate = st["sample_rate"]  # 낮춰서 재면 고음 잡음이 빠져 실제보다 작게 나온다
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(src), "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"], capture_output=True)
    v = struct.unpack("<" + "h" * (len(r.stdout) // 2), r.stdout)
    win = rate // 20
    rms = sorted(math.sqrt(sum(x * x for x in v[i:i + win]) / win) for i in range(0, len(v) - win, win))
    if not rms:
        return -60.0
    low = [x for x in rms[: max(1, len(rms) * st.get("denoise_floor_percentile", 10) // 100)] if x > 0]
    if not low:
        return -80.0
    db = 20 * math.log10((sum(low) / len(low)) / 32768)
    return max(-80.0, min(-20.0, round(db, 1)))


def _pre_filter(st, cut, denoise, src=None):
    parts = []
    if cut:
        a, b = float(cut[0]), float(cut[1])
        if b > a >= 0:
            parts.append(f"atrim=start={a:.3f}:end={b:.3f},asetpts=PTS-STARTPTS")
    nr = st.get("denoise_levels", {}).get(denoise or "")
    if nr and src is not None:
        parts.append(f"afftdn=nr={nr}:nf={noise_floor_db(src, st)}")
    return parts


def _trim_filter(st, start, end):
    thr = st["silence_threshold_db"]
    rm = f"silenceremove=start_periods=1:start_threshold={thr}dB"
    parts = []
    if start:
        parts.append(rm)
    if end:
        parts += ["areverse", rm, "areverse"]
    return parts


def _ffmpeg(src, dst, parts, st):
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(src)]
    if parts:
        cmd += ["-af", ",".join(parts)]
    cmd += ["-ar", str(st["sample_rate"]), "-ac", str(st.get("channels", 2)), "-c:a", "pcm_s16le", str(dst)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(f"[ffmpeg 실패] {' '.join(cmd)}\n{r.stderr.strip()[:1000]}", flush=True)  # 서버 기록에 원인 남김
        raise RuntimeError(f"변환 실패 {Path(src).name}: {r.stderr.strip()[:200]}")


def make_preview(wav_files, dst, st, watermark=None):
    """판매처 제출용 미리듣기 MP3: 모든 파일을 끝까지 이어 붙이고(사이 간격), 워터마크가 있으면 겹친다."""
    work = Path(dst).with_suffix(".work")
    work.mkdir(exist_ok=True)
    try:
        rate, ch = st["sample_rate"], st.get("channels", 2)
        gap = work / "gap.wav"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"anullsrc=r={rate}:cl={'stereo' if ch == 2 else 'mono'}",
                        "-t", str(st["preview_gap_sec"]), "-c:a", "pcm_s16le", str(gap)], check=True, capture_output=True)
        lst = work / "list.txt"
        parts = []
        for i, f in enumerate(wav_files):
            if i:
                parts.append(gap)
            parts.append(Path(f).resolve())
        lst.write_text("".join(f"file '{p}'\n" for p in parts), encoding="utf-8")
        joined = work / "joined.wav"
        r = subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-t", str(st["preview_max_seconds"]),
                            "-c:a", "pcm_s16le", str(joined)], capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError(f"미리듣기 만들기 실패: {r.stderr.strip()[:200]}")
        cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(joined)]
        if watermark:
            # 워터마크는 효과·음높이를 바꾸지 않고 그대로 반복해 겹친다
            cmd += ["-stream_loop", "-1", "-i", str(watermark), "-filter_complex",
                    f"[1:a]aresample={rate},aformat=channel_layouts={'stereo' if ch == 2 else 'mono'}[w];[0:a][w]amix=inputs=2:duration=first:normalize=0"]
        cmd += ["-c:a", "libmp3lame", "-b:a", st["preview_bitrate"], str(dst)]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print(f"[ffmpeg 실패] {' '.join(cmd)}\n{r.stderr.strip()[:1000]}", flush=True)
            raise RuntimeError(f"미리듣기 만들기 실패: {r.stderr.strip()[:200]}")
    finally:
        import shutil as _sh
        _sh.rmtree(work, ignore_errors=True)


def wav_info(path, st=None):
    """길이·샘플레이트·채널·비트·최대 음량, 그리고 무음 비율·앞뒤 무음 길이."""
    import math
    with wave.open(str(path), "rb") as w:
        n, rate, ch, width = w.getnframes(), w.getframerate(), w.getnchannels(), w.getsampwidth()
        raw = w.readframes(n)
    peak, silent, lead, tail = 0, 0, 0, 0
    if width == 2 and n:
        vals = struct.unpack("<" + "h" * (len(raw) // 2), raw)
        peak = max(abs(v) for v in vals)
        if st:
            thr = 32768 * 10 ** (st["silence_threshold_db"] / 20)
            frames = [max(abs(v) for v in vals[i:i + ch]) for i in range(0, len(vals), ch)] if ch > 1 else [abs(v) for v in vals]
            loud = [a >= thr for a in frames]
            silent = loud.count(False)
            lead = next((i for i, x in enumerate(loud) if x), len(loud))
            tail = next((i for i, x in enumerate(reversed(loud)) if x), len(loud))
    peak_db = 20 * math.log10(peak / 32768) if peak else -120.0
    info = {"seconds": round(n / rate, 3) if rate else 0, "rate": rate, "channels": ch, "bits": width * 8, "peak_db": round(peak_db, 2)}
    if st and n:
        info.update({"silence_ratio": round(silent / n, 3), "lead_silence": round(lead / rate, 3), "tail_silence": round(tail / rate, 3)})
    return info


def quality_issues(info, st):
    out = []
    if info["seconds"] < 0.05:
        out.append("너무 짧음(잘렸을 수 있음)")
    if info["peak_db"] < st["min_peak_db"]:
        out.append("소리가 너무 작음")
    if info["peak_db"] >= st["clip_peak_db"]:
        out.append("클리핑 위험")
    if info.get("silence_ratio", 0) > st.get("max_silence_ratio", 1):
        out.append(f"무음이 너무 많음({round(info['silence_ratio'] * 100)}%)")
    edge = st.get("max_edge_silence_sec", 99)
    if info.get("lead_silence", 0) > edge:
        out.append(f"앞 무음 {info['lead_silence']}초")
    if info.get("tail_silence", 0) > edge:
        out.append(f"뒤 무음 {info['tail_silence']}초")
    return out


def build_pack(src_dir, out_dir, prefix="sfx", settings=None):
    need_ffmpeg()
    st = settings or load_settings()
    out = Path(out_dir)
    wavs = out / "wav"
    wavs.mkdir(parents=True, exist_ok=True)
    rows, skipped = [], []
    files = list_audio(src_dir)
    for i, p in enumerate(files, 1):
        dst = wavs / safe_name(p.stem, prefix, i)
        try:
            process_file(p, dst, st)
        except RuntimeError as e:
            skipped.append((p.name, str(e)))
            continue
        info = wav_info(dst)
        rows.append({"file": dst.name, "source": p.name, **info, "issues": "; ".join(quality_issues(info, st)), "tag_candidates": ", ".join(tag_candidates(p.stem))})
    if rows:
        with open(out / "list.csv", "w", newline="", encoding="utf-8-sig") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
    return {"rows": rows, "skipped": skipped}


def tag_candidates(stem):
    words = [w for w in re.split(r"[^0-9A-Za-z가-힣]+", stem.lower()) if len(w) > 1 and not w.isdigit()]
    return words[:6] or ["sfx"]


def description_draft(theme, rows):
    total = sum(r["seconds"] for r in rows)
    text = (f"{theme} sound effects pack: {len(rows)} files, total {total:.1f} sec. "
            f"WAV {rows[0]['rate'] if rows else 44100}Hz 16-bit. Recorded/created by the author.\n"
            "Tags: " + ", ".join(sorted({t for r in rows for t in r['tag_candidates'].split(', ')})[:15]))
    return text, warn_text(text)


def warn_text(text):
    low = text.lower()
    return [f"금지/과장 표현 주의: '{b}'" for b in BANNED if b in low]


def to_mp3(src, dst, st):
    """판매용 MP3 사본 (비트레이트는 settings.json mp3_bitrate)."""
    r = subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-c:a", "libmp3lame", "-b:a", st["mp3_bitrate"], str(dst)],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"MP3 변환 실패 {Path(src).name}: {r.stderr.strip()[:200]}")


def make_demo(pack_wav_dir, demo_path, st=None):
    need_ffmpeg()
    st = st or load_settings()
    files = sorted(Path(pack_wav_dir).glob("*.wav"))
    if not files:
        raise ValueError("데모를 만들 WAV가 없습니다")
    lst = Path(demo_path).with_suffix(".txt")
    lst.write_text("".join(f"file '{f.resolve()}'\n" for f in files), encoding="utf-8")
    cmd = ["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-t", str(st["demo_seconds"]), "-c:a", "libmp3lame", str(demo_path)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    lst.unlink(missing_ok=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip()[:200])
