"""SoundPack 변환 서버 (Render 무료 등급).

흐름: 팩 만들기(받기 열쇠 발급) → 파일 올리기 → 빌드 시작 → 진행 조회 → ZIP 내려받기(받는 즉시 삭제)
- 팩·작업 기록은 저장소(Upstash Redis, 없으면 메모리)에 둔다. 서버가 재시작해도 기록은 남는다.
- 올린 소리 파일은 서버 임시 폴더에만 있으므로, 재시작으로 사라지면 FILES_LOST 로 알려 화면이 폰에 남은 파일로 다시 올린다.
- 규격·제한 숫자는 sfx_builder/settings.json 에만 둔다.
- 마켓 자동 로그인·자동 업로드 기능은 만들지 않는다. 원본은 덮어쓰지 않는다.
"""
import csv
import hashlib
import hmac
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import traceback
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from sfx_builder import core
from .store import make_store

@asynccontextmanager
async def lifespan(_app):
    threading.Thread(target=_sweeper, daemon=True).start()  # 정기 정리 시작
    yield


app = FastAPI(title="SoundPack API", version="0.3.0", lifespan=lifespan)
origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

ROOT = Path(os.getenv("WORK_DIR", tempfile.gettempdir())) / "soundpack"
ROOT.mkdir(parents=True, exist_ok=True)
BOOT_ID = uuid.uuid4().hex[:8]  # 서버가 켜질 때마다 바뀜 → 재시작 감지
STORE = make_store()
BUILD_SLOT = threading.Semaphore(1)  # 무료 서버(512MB)라 빌드는 한 번에 하나씩
STEPS = ["VALIDATE", "TRIM_SILENCE", "NORMALIZE", "CONVERT_WAV", "RENAME", "QC", "PREVIEW_MP3", "METADATA"]
NAME_BAD = re.compile(r"[\\/\x00-\x1f]")


def settings():
    return core.load_settings()


def ttl():
    return settings()["state_ttl_seconds"]


def err(status, code, message, **extra):
    raise HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def hash_token(t):
    return hashlib.sha256(t.encode()).hexdigest()


# ---------- 저장소 도우미 ----------
def save_pack(p):
    p["touched"] = time.time()
    STORE.set(f"sfx:pack:{p['id']}", p, ttl())


def save_job(j):
    STORE.set(f"sfx:job:{j['jobId']}", j, ttl())


def delete_pack(pid):
    p = STORE.get(f"sfx:pack:{pid}")
    shutil.rmtree(ROOT / pid, ignore_errors=True)
    STORE.delete(f"sfx:pack:{pid}")
    if p and p.get("jobId"):
        STORE.delete(f"sfx:job:{p['jobId']}")


def load_pack(pid, token):
    if not re.fullmatch(r"pack_[0-9a-f]{12}", pid or ""):
        err(404, "PACK_NOT_FOUND", "팩을 찾을 수 없어요.")
    p = STORE.get(f"sfx:pack:{pid}")
    if not p:
        err(404, "PACK_NOT_FOUND", "팩을 찾을 수 없어요. 이미 내려받아 삭제됐거나 시간이 지나 정리됐을 수 있어요.")
    if not token or not hmac.compare_digest(p["tokenHash"], hash_token(token)):
        err(403, "FORBIDDEN", "이 팩에 접근할 수 있는 열쇠가 없어요.")
    if p["boot"] != BOOT_ID and not (ROOT / pid).exists() and p["status"] != "LOST":
        # 서버가 재시작하면서 올린 파일이 사라짐 → 기록만 남은 상태
        p["status"] = "LOST"
        save_pack(p)
    return p


def pack_view(p):
    return {"id": p["id"], "name": p["name"], "status": p["status"], "fileCount": len(p["files"]),
            "files": [{"id": f["id"], "name": f["original"], "size": f["size"]} for f in p["files"]],
            "settings": p["settings"], "createdAt": p["createdAt"]}


def require_files(p):
    if p["status"] == "LOST":
        err(410, "FILES_LOST", "서버가 다시 시작되면서 올린 파일이 사라졌어요. 폰에 있는 파일로 다시 올려 주세요.")


