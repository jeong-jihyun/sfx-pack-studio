"""실제 배포 서버(Render) 전체 흐름 점검. GitHub Actions에서 실행한다.

사용: python server/e2e/live_check.py https://sfx-pack-studio-api.onrender.com
결과는 표(마크다운)로 출력하고, 하나라도 실패하면 종료 코드 1.
"""
import io
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
import zipfile

API = sys.argv[1].rstrip("/")
rows = []


def check(name, ok, detail=""):
    rows.append((name, "통과" if ok else "실패", str(detail)[:120]))
    return ok


def req(method, path, body=None, headers=None, raw=False, ctype=None):
    h = dict(headers or {})
    data = None
    if body is not None and ctype is None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    elif body is not None:
        data, h["Content-Type"] = body, ctype
    r = urllib.request.Request(API + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=120) as res:
            b = res.read()
            return res.status, (b if raw else (json.loads(b) if b else None))
    except urllib.error.HTTPError as e:
        b = e.read()
        try:
            return e.code, json.loads(b)
        except Exception:
            return e.code, b


def audio(fmt, secs=0.6, lead=0.4, tail=0.4):
    flt = f"sine=frequency=440:duration={secs},adelay={int(lead*1000)}|{int(lead*1000)},apad=pad_dur={tail}"
    return subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", flt, "-f", fmt, "-"], capture_output=True, check=True).stdout


def multipart(files):
    b = uuid.uuid4().hex
    out = b""
    for name, data in files:
        out += (f"--{b}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"{name}\"\r\n"
                f"Content-Type: application/octet-stream\r\n\r\n").encode() + data + b"\r\n"
    return out + f"--{b}--\r\n".encode(), f"multipart/form-data; boundary={b}"


def build(opts, files):
    s, p = req("POST", "/api/v1/packs", {"name": "Live Check", "theme": "Doors", "prefix": "live", **opts})
    h = {"X-Pack-Token": p["token"]}
    body, ct = multipart(files)
    req("POST", f"/api/v1/packs/{p['id']}/files", body, h, ctype=ct)
    s, b = req("POST", f"/api/v1/packs/{p['id']}/build", {}, h)
    jid = b["jobId"]
    for _ in range(240):
        s, j = req("GET", f"/api/v1/jobs/{jid}", headers=h)
        if j["status"] in ("DONE", "FAILED"):
            return p["id"], h, j
        time.sleep(1)
    return p["id"], h, j


