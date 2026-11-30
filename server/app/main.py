"""SFX Studio 변환 서버 (Render 무료 등급).

1단계: 서버 상태 확인만 제공. 2단계에서 팩 생성·빌드·내려받기 API를 붙인다.
파일 보관 규칙: 결과를 내려받는 즉시 원본·결과 모두 삭제(보관 없음).
마켓 자동 로그인·자동 업로드 기능은 만들지 않는다.
"""
import os
import shutil
import subprocess

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from sfx_builder import core

app = FastAPI(title="SFX Studio API", version="0.1.0")

# 허용 주소는 환경변수로만 관리 (쉼표 구분). 기본값은 Vercel 주소 패턴.
origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
)


def ffmpeg_version():
    if not shutil.which("ffmpeg"):
        return None
    out = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout
    return out.splitlines()[0] if out else "unknown"


@app.get("/api/v1/health")
def health():
    ver = ffmpeg_version()
    return {
        "status": "ok",
        "ffmpeg": {"installed": ver is not None, "version": ver},
        "settings": {k: v for k, v in core.load_settings().items() if not k.startswith("_")},
        "retention": "결과를 내려받으면 즉시 삭제",
    }