# ---------- 정기 정리 ----------
def sweep():
    """시간이 지난 팩과, 기록 없이 남은 임시 폴더를 지운다. 정리한 개수를 돌려준다."""
    st = settings()
    limit = st["abandon_minutes"] * 60
    removed = 0
    known = set()
    for key in STORE.keys("sfx:pack:"):
        p = STORE.get(key)
        if not p:
            continue
        known.add(p["id"])
        if p["status"] != "BUILDING" and time.time() - p["touched"] > limit:
            delete_pack(p["id"])
            removed += 1
    for d in ROOT.iterdir():
        if d.is_dir() and d.name.startswith("pack_") and d.name not in known:
            if time.time() - d.stat().st_mtime > 60:  # 막 만든 폴더는 건드리지 않음
                shutil.rmtree(d, ignore_errors=True)
                removed += 1
    return removed


def _sweeper():
    while True:
        time.sleep(settings()["sweep_seconds"])
        try:
            sweep()
        except Exception:
            pass  # 정리 실패가 서버를 멈추게 하지 않음




# ---------- 요청 모델 ----------
class PackCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    theme: str = Field(min_length=1, max_length=40)
    prefix: str = Field(pattern=r"^[a-z0-9-]{2,24}$")
    removeLeadingSilence: bool = True
    removeTrailingSilence: bool = True
    normalize: bool = True
    createPreviewMp3: bool = True
    fadeInMs: int = Field(default=0, ge=0, le=5000)
    fadeOutMs: int = Field(default=0, ge=0, le=5000)
    sampleRate: int = 44100
    mp3Copies: bool = False
    denoise: str = Field(default="off", pattern=r"^(off|light|strong)$")


class BuildRequest(BaseModel):
    # 편집 화면에서 고른 구간: {"원래 파일 이름": {"start": 0.2, "end": 1.4}}
    cuts: dict[str, dict[str, float]] = {}


@app.exception_handler(HTTPException)
async def http_error(_, exc):
    d = exc.detail if isinstance(exc.detail, dict) else {"code": "ERROR", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content={"error": d})


# ---------- API ----------
@app.get("/api/v1/health")
def health():
    ver = None
    if shutil.which("ffmpeg"):
        out = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout
        ver = out.splitlines()[0] if out else "unknown"
    st = settings()
    store_ok = True
    try:
        STORE.keys("sfx:none:")
    except Exception:
        store_ok = False
    return {
        "status": "ok", "boot": BOOT_ID,
        "ffmpeg": {"installed": ver is not None, "version": ver},
        "stateStore": {"kind": STORE.kind, "ok": store_ok},
        "settings": {k: v for k, v in st.items() if not k.startswith("_")},
        "limits": {k: st[k] for k in ("max_files_per_pack", "max_file_mb", "max_total_mb")},
        "retention": "결과를 내려받으면 즉시 삭제",
    }


@app.post("/api/v1/packs", status_code=201)
def create_pack(body: PackCreate):
    if NAME_BAD.search(body.name):
        err(400, "VALIDATION_ERROR", "팩 이름에 / \\ 같은 글자는 쓸 수 없어요.", field="name")
    if body.sampleRate not in settings()["allowed_sample_rates"]:
        err(400, "VALIDATION_ERROR", "지원하지 않는 샘플레이트예요.", field="sampleRate")
    pid = "pack_" + uuid.uuid4().hex[:12]
    token = secrets.token_urlsafe(24)
    (ROOT / pid / "in").mkdir(parents=True)
    p = {"id": pid, "tokenHash": hash_token(token), "name": body.name, "status": "DRAFT", "files": [],
         "settings": body.model_dump(exclude={"name"}), "createdAt": now(), "boot": BOOT_ID, "jobId": None}
    save_pack(p)
    return {**pack_view(p), "token": token}


@app.get("/api/v1/packs/{pid}")
def read_pack(pid: str, x_pack_token: str = Header(None)):
    return pack_view(load_pack(pid, x_pack_token))


