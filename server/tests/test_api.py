"""API 흐름 시험: 팩 생성 → 업로드 → 빌드 → 진행 조회 → ZIP 내려받기 → 즉시 삭제."""
import io
import subprocess
import time
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.main import app, PACKS

c = TestClient(app)


def mp3_bytes(freq=440, secs=0.6):
    """앞뒤에 무음이 붙은 진짜 MP3를 ffmpeg로 만든다."""
    flt = f"sine=frequency={freq}:duration={secs},adelay=300|300,apad=pad_dur=0.3"
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", flt, "-f", "mp3", "-"], capture_output=True)
    assert r.returncode == 0
    return r.stdout


def new_pack(**kw):
    body = {"name": "Door Pack", "theme": "Doors", "prefix": "doors", **kw}
    r = c.post("/api/v1/packs", json=body)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def wait(jid, limit=60):
    t = time.time()
    while time.time() - t < limit:
        j = c.get(f"/api/v1/jobs/{jid}").json()
        if j["status"] in ("DONE", "FAILED"):
            return j
        time.sleep(0.2)
    raise AssertionError("빌드가 끝나지 않음")


def test_health():
    r = c.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["ffmpeg"]["installed"] is True


def test_validation():
    r = c.post("/api/v1/packs", json={"name": "a", "theme": "b", "prefix": "Bad Prefix!"})
    assert r.status_code == 422
    r = c.post("/api/v1/packs", json={"name": "a/b", "theme": "b", "prefix": "ok"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_upload_rejects_non_audio():
    pid = new_pack()
    r = c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("notes.txt", b"hi", "text/plain"))])
    assert r.json()["rejected"][0]["code"] == "UNSUPPORTED_MEDIA_TYPE"
    c.delete(f"/api/v1/packs/{pid}")


def test_build_steps_zip_and_cleanup():
    pid = new_pack()
    files = [("files", ("Door Open.mp3", mp3_bytes(440), "audio/mpeg")),
             ("files", ("broken.wav", b"not audio", "audio/wav"))]
    c.post(f"/api/v1/packs/{pid}/files", files=files)
    r = c.post(f"/api/v1/packs/{pid}/build")
    assert r.status_code == 202
    j = wait(r.json()["jobId"])
    assert j["status"] == "DONE", j
    assert j["progress"] == 100
    assert all(s["status"] == "DONE" for s in j["steps"])
    failed = [f for f in j["files"] if f["status"] == "FAILED"]
    assert failed and failed[0]["source"] == "broken.wav"

    meta = c.get(f"/api/v1/packs/{pid}/metadata").json()
    assert meta["rows"][0]["file"] == "doors_01_door_open.wav"
    assert meta["rows"][0]["bits"] == 16 and meta["rows"][0]["seconds"] < 1.1  # 앞뒤 무음 잘림
    assert "door" in meta["tags"]

    d = PACKS[pid]["dir"]
    r = c.get(f"/api/v1/packs/{pid}/download")
    assert r.status_code == 200
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert {"wav/doors_01_door_open.wav", "list.csv", "description.txt", "demo.mp3"} <= set(names)
    # 내려받은 즉시 서버에서 삭제
    assert pid not in PACKS and not d.exists()
    assert c.get(f"/api/v1/packs/{pid}").status_code == 404


def test_options_off_skip_steps():
    pid = new_pack(removeLeadingSilence=False, removeTrailingSilence=False, normalize=False, createPreviewMp3=False)
    c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("a.mp3", mp3_bytes(), "audio/mpeg"))])
    j = wait(c.post(f"/api/v1/packs/{pid}/build").json()["jobId"])
    st = {s["code"]: s["status"] for s in j["steps"]}
    assert st["TRIM_SILENCE"] == st["NORMALIZE"] == st["PREVIEW_MP3"] == "SKIPPED"
    meta = c.get(f"/api/v1/packs/{pid}/metadata").json()
    assert meta["rows"][0]["seconds"] > 1.1  # 무음을 자르지 않음
    c.delete(f"/api/v1/packs/{pid}")


def test_empty_build_rejected():
    pid = new_pack()
    r = c.post(f"/api/v1/packs/{pid}/build")
    assert r.status_code == 400
    c.delete(f"/api/v1/packs/{pid}")


def test_very_quiet_file_is_not_cut_to_nothing():
    """무음 기준보다 작은 소리도 0초가 되지 않고 남아야 한다."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=880:duration=0.3,volume=0.02",
                        "-f", "wav", "-"], capture_output=True)
    pid = new_pack()
    c.post(f"/api/v1/packs/{pid}/files", files=[("files", ("quiet.wav", r.stdout, "audio/wav"))])
    j = wait(c.post(f"/api/v1/packs/{pid}/build").json()["jobId"])
    f = [x for x in j["files"] if x.get("file")][0]
    assert f["seconds"] > 0.2
    assert "소리가 너무 작아 무음 정리를 건너뜀" in f["issues"]
    c.delete(f"/api/v1/packs/{pid}")
