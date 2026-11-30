"""API 시험: 받기 열쇠, 전체 흐름, 앞·뒤 무음 따로, 페이드, 무음 과다, 재시작 복구, 정기 정리, 중복 빌드."""
import io
import os
import shutil
import struct
import subprocess
import time
import wave
import zipfile

from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.store import MemoryStore

c = TestClient(app)


def audio(fmt="mp3", freq=440, secs=0.6, lead=0.3, tail=0.3, vol=1.0):
    """앞뒤에 무음이 붙은 진짜 오디오를 ffmpeg로 만든다."""
    flt = f"sine=frequency={freq}:duration={secs},volume={vol},adelay={int(lead*1000)}|{int(lead*1000)},apad=pad_dur={tail}"
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", flt, "-f", fmt, "-"], capture_output=True)
    assert r.returncode == 0
    return r.stdout


def new_pack(**kw):
    r = c.post("/api/v1/packs", json={"name": "Door Pack", "theme": "Doors", "prefix": "doors", **kw})
    assert r.status_code == 201, r.text
    b = r.json()
    return b["id"], {"X-Pack-Token": b["token"]}


def build(pid, h, files):
    c.post(f"/api/v1/packs/{pid}/files", files=files, headers=h)
    r = c.post(f"/api/v1/packs/{pid}/build", headers=h)
    assert r.status_code == 202, r.text
    jid = r.json()["jobId"]
    t = time.time()
    while time.time() - t < 60:
        j = c.get(f"/api/v1/jobs/{jid}", headers=h).json()
        if j["status"] in ("DONE", "FAILED"):
            return j
        time.sleep(0.2)
    raise AssertionError("빌드가 끝나지 않음")