@app.post("/api/v1/packs/{pid}/files")
async def upload_files(pid: str, files: list[UploadFile] = File(...), x_pack_token: str = Header(None)):
    p = load_pack(pid, x_pack_token)
    require_files(p)
    if p["status"] == "BUILDING":
        err(409, "JOB_ALREADY_RUNNING", "빌드 중에는 파일을 추가할 수 없어요.")
    st = settings()
    if len(p["files"]) + len(files) > st["max_files_per_pack"]:
        err(400, "VALIDATION_ERROR", f"팩 하나에 파일은 {st['max_files_per_pack']}개까지 넣을 수 있어요.")
    total = sum(f["size"] for f in p["files"])
    added, rejected = [], []
    for up in files:
        name = Path(up.filename or "sound").name
        ext = Path(name).suffix.lower()
        if ext not in core.AUDIO_EXT:
            rejected.append({"name": name, "code": "UNSUPPORTED_MEDIA_TYPE", "message": "지원하지 않는 형식이에요."})
            continue
        fid = "f_" + uuid.uuid4().hex[:10]
        dst = ROOT / pid / "in" / f"{fid}{ext}"  # 내부 ID로 저장 (경로 문자 제거)
        size, limit = 0, st["max_file_mb"] * 1024 * 1024
        with open(dst, "wb") as out:
            while chunk := await up.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    break
                out.write(chunk)
        if size > limit:
            dst.unlink(missing_ok=True)
            rejected.append({"name": name, "code": "FILE_TOO_LARGE", "message": f"파일 하나는 {st['max_file_mb']}MB까지예요."})
            continue
        if total + size > st["max_total_mb"] * 1024 * 1024:
            dst.unlink(missing_ok=True)
            rejected.append({"name": name, "code": "FILE_TOO_LARGE", "message": f"팩 전체는 {st['max_total_mb']}MB까지예요."})
            continue
        total += size
        p["files"].append({"id": fid, "original": name, "stem": Path(name).stem, "path": str(dst), "size": size})
        added.append({"id": fid, "name": name, "size": size})
    if p["status"] in ("DONE", "FAILED"):  # 파일이 바뀌면 이전 결과는 무효
        shutil.rmtree(ROOT / pid / "out", ignore_errors=True)
        p["status"] = "DRAFT"
    save_pack(p)
    return {"added": added, "rejected": rejected, "pack": pack_view(p)}


@app.delete("/api/v1/packs/{pid}/files/{fid}")
def remove_file(pid: str, fid: str, x_pack_token: str = Header(None)):
    p = load_pack(pid, x_pack_token)
    if p["status"] == "BUILDING":
        err(409, "JOB_ALREADY_RUNNING", "빌드 중에는 파일을 뺄 수 없어요.")
    for f in p["files"]:
        if f["id"] == fid:
            Path(f["path"]).unlink(missing_ok=True)
    p["files"] = [f for f in p["files"] if f["id"] != fid]
    save_pack(p)
    return pack_view(p)


@app.post("/api/v1/packs/{pid}/watermark")
async def upload_watermark(pid: str, file: UploadFile = File(...), x_pack_token: str = Header(None)):
    """미리듣기에 겹칠 워터마크(예: AudioJungle 공식 워터마크). 사용자가 받아서 올린다."""
    p = load_pack(pid, x_pack_token)
    require_files(p)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in core.AUDIO_EXT:
        err(400, "UNSUPPORTED_MEDIA_TYPE", "워터마크는 오디오 파일이어야 해요.")
    data = await file.read(settings()["watermark_max_mb"] * 1024 * 1024 + 1)
    if len(data) > settings()["watermark_max_mb"] * 1024 * 1024:
        err(400, "FILE_TOO_LARGE", f"워터마크는 {settings()['watermark_max_mb']}MB까지예요.")
    dst = ROOT / pid / f"watermark{ext}"
    dst.write_bytes(data)
    if not _probe_ok(dst):
        dst.unlink(missing_ok=True)
        err(400, "BROKEN_AUDIO", "워터마크 파일을 오디오로 읽을 수 없어요.")
    p["watermark"] = str(dst)
    save_pack(p)
    return {"ok": True, "name": Path(file.filename).name}


