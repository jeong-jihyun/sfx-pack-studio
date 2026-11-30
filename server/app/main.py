"""SoundPack 변환 서버 (Render 무료 등급).

흐름: 팩 만들기 → 파일 올리기 → 빌드 시작 → 진행 조회 → ZIP 내려받기(받는 즉시 삭제)
- 규격·제한 숫자는 sfx_builder/settings.json 에만 둔다.
- 마켓 자동 로그인·자동 업로드 기능은 만들지 않는다.
- 원본 파일은 덮어쓰지 않는다(입력 폴더와 결과 폴더를 나눔).
"""
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import zipfile
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from sfx_builder import core

app = FastAPI(title="SoundPack API", version="0.2.0")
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
PACKS: dict = {}
JOBS: dict = {}
LOCK = threading.Lock()
BUILD_SLOT = threading.Semaphore(1)  # 무료 서버(512MB)라 빌드는 한 번에 하나씩

STEPS = ["VALIDATE", "TRIM_SILENCE", "NORMALIZE", "CONVERT_WAV", "RENAME", "QC", "PREVIEW_MP3", "METADATA"]


def settings():
    return core.load_settings()


def err(status, code, message, **extra):
    raise HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def sweep():
    """내려받지 않고 남은 팩은 정해진 시간이 지나면 지운다."""
    limit = settings()["abandon_minutes"] * 60
    for pid in list(PACKS):
        p = PACKS[pid]
        if p["status"] != "BUILDING" and time.time() - p["touched"] > limit:
            delete_pack(pid)


def delete_pack(pid):
    p = PACKS.pop(pid, None)
    if p:
        shutil.rmtree(p["dir"], ignore_errors=True)
        for jid in [j for j, v in JOBS.items() if v["packId"] == pid]:
            JOBS.pop(jid, None)


def get_pack(pid):
    p = PACKS.get(pid)
    if not p:
        err(404, "PACK_NOT_FOUND", "팩을 찾을 수 없어요. 이미 내려받아 삭제됐거나 시간이 지나 정리됐을 수 있어요.")
    p["touched"] = time.time()
    return p


def pack_view(p):
    return {
        "id": p["id"], "name": p["name"], "status": p["status"],
        "fileCount": len(p["files"]),
        "files": [{"id": f["id"], "name": f["original"], "size": f["size"]} for f in p["files"]],
        "settings": p["settings"], "createdAt": p["createdAt"],
    }


# ---------- 요청 모델 ----------
NAME_BAD = re.compile(r"[\\/\x00-\x1f]")


class PackCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    theme: str = Field(min_length=1, max_length=40)
    prefix: str = Field(pattern=r"^[a-z0-9-]{2,24}$")
    removeLeadingSilence: bool = True
    removeTrailingSilence: bool = True
    normalize: bool = True
    createPreviewMp3: bool = True


# ---------- API ----------
@app.exception_handler(HTTPException)
async def http_error(_, exc):
    d = exc.detail if isinstance(exc.detail, dict) else {"code": "ERROR", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content={"error": d})


@app.get("/api/v1/health")
def health():
    ver = None
    if shutil.which("ffmpeg"):
        out = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout
        ver = out.splitlines()[0] if out else "unknown"
    st = settings()
    return {
        "status": "ok",
        "ffmpeg": {"installed": ver is not None, "version": ver},
        "settings": {k: v for k, v in st.items() if not k.startswith("_")},
        "limits": {k: st[k] for k in ("max_files_per_pack", "max_file_mb", "max_total_mb")},
        "retention": "결과를 내려받으면 즉시 삭제",
    }


@app.post("/api/v1/packs", status_code=201)
def create_pack(body: PackCreate):
    sweep()
    if NAME_BAD.search(body.name):
        err(400, "VALIDATION_ERROR", "팩 이름에 / \\ 같은 글자는 쓸 수 없어요.", field="name")
    pid = "pack_" + uuid.uuid4().hex[:12]
    d = ROOT / pid
    (d / "in").mkdir(parents=True)
    PACKS[pid] = {"id": pid, "name": body.name, "status": "DRAFT", "files": [], "dir": d,
                  "settings": body.model_dump(exclude={"name"}), "createdAt": now(), "touched": time.time()}
    return pack_view(PACKS[pid])


@app.get("/api/v1/packs/{pid}")
def read_pack(pid: str):
    return pack_view(get_pack(pid))