def wav_frames(data):
    with wave.open(io.BytesIO(data)) as w:
        raw = w.readframes(w.getnframes())
    return struct.unpack("<" + "h" * (len(raw) // 2), raw)


def row_of(pid, h):
    return c.get(f"/api/v1/packs/{pid}/metadata", headers=h).json()["rows"][0]


def test_health_and_store_kind():
    b = c.get("/api/v1/health").json()
    assert b["ffmpeg"]["installed"] and b["stateStore"] == {"kind": "memory", "ok": True}


def test_validation():
    assert c.post("/api/v1/packs", json={"name": "a", "theme": "b", "prefix": "Bad!"}).status_code == 422
    r = c.post("/api/v1/packs", json={"name": "a/b", "theme": "b", "prefix": "ok"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_token_required():
    pid, h = new_pack()
    assert c.get(f"/api/v1/packs/{pid}").status_code == 403
    assert c.get(f"/api/v1/packs/{pid}", headers={"X-Pack-Token": "wrong"}).status_code == 403
    assert c.get(f"/api/v1/packs/{pid}/download").status_code == 403
    assert c.get(f"/api/v1/packs/{pid}", headers=h).status_code == 200
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def test_full_flow_zip_and_delete_after_download():
    pid, h = new_pack()
    j = build(pid, h, [("files", ("Door Open.mp3", audio(), "audio/mpeg")),
                       ("files", ("notes.txt", b"hi", "text/plain")),
                       ("files", ("broken.wav", b"not audio", "audio/wav"))])
    assert j["status"] == "DONE" and j["progress"] == 100
    assert [f for f in j["files"] if f["status"] == "FAILED"][0]["code"] == "BROKEN_AUDIO"
    ok = [f for f in j["files"] if f.get("file")][0]
    assert ok["rate"] == 44100 and ok["bits"] == 16 and ok["channels"] == 2  # 모노 입력도 스테레오로
    row = row_of(pid, h)
    assert row["file"] == "doors_01_door_open.wav" and "silence_ratio" in row
    pv = c.get(f"/api/v1/packs/{pid}/preview", headers=h)
    assert pv.status_code == 200 and pv.content[:3] in (b"ID3", b"\xff\xfb", b"\xff\xf3")
    r = c.get(f"/api/v1/packs/{pid}/download", headers=h)
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert {"wav/doors_01_door_open.wav", "list.csv", "description.txt"} <= set(names)
    assert "demo.mp3" not in names and not any("preview" in n for n in names)  # 미리듣기는 ZIP에 넣지 않음
    assert not (main.ROOT / pid).exists()  # 받은 즉시 삭제
    assert c.get(f"/api/v1/packs/{pid}", headers=h).status_code == 404


def test_leading_and_trailing_silence_are_independent():
    # 앞만 자르기 → 뒤 무음은 남아야 함
    pid, h = new_pack(removeLeadingSilence=True, removeTrailingSilence=False, normalize=False)
    build(pid, h, [("files", ("a.wav", audio("wav", lead=0.4, tail=0.4), "audio/wav"))])
    row = row_of(pid, h)
    assert row["lead_silence"] < 0.05 and row["tail_silence"] > 0.3, row
    c.delete(f"/api/v1/packs/{pid}", headers=h)
    # 뒤만 자르기 → 앞 무음이 남아야 함
    pid, h = new_pack(removeLeadingSilence=False, removeTrailingSilence=True, normalize=False)
    build(pid, h, [("files", ("a.wav", audio("wav", lead=0.4, tail=0.4), "audio/wav"))])
    row = row_of(pid, h)
    assert row["lead_silence"] > 0.3 and row["tail_silence"] < 0.05, row
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def test_fade_in_out():
    pid, h = new_pack(normalize=False, fadeInMs=100, fadeOutMs=100)
    build(pid, h, [("files", ("tone.wav", audio("wav", secs=1.0, lead=0, tail=0), "audio/wav"))])
    z = zipfile.ZipFile(io.BytesIO(c.get(f"/api/v1/packs/{pid}/download", headers=h).content))
    v = wav_frames(z.read("wav/doors_01_tone.wav"))
    start = max(abs(x) for x in v[:200])
    middle = max(abs(x) for x in v[len(v) // 2: len(v) // 2 + 2000])
    end = max(abs(x) for x in v[-200:])
    assert start < middle * 0.1 and end < middle * 0.1


def test_too_much_silence_flagged():
    pid, h = new_pack(removeLeadingSilence=False, removeTrailingSilence=False, normalize=False)
    build(pid, h, [("files", ("mostly silent.wav", audio("wav", secs=0.2, lead=1.0, tail=1.0), "audio/wav"))])
    issues = row_of(pid, h)["issues"]
    assert "무음이 너무 많음" in issues and "앞 무음" in issues and "뒤 무음" in issues
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def test_very_quiet_file_is_not_cut_to_nothing():
    pid, h = new_pack()
    j = build(pid, h, [("files", ("quiet.wav", audio("wav", secs=0.3, lead=0, tail=0, vol=0.002), "audio/wav"))])
    f = [x for x in j["files"] if x.get("file")][0]
    assert f["seconds"] > 0.2 and "소리가 너무 작아 무음 정리를 건너뜀" in f["issues"]
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def test_restart_marks_files_lost(monkeypatch):
    pid, h = new_pack()
    c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("a.mp3", audio(), "audio/mpeg"))], headers=h)
    monkeypatch.setattr(main, "BOOT_ID", "rebooted")  # 재시작 흉내
    shutil.rmtree(main.ROOT / pid)
    assert c.get(f"/api/v1/packs/{pid}", headers=h).json()["status"] == "LOST"
    r = c.post(f"/api/v1/packs/{pid}/build", headers=h)
    assert r.status_code == 410 and r.json()["error"]["code"] == "FILES_LOST"
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def test_restart_during_build_and_duplicate_build(monkeypatch):
    pid, h = new_pack()
    c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("a.mp3", audio(), "audio/mpeg"))], headers=h)
    main.BUILD_SLOT.acquire()  # 빌드가 시작되지 못하게 붙잡아 둠
    try:
        jid = c.post(f"/api/v1/packs/{pid}/build", headers=h).json()["jobId"]
        assert c.post(f"/api/v1/packs/{pid}/build", headers=h).status_code == 409  # 중복 빌드 방지
        monkeypatch.setattr(main, "BOOT_ID", "rebooted")
        j = c.get(f"/api/v1/jobs/{jid}", headers=h).json()
        assert j["status"] == "FAILED" and j["errors"][-1]["code"] == "FILES_LOST"
    finally:
        main.BUILD_SLOT.release()
    time.sleep(1.5)
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def test_sweep_removes_old_packs_and_orphan_dirs():
    pid, h = new_pack()
    p = main.STORE.get(f"sfx:pack:{pid}")
    p["touched"] = time.time() - 10 ** 6
    main.STORE.set(f"sfx:pack:{pid}", p, 3600)
    orphan = main.ROOT / "pack_ffffffffffff"
    orphan.mkdir(exist_ok=True)
    os.utime(orphan, (time.time() - 3600, time.time() - 3600))
    assert main.sweep() >= 2
    assert main.STORE.get(f"sfx:pack:{pid}") is None and not (main.ROOT / pid).exists() and not orphan.exists()


def test_memory_store_ttl():
    s = MemoryStore()
    s.set("k", {"a": 1}, 1)
    assert s.get("k") == {"a": 1} and s.keys("k") == ["k"]
    time.sleep(1.1)
    assert s.get("k") is None


def test_empty_build_rejected():
    pid, h = new_pack()
    assert c.post(f"/api/v1/packs/{pid}/build", headers=h).status_code == 400
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def test_sample_rate_and_mp3_copies():
    assert c.post("/api/v1/packs", json={"name": "a", "theme": "b", "prefix": "ok", "sampleRate": 22050}).status_code == 400
    pid, h = new_pack(sampleRate=48000, mp3Copies=True)
    j = build(pid, h, [("files", ("Door Open.mp3", audio(), "audio/mpeg"))])
    assert [f for f in j["files"] if f.get("file")][0]["rate"] == 48000
    names = zipfile.ZipFile(io.BytesIO(c.get(f"/api/v1/packs/{pid}/download", headers=h).content)).namelist()
    assert "wav/doors_01_door_open.wav" in names and "mp3/doors_01_door_open.mp3" in names