try:
    # 1) 서버 깨우기
    t0 = time.time()
    health = None
    for _ in range(30):
        try:
            s, health = req("GET", "/api/v1/health")
            if s == 200:
                break
        except Exception:
            time.sleep(5)
    check("서버 응답", health is not None, f"{round(time.time() - t0)}초")
    check("ffmpeg 설치", health and health["ffmpeg"]["installed"])
    check("상태 저장소 Redis 연결", health and health["stateStore"] == {"kind": "redis", "ok": True}, health and health.get("stateStore"))

    # 2) 열쇠 없이 접근 차단
    s, p = req("POST", "/api/v1/packs", {"name": "Key", "theme": "T", "prefix": "key"})
    s1, _ = req("GET", f"/api/v1/packs/{p['id']}")
    s2, _ = req("GET", f"/api/v1/packs/{p['id']}/download", headers={"X-Pack-Token": "wrong"})
    check("열쇠 없거나 틀리면 403", s1 == 403 and s2 == 403, f"{s1}, {s2}")
    req("DELETE", f"/api/v1/packs/{p['id']}", headers={"X-Pack-Token": p["token"]})

    # 3) 전체 흐름: 정상 MP3 + 정상 WAV + 깨진 파일, 48kHz, MP3 사본, 페이드
    pid, h, j = build({"sampleRate": 48000, "mp3Copies": True, "fadeInMs": 10, "fadeOutMs": 50},
                      [("Door Open.mp3", audio("mp3")), ("Click.wav", audio("wav")), ("broken.wav", b"not audio")])
    check("빌드 완료", j["status"] == "DONE", j["status"] if j["status"] == "DONE" else j.get("errors"))
    ok_files = [f for f in j["files"] if f.get("file")]
    bad = [f for f in j["files"] if f["status"] == "FAILED"]
    check("정상 파일 2개 변환", len(ok_files) == 2, [f["file"] for f in ok_files])
    check("깨진 파일 걸러냄(BROKEN_AUDIO)", len(bad) == 1 and bad[0]["code"] == "BROKEN_AUDIO", bad)
    check("48kHz·16비트·스테레오", all(f["rate"] == 48000 and f["bits"] == 16 and f["channels"] == 2 for f in ok_files))
    s, meta = req("GET", f"/api/v1/packs/{pid}/metadata", headers=h)
    check("CSV·설명·태그 생성", s == 200 and meta["rows"] and meta["description"] and meta["tags"], f"태그 {meta.get('tags')}")
    check("앞뒤 무음 제거", all(r["lead_silence"] < 0.05 and r["tail_silence"] < 0.05 for r in meta["rows"]),
          [(r["lead_silence"], r["tail_silence"]) for r in meta["rows"]])
    s, pv = req("GET", f"/api/v1/packs/{pid}/preview", headers=h, raw=True)
    check("미리듣기 MP3 따로 받기", s == 200 and len(pv) > 1000, f"{s}, {len(pv) if isinstance(pv, bytes) else pv}")
    s, z = req("GET", f"/api/v1/packs/{pid}/download", headers=h, raw=True)
    names = set(zipfile.ZipFile(io.BytesIO(z)).namelist()) if s == 200 else set()
    need = {"wav/live_01_door_open.wav", "wav/live_02_click.wav", "mp3/live_01_door_open.mp3", "mp3/live_02_click.mp3",
            "list.csv", "description.txt"}
    check("ZIP 내용 누락 없음", need <= names, sorted(need - names) or f"{len(names)}개")
    check("미리듣기는 ZIP에 없음", not any("demo" in n or "preview" in n for n in names), sorted(names))
    time.sleep(2)
    s, _ = req("GET", f"/api/v1/packs/{pid}", headers=h)
    check("받은 뒤 서버에서 즉시 삭제(404)", s == 404, s)

    # 4) 앞 무음만 제거 → 뒤 무음은 남아야 함
    pid, h, j = build({"removeLeadingSilence": True, "removeTrailingSilence": False, "normalize": False},
                      [("a.wav", audio("wav"))])
    check("앞만 제거 빌드 완료", j["status"] == "DONE", j["status"] if j["status"] == "DONE" else j.get("errors"))
    s, meta = req("GET", f"/api/v1/packs/{pid}/metadata", headers=h)
    r = meta["rows"][0]
    check("앞만 제거 시 뒤 무음 유지", r["lead_silence"] < 0.05 and r["tail_silence"] > 0.3, (r["lead_silence"], r["tail_silence"]))
    req("DELETE", f"/api/v1/packs/{pid}", headers=h)

    # 5) 구간 편집 + 잡음 줄이기(강하게)
    s, p = req("POST", "/api/v1/packs", {"name": "Cut", "theme": "T", "prefix": "cut", "normalize": False,
                                          "removeLeadingSilence": False, "removeTrailingSilence": False, "denoise": "strong"})
    h = {"X-Pack-Token": p["token"]}
    body, ct = multipart([("hiss.wav", audio("wav", secs=1.0, lead=1.0, tail=1.0))])
    req("POST", f"/api/v1/packs/{p['id']}/files", body, h, ctype=ct)
    s, b = req("POST", f"/api/v1/packs/{p['id']}/build", {"cuts": {"hiss.wav": {"start": 0.5, "end": 2.5}}}, h)
    for _ in range(240):
        s, j = req("GET", f"/api/v1/jobs/{b['jobId']}", headers=h)
        if j["status"] in ("DONE", "FAILED"):
            break
        time.sleep(1)
    secs = [f for f in j.get("files", []) if f.get("file")]
    check("구간 편집 + 잡음 줄이기 빌드", j["status"] == "DONE" and bool(secs) and 1.95 < secs[0]["seconds"] < 2.05,
          secs[0]["seconds"] if secs else j.get("errors"))
    req("DELETE", f"/api/v1/packs/{p['id']}", headers=h)

except Exception as e:  # 중간에 멈춰도 결과표는 남긴다
    check("점검 중 오류", False, repr(e))
finally:
    print(f"# 실제 서버 점검 결과\n\n- 서버: {API}\n- 시각(UTC): {time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime())}\n")
    print("| 항목 | 결과 | 내용 |\n|---|---|---|")
    for n, r_, d in rows:
        print(f"| {n} | {r_} | {d.replace('|', '/')} |")
    fails = [r for r in rows if r[1] == "실패"]
    print(f"\n**합계: {len(rows) - len(fails)}/{len(rows)} 통과**")
    sys.exit(1 if fails else 0)