@app.post("/api/v1/packs/{pid}/files")
async def upload_files(pid: str, files: list[UploadFile] = File(...)):
    p = get_pack(pid)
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
        dst = p["dir"] / "in" / f"{fid}{ext}"  # 내부 ID로 저장 (경로 문자 제거)
        size = 0
        with open(dst, "wb") as out:
            while chunk := await up.read(1024 * 1024):
                size += len(chunk)
                if size > st["max_file_mb"] * 1024 * 1024:
                    break
                out.write(chunk)
        if size > st["max_file_mb"] * 1024 * 1024:
            dst.unlink(missing_ok=True)
            rejected.append({"name": name, "code": "FILE_TOO_LARGE", "message": f"파일 하나는 {st['max_file_mb']}MB까지예요."})
            continue
        if total + size > st["max_total_mb"] * 1024 * 1024:
            dst.unlink(missing_ok=True)
            rejected.append({"name": name, "code": "FILE_TOO_LARGE", "message": f"팩 전체는 {st['max_total_mb']}MB까지예요."})
            continue
        total += size
        f = {"id": fid, "original": name, "stem": Path(name).stem, "path": dst, "size": size}
        p["files"].append(f)
        added.append({"id": fid, "name": name, "size": size})
    if p["status"] == "DONE":  # 파일이 바뀌면 이전 결과는 무효
        shutil.rmtree(p["dir"] / "out", ignore_errors=True)
        p["status"] = "DRAFT"
    return {"added": added, "rejected": rejected, "pack": pack_view(p)}


@app.delete("/api/v1/packs/{pid}/files/{fid}")
def remove_file(pid: str, fid: str):
    p = get_pack(pid)
    if p["status"] == "BUILDING":
        err(409, "JOB_ALREADY_RUNNING", "빌드 중에는 파일을 뺄 수 없어요.")
    keep = []
    for f in p["files"]:
        if f["id"] == fid:
            Path(f["path"]).unlink(missing_ok=True)
        else:
            keep.append(f)
    p["files"] = keep
    return pack_view(p)


@app.post("/api/v1/packs/{pid}/build", status_code=202)
def start_build(pid: str):
    p = get_pack(pid)
    if p["status"] == "BUILDING":
        err(409, "JOB_ALREADY_RUNNING", "이 팩은 이미 빌드 중이에요.")
    if not p["files"]:
        err(400, "VALIDATION_ERROR", "오디오 파일을 먼저 추가해 주세요.")
    if not shutil.which("ffmpeg"):
        err(500, "INTERNAL_ERROR", "서버에 ffmpeg가 없어요.")
    jid = "job_" + uuid.uuid4().hex[:12]
    JOBS[jid] = {"jobId": jid, "packId": pid, "status": "QUEUED", "progress": 0, "currentStep": None,
                 "steps": [{"code": c, "status": "PENDING"} for c in STEPS],
                 "files": [], "errors": [], "startedAt": now(), "finishedAt": None}
    p["status"] = "BUILDING"
    threading.Thread(target=run_build, args=(p, JOBS[jid]), daemon=True).start()
    return {"jobId": jid, "packId": pid}


@app.get("/api/v1/jobs/{jid}")
def read_job(jid: str):
    j = JOBS.get(jid)
    if not j:
        err(404, "JOB_NOT_FOUND", "작업을 찾을 수 없어요.")
    if j["packId"] in PACKS:
        PACKS[j["packId"]]["touched"] = time.time()
    return j


@app.get("/api/v1/packs/{pid}/metadata")
def read_metadata(pid: str):
    p = get_pack(pid)
    if p["status"] != "DONE":
        err(409, "NOT_READY", "빌드가 끝난 뒤에 볼 수 있어요.")
    return p["metadata"]


@app.get("/api/v1/packs/{pid}/download")
def download(pid: str):
    p = get_pack(pid)
    if p["status"] != "DONE":
        err(409, "NOT_READY", "빌드가 끝난 뒤에 내려받을 수 있어요.")
    z = p["zip"]
    # 내려받기 응답이 끝나면 원본·결과를 모두 지운다
    return FileResponse(z, media_type="application/zip", filename=z.name,
                        background=BackgroundTask(delete_pack, pid))


@app.delete("/api/v1/packs/{pid}", status_code=204)
def remove_pack(pid: str):
    get_pack(pid)
    delete_pack(pid)


# ---------- 빌드 작업 ----------
def set_step(job, code, status):
    for s in job["steps"]:
        if s["code"] == code:
            s["status"] = status
    if status == "RUNNING":
        job["currentStep"] = code


def run_build(p, job):
    with BUILD_SLOT:
        try:
            _build(p, job)
            job["status"] = "DONE"
            p["status"] = "DONE"
        except Exception as e:  # 실패해도 원본은 그대로 둔다
            job["status"] = "FAILED"
            job["errors"].append({"code": "AUDIO_PROCESSING_FAILED", "message": str(e)[:300]})
            for s in job["steps"]:
                if s["status"] == "RUNNING":
                    s["status"] = "FAILED"
            p["status"] = "FAILED"
        finally:
            job["finishedAt"] = now()
            p["touched"] = time.time()