def _mp3_seconds(data):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", "-"], input=data, capture_output=True)
    return float(r.stdout.strip())


def test_preview_has_all_tracks_and_watermark():
    pid, h = new_pack(normalize=False)
    c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("a.wav", audio("wav", secs=20, lead=0, tail=0), "audio/wav")),
                                                ("files", ("b.wav", audio("wav", secs=20, lead=0, tail=0), "audio/wav"))], headers=h)
    # 워터마크: 다른 높이(1500Hz) 소리 1초
    wm = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=1500:duration=1", "-f", "wav", "-"], capture_output=True).stdout
    assert c.post(f"/api/v1/packs/{pid}/watermark", files={"file": ("aj_watermark.wav", wm, "audio/wav")}, headers=h).json()["ok"]
    assert c.post(f"/api/v1/packs/{pid}/watermark", files={"file": ("x.txt", b"no", "text/plain")}, headers=h).status_code == 400
    jid = c.post(f"/api/v1/packs/{pid}/build", headers=h).json()["jobId"]
    for _ in range(120):
        j = c.get(f"/api/v1/jobs/{jid}", headers=h).json()
        if j["status"] in ("DONE", "FAILED"):
            break
        time.sleep(0.3)
    assert j["status"] == "DONE", j
    meta = c.get(f"/api/v1/packs/{pid}/metadata", headers=h).json()
    assert meta["preview"] == {"made": True, "watermarked": True} and meta["format"]["channels"] == 2
    data = c.get(f"/api/v1/packs/{pid}/preview", headers=h).content
    assert _mp3_seconds(data) > 39  # 30초에서 자르지 않고 두 파일(20초+20초)이 모두 들어감
    # 워터마크 주파수(1500Hz)가 섞였는지: 원본은 440Hz뿐
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-t", "2", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], input=data, capture_output=True).stdout
    vals = struct.unpack("<" + "h" * (len(pcm) // 2), pcm)
    import cmath, math
    def power(freq):
        n = len(vals)
        return abs(sum(v * cmath.exp(-2j * math.pi * freq * i / 8000) for i, v in enumerate(vals[:4000]))) / n
    assert power(1500) > power(1000) * 5
    c.delete(f"/api/v1/packs/{pid}", headers=h)


def _rms(frames):
    import math
    return math.sqrt(sum(v * v for v in frames) / max(len(frames), 1))


def test_cut_and_denoise():
    # 1초 무음 같은 잡음 + 1초 소리 + 1초 잡음. 편집으로 0.5~2.5초만 남기고, 잡음 줄이기를 켠다
    noise_tone = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "anoisesrc=d=3:c=white:a=0.02", "-f", "lavfi", "-i",
                                 "sine=frequency=440:duration=1,adelay=1000|1000,apad=pad_dur=1", "-filter_complex", "amix=inputs=2:normalize=0",
                                 "-f", "wav", "-"], capture_output=True).stdout
    def make(denoise):
        pid, h = new_pack(normalize=False, removeLeadingSilence=False, removeTrailingSilence=False, denoise=denoise)
        c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("hiss.wav", noise_tone, "audio/wav"))], headers=h)
        r = c.post(f"/api/v1/packs/{pid}/build", json={"cuts": {"hiss.wav": {"start": 0.5, "end": 2.5}}}, headers=h)
        assert r.status_code == 202, r.text
        jid = r.json()["jobId"]
        for _ in range(100):
            j = c.get(f"/api/v1/jobs/{jid}", headers=h).json()
            if j["status"] in ("DONE", "FAILED"):
                break
            time.sleep(0.3)
        assert j["status"] == "DONE", j
        z = zipfile.ZipFile(io.BytesIO(c.get(f"/api/v1/packs/{pid}/download", headers=h).content))
        return j, wav_frames(z.read("wav/doors_01_hiss.wav"))
    j_off, v_off = make("off")
    j_on, v_on = make("strong")
    secs = [f for f in j_off["files"] if f.get("file")][0]["seconds"]
    assert 1.95 < secs < 2.05  # 편집한 구간(2초)만 남음
    # 앞 0.4초(잡음만 있는 구간)의 크기가 잡음 줄이기로 확실히 작아짐 (스테레오 44.1kHz)
    head = int(0.4 * 44100) * 2
    assert _rms(v_on[:head]) < _rms(v_off[:head]) * 0.5


def test_bad_cut_rejected():
    pid, h = new_pack()
    c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("a.mp3", audio(), "audio/mpeg"))], headers=h)
    r = c.post(f"/api/v1/packs/{pid}/build", json={"cuts": {"a.mp3": {"start": 1.0, "end": 0.5}}}, headers=h)
    assert r.status_code == 400
    c.delete(f"/api/v1/packs/{pid}", headers=h)