@app.get("/api/v1/packs/{pid}/preview")
def download_preview(pid: str, x_pack_token: str = Header(None)):
    """판매처에 따로 올리는 미리듣기 MP3 (ZIP에는 넣지 않음). ZIP을 받기 전에 받아야 한다."""
    p = load_pack(pid, x_pack_token)
    require_files(p)
    path = ROOT / pid / "preview.mp3"
    if p["status"] != "DONE" or not path.exists():
        err(409, "NOT_READY", "미리듣기가 아직 없어요.")
    return FileResponse(path, media_type="audio/mpeg", filename=f"{p['settings']['prefix']}_preview.mp3")


@app.post("/api/v1/packs/{pid}/build", status_code=202)
def start_build(pid: str, body: BuildRequest | None = None, x_pack_token: str = Header(None)):
    p = load_pack(pid, x_pack_token)
    cuts = {}
    for name, c in ((body.cuts if body else {}) or {}).items():
        a, b = c.get("start", 0), c.get("end", 0)
        if not (0 <= a < b):
            err(400, "VALIDATION_ERROR", f"{name}: 자를 구간이 잘못됐어요(시작은 끝보다 앞이어야 해요).")
        cuts[name] = [a, b]
    require_files(p)
    if p["status"] == "BUILDING":
        err(409, "JOB_ALREADY_RUNNING", "이 팩은 이미 빌드 중이에요.")
    if not p["files"]:
        err(400, "VALIDATION_ERROR", "오디오 파일을 먼저 추가해 주세요.")
    if not shutil.which("ffmpeg"):
        err(500, "INTERNAL_ERROR", "서버에 ffmpeg가 없어요.")
    jid = "job_" + uuid.uuid4().hex[:12]
    job = {"jobId": jid, "packId": pid, "boot": BOOT_ID, "status": "QUEUED", "progress": 0, "currentStep": None,
           "currentFile": None, "steps": [{"code": c, "status": "PENDING"} for c in STEPS],
           "files": [], "errors": [], "startedAt": now(), "finishedAt": None}
    save_job(job)
    p["status"], p["jobId"], p["cuts"] = "BUILDING", jid, cuts
    save_pack(p)
    threading.Thread(target=run_build, args=(pid, jid), daemon=True).start()
    return {"jobId": jid, "packId": pid}


@app.get("/api/v1/jobs/{jid}")
def read_job(jid: str, x_pack_token: str = Header(None)):
    j = STORE.get(f"sfx:job:{jid}") if re.fullmatch(r"job_[0-9a-f]{12}", jid or "") else None
    if not j:
        err(404, "JOB_NOT_FOUND", "작업을 찾을 수 없어요.")
    p = load_pack(j["packId"], x_pack_token)
    if j["status"] in ("QUEUED", "RUNNING") and j["boot"] != BOOT_ID:
        # 빌드하던 서버가 재시작됨 → 작업이 끊김
        j["status"] = "FAILED"
        j["errors"].append({"code": "FILES_LOST", "message": "서버가 다시 시작되면서 작업이 끊겼어요. 폰에 있는 파일로 다시 만들어요."})
        save_job(j)
        p["status"] = "LOST"
    save_pack(p)  # 조회하는 동안은 정리되지 않게
    return j


@app.get("/api/v1/packs/{pid}/metadata")
def read_metadata(pid: str, x_pack_token: str = Header(None)):
    p = load_pack(pid, x_pack_token)
    require_files(p)
    if p["status"] != "DONE":
        err(409, "NOT_READY", "빌드가 끝난 뒤에 볼 수 있어요.")
    return p["metadata"]


@app.get("/api/v1/packs/{pid}/download")
def download(pid: str, x_pack_token: str = Header(None)):
    p = load_pack(pid, x_pack_token)
    require_files(p)
    if p["status"] != "DONE":
        err(409, "NOT_READY", "빌드가 끝난 뒤에 내려받을 수 있어요.")
    z = Path(p["zip"])
    # 내려받기 응답이 끝나면 원본·결과·기록을 모두 지운다
    return FileResponse(z, media_type="application/zip", filename=z.name, background=BackgroundTask(delete_pack, pid))


