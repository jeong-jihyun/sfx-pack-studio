# SFX Studio (sfx-pack-studio)

직접 만든 효과음을 판매용 팩으로 정리하는 모바일 웹앱입니다. 원본: [sfx-sound-pack-store](https://github.com/jeong-jihyun/sfx-sound-pack-store) (PRJ-0004)

- `web/` 화면 (Next.js) → Vercel: https://sfx-pack-studio.vercel.app
- `server/` 변환 서버 (FastAPI + 기존 `sfx_builder` + ffmpeg) → Render 무료
- `docs/` 설계 문서 사본

## 규칙
- 올린 파일은 결과를 내려받는 즉시 서버에서 삭제합니다(보관 없음).
- 마켓(AudioJungle/Pond5) 자동 로그인·자동 업로드 기능은 없습니다. 업로드는 직접 하세요.
- 규격 숫자는 `server/sfx_builder/settings.json` 에만 둡니다. 값은 예시이니 판매처 공식 안내를 확인하세요.

## 개발 단계
| 단계 | 내용 | 상태 |
|---|---|---|
| 1 | 뼈대·디자인 토큰·하단 탭 | 완료 |
| 2 | 변환 엔진(Render 서버) | |
| 3 | 홈 대시보드 | |
| 4 | 파일 선택·미리듣기 | |
| 5 | 팩 설정·입력 검증 | |
| 6 | 빌드 단계 표시·파일명 정리 | |
| 7 | 품질 검사·MP3 미리듣기 | |
| 8 | 결과·ZIP 내려받기·즉시 삭제 | |
| 9 | 판매 자료·도움말 | |
| 10 | 모바일 QA·접근성·정리 | |

## 실행
```
cd web && npm install && npm run dev
cd server && pip install -r requirements.txt && uvicorn app.main:app --reload
cd server && python -m pytest -q
```