def _probe_ok(path):
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-t", "0.5", "-f", "null", "-"],
                       capture_output=True, text=True)
    return r.returncode == 0, r.stderr.strip()[:160]


def _build(p, job):
    st = settings()
    opt = p["settings"]
    out = p["dir"] / "out"
    shutil.rmtree(out, ignore_errors=True)
    wav_dir = out / "wav"
    wav_dir.mkdir(parents=True)
    files = list(p["files"])
    n = len(files)
    job["status"] = "RUNNING"

    # 1) 입력 검증: 실제로 디코딩되는지 확인
    set_step(job, "VALIDATE", "RUNNING")
    good = []
    for f in files:
        ok, msg = _probe_ok(f["path"])
        if ok:
            good.append(f)
        else:
            job["files"].append({"source": f["original"], "status": "FAILED", "step": "VALIDATE",
                                 "message": "오디오로 읽을 수 없어요."})
    set_step(job, "VALIDATE", "DONE")
    job["progress"] = 10
    if not good:
        raise RuntimeError("처리할 수 있는 오디오 파일이 없어요.")

    # 2~4) 무음 정리 + 음량 정규화 + WAV 변환 (파일마다 ffmpeg 한 번에 처리)
    trim = opt["removeLeadingSilence"] or opt["removeTrailingSilence"]
    for c in ("TRIM_SILENCE", "NORMALIZE", "CONVERT_WAV"):
        skip = (c == "TRIM_SILENCE" and not trim) or (c == "NORMALIZE" and not opt["normalize"])
        set_step(job, c, "SKIPPED" if skip else "RUNNING")
    job["currentStep"] = "CONVERT_WAV"
    rows = []
    for i, f in enumerate(good, 1):
        name = core.safe_name(f["stem"], opt["prefix"], i)
        dst = wav_dir / name
        try:
            res = core.process_file(f["path"], dst, st, trim=trim, normalize=opt["normalize"])
            rows.append({"f": f, "dst": dst, "trim_skipped": res["trim_skipped"]})
        except RuntimeError as e:
            job["files"].append({"source": f["original"], "status": "FAILED", "step": "CONVERT_WAV", "message": str(e)[:200]})
        job["progress"] = 10 + int(50 * i / len(good))
    for c in ("TRIM_SILENCE", "NORMALIZE", "CONVERT_WAV"):
        for s in job["steps"]:
            if s["code"] == c and s["status"] == "RUNNING":
                s["status"] = "DONE"
    if not rows:
        raise RuntimeError("변환에 성공한 파일이 없어요.")

    # 5) 파일명 정리 (변환할 때 이미 앞글자+번호 이름으로 저장됨)
    set_step(job, "RENAME", "DONE")

    # 6) 품질 검사
    set_step(job, "QC", "RUNNING")
    table = []
    for r in rows:
        info = core.wav_info(r["dst"])
        issues = core.quality_issues(info, st)
        if r["trim_skipped"]:
            issues.insert(0, "소리가 너무 작아 무음 정리를 건너뜀")
        table.append({"file": r["dst"].name, "source": r["f"]["original"], **info,
                      "issues": "; ".join(issues), "tag_candidates": ", ".join(core.tag_candidates(r["f"]["stem"]))})
        job["files"].append({"source": r["f"]["original"], "file": r["dst"].name, "status": "WARN" if issues else "OK",
                             "issues": issues, "seconds": info["seconds"], "peak_db": info["peak_db"]})
    set_step(job, "QC", "DONE")
    job["progress"] = 75

    # 7) 미리듣기 MP3
    if opt["createPreviewMp3"]:
        set_step(job, "PREVIEW_MP3", "RUNNING")
        core.make_demo(wav_dir, out / "demo.mp3", st)
        set_step(job, "PREVIEW_MP3", "DONE")
    else:
        set_step(job, "PREVIEW_MP3", "SKIPPED")
    job["progress"] = 85

    # 8) 메타데이터 (CSV·설명·태그) + ZIP
    set_step(job, "METADATA", "RUNNING")
    import csv
    with open(out / "list.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=list(table[0].keys()))
        w.writeheader()
        w.writerows(table)
    text, warns = core.description_draft(p["settings"]["theme"], table)
    (out / "description.txt").write_text(text, encoding="utf-8")
    tags = sorted({t for r in table for t in r["tag_candidates"].split(", ") if t})
    p["metadata"] = {"csvColumns": list(table[0].keys()), "rows": table, "description": text,
                     "tags": tags, "warnings": warns}
    zpath = p["dir"] / f"{opt['prefix']}_pack.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(out))
    p["zip"] = zpath
    set_step(job, "METADATA", "DONE")
    job["currentStep"] = None
    job["progress"] = 100