@app.delete("/api/v1/packs/{pid}", status_code=204)
def remove_pack(pid: str, x_pack_token: str = Header(None)):
    load_pack(pid, x_pack_token)
    delete_pack(pid)


# ---------- 빌드 작업 ----------
def set_step(job, code, status):
    for s in job["steps"]:
        if s["code"] == code:
            s["status"] = status
    if status == "RUNNING":
        job["currentStep"] = code


def run_build(pid, jid):
    job = STORE.get(f"sfx:job:{jid}")
    p = STORE.get(f"sfx:pack:{pid}")
    with BUILD_SLOT:
        try:
            _build(p, job)
            job["status"], p["status"] = "DONE", "DONE"
        except Exception as e:  # 실패해도 원본은 그대로 둔다
            print(f"[빌드 실패] {pid} {job['jobId']} 옵션={p['settings']}", flush=True)
            traceback.print_exc()  # 서버 기록(Render 로그)에 원인 남김
            job["status"], p["status"] = "FAILED", "FAILED"
            job["errors"].append({"code": "AUDIO_PROCESSING_FAILED", "message": str(e)[:300]})
            for s in job["steps"]:
                if s["status"] == "RUNNING":
                    s["status"] = "FAILED"
        finally:
            job["finishedAt"] = now()
            job["currentFile"] = None
            save_job(job)
            save_pack(p)


def _probe_ok(path):
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-t", "0.5", "-f", "null", "-"], capture_output=True, text=True)
    return r.returncode == 0


def _build(p, job):
    opt = p["settings"]
    st = {**settings(), "sample_rate": opt.get("sampleRate", 44100)}  # 고른 샘플레이트로 변환
    out = ROOT / p["id"] / "out"
    shutil.rmtree(out, ignore_errors=True)
    wav_dir = out / "wav"
    wav_dir.mkdir(parents=True)
    job["status"] = "RUNNING"

    # 1) 입력 검증: 실제로 디코딩되는지 확인
    set_step(job, "VALIDATE", "RUNNING")
    save_job(job)
    good = []
    for f in p["files"]:
        if _probe_ok(f["path"]):
            good.append(f)
        else:
            job["files"].append({"source": f["original"], "status": "FAILED", "step": "VALIDATE", "code": "BROKEN_AUDIO",
                                 "message": "오디오로 읽을 수 없어요."})
    set_step(job, "VALIDATE", "DONE")
    job["progress"] = 10
    save_job(job)
    if not good:
        raise RuntimeError("처리할 수 있는 오디오 파일이 없어요.")

    # 2~4) 무음 정리(앞·뒤 따로) + 페이드 + 음량 정규화 + WAV 변환
    trim_s, trim_e = opt["removeLeadingSilence"], opt["removeTrailingSilence"]
    set_step(job, "TRIM_SILENCE", "RUNNING" if (trim_s or trim_e) else "SKIPPED")
    set_step(job, "NORMALIZE", "RUNNING" if opt["normalize"] else "SKIPPED")
    set_step(job, "CONVERT_WAV", "RUNNING")
    rows, used = [], set()
    for i, f in enumerate(good, 1):
        job["currentFile"] = f"{i}/{len(good)} {f['original']}"
        save_job(job)
        name = core.safe_name(f["stem"], opt["prefix"], i)
        while name in used:  # 같은 이름이 나오면 겹치지 않게
            name = name.replace(".wav", "_b.wav")
        used.add(name)
        dst = wav_dir / name
        try:
            res = core.process_file(f["path"], dst, st, trim_start=trim_s, trim_end=trim_e, normalize=opt["normalize"],
                                    fade_in_ms=opt.get("fadeInMs", 0), fade_out_ms=opt.get("fadeOutMs", 0),
                                    cut=(p.get("cuts") or {}).get(f["original"]), denoise=opt.get("denoise"))
            rows.append({"f": f, "dst": dst, "trim_skipped": res["trim_skipped"]})
        except RuntimeError as e:
            print(f"[변환 실패] {f['original']}: {e}", flush=True)
            job["files"].append({"source": f["original"], "status": "FAILED", "step": "CONVERT_WAV", "code": "CONVERT_FAILED", "message": str(e)[:200]})
        job["progress"] = 10 + int(50 * i / len(good))
    for s in job["steps"]:
        if s["code"] in ("TRIM_SILENCE", "NORMALIZE", "CONVERT_WAV") and s["status"] == "RUNNING":
            s["status"] = "DONE"
    job["currentFile"] = None
    if not rows:
        raise RuntimeError("변환에 성공한 파일이 없어요.")

    # 5) 파일명 정리 (앞글자+번호, 중복 검사 완료)
    set_step(job, "RENAME", "DONE")

    # 6) 품질 검사
    set_step(job, "QC", "RUNNING")
    save_job(job)
    table = []
    for r in rows:
        info = core.wav_info(r["dst"], st)
        issues = core.quality_issues(info, st)
        if r["trim_skipped"]:
            issues.insert(0, "소리가 너무 작아 무음 정리를 건너뜀")
        table.append({"file": r["dst"].name, "source": r["f"]["original"], **info,
                      "issues": "; ".join(issues), "tag_candidates": ", ".join(core.tag_candidates(r["f"]["stem"]))})
        job["files"].append({"source": r["f"]["original"], "file": r["dst"].name, "status": "WARN" if issues else "OK",
                             "issues": issues, "seconds": info["seconds"], "peak_db": info["peak_db"],
                             "rate": info["rate"], "bits": info["bits"], "channels": info["channels"]})
    set_step(job, "QC", "DONE")
    job["progress"] = 75
    save_job(job)

    # 7) 미리듣기 MP3
    if opt["createPreviewMp3"]:
        set_step(job, "PREVIEW_MP3", "RUNNING")
        save_job(job)
        core.make_preview([r["dst"] for r in rows], ROOT / p["id"] / "preview.mp3", st, p.get("watermark"))
        set_step(job, "PREVIEW_MP3", "DONE")
    else:
        set_step(job, "PREVIEW_MP3", "SKIPPED")
    if opt.get("mp3Copies"):  # 판매처가 MP3도 받는 경우를 위한 사본 (WAV는 그대로)
        mp3_dir = out / "mp3"
        mp3_dir.mkdir()
        for r in rows:
            core.to_mp3(r["dst"], mp3_dir / r["dst"].with_suffix(".mp3").name, st)
    job["progress"] = 85

    # 8) 메타데이터 (CSV·설명·태그) + ZIP
    set_step(job, "METADATA", "RUNNING")
    save_job(job)
    with open(out / "list.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=list(table[0].keys()))
        w.writeheader()
        w.writerows(table)
    text, warns = core.description_draft(opt["theme"], table)
    (out / "description.txt").write_text(text, encoding="utf-8")
    tags = sorted({t for r in table for t in r["tag_candidates"].split(", ") if t})
    p["metadata"] = {"csvColumns": list(table[0].keys()), "rows": table, "description": text, "tags": tags, "warnings": warns,
                     "preview": {"made": bool(opt["createPreviewMp3"]), "watermarked": bool(p.get("watermark")) and bool(opt["createPreviewMp3"])},
                     "format": {"sampleRate": st["sample_rate"], "bits": 16, "channels": st.get("channels", 2)}}
    zpath = ROOT / p["id"] / f"{opt['prefix']}_pack.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(out))
    with zipfile.ZipFile(zpath) as z:  # ZIP 안에 빠진 파일이 없는지 확인
        names = set(z.namelist())
    missing = [r["dst"].name for r in rows if f"wav/{r['dst'].name}" not in names]
    if opt.get("mp3Copies"):
        missing += [r["dst"].with_suffix(".mp3").name for r in rows if f"mp3/{r['dst'].with_suffix('.mp3').name}" not in names]
    if missing:
        raise RuntimeError(f"ZIP에 빠진 파일이 있어요: {', '.join(missing)}")
    p["zip"] = str(zpath)
    set_step(job, "METADATA", "DONE")
    job["currentStep"] = None
    job["progress"] = 100
