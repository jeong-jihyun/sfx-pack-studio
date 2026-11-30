# SFX Studio (sfx-pack-studio)

직접 만든 효과음을 판매용 팩으로 정리하는 모바일 웹앱입니다. 원본: [sfx-sound-pack-store](https://github.com/jeong-jihyun/sfx-sound-pack-store) (PRJ-0004)

- `web/` 화면 (Next.js) → Vercel: https://sfx-pack-studio.vercel.app
- `server/` 변환 서버 (FastAPI + 기존 `sfx_builder` + ffmpeg) → Render 무료
- `docs/` 설계 문서 사본

## 규칙
- 올린 파일은 결과를 내려받는 즉시 서버에서 삭제합니다(보관 없음).
- 마켓(AudioJungle/Pond5) 자동 로그인·자동 업로드 기능은 없습니다. 업로드는 직접 하세요.
- 규격 숫자는 `server/sfx_builder/settings.json` 에만 둡니다. 값은 예시이니 판매처 공식 안내를 확인하세요.

## 사용 순서
1. **파일**: 효과음을 여러 개 고르고 미리 듣기 (최대 30개·하나 20MB·전체 150MB)
2. **팩 설정**: 이름·테마·파일 이름 앞글자, 무음 제거·음량 맞춤·MP3 미리듣기, 권리 확인
3. **빌드**: 서버가 검증 → 무음 정리 → 음량 정규화 → 16비트 WAV → 파일명 정리 → 품질 검사 → 미리듣기 MP3 → 메타데이터
4. **결과**: 통과·주의·실패, 파일별 재생, ZIP 저장. 결과는 폰 '내 보관함'(300MB)에 자동 보관
5. **스토어**: 목록 CSV 내려받기, 설명·태그 고치고 복사 (마켓 업로드는 직접)

## 개발 단계
| 단계 | 내용 | 상태 |
|---|---|---|
| 1 | 뼈대·디자인(시안 이미지의 보라 그라데이션) | 완료 |
| 2 | 변환 엔진 서버(Render) + 폰 '내 보관함' | 완료 |
| 3 | 홈 '이번 작업' 카드 | 완료 |
| 4 | 파일 고르기·미리듣기 | 완료 |
| 5 | 팩 설정·입력 검증 | 완료 |
| 6 | 빌드 진행 표시(다른 화면에 다녀와도 이어 보기) | 완료 |
| 7 | 품질 검사·MP3 미리듣기 | 완료 |
| 8 | 결과·파일별 재생·ZIP·보관함 | 완료 |
| 9 | 판매 자료(CSV·설명·태그)·도움말 | 완료 |
| 10 | 320/390/430px 점검·처음부터 끝까지 시험·문서 정리 | 완료 |

## 디자인
- 기준: `docs/효과음(SFX) 팩 판매.png` 시안 (보라 그라데이션, 둥근 카드, 알약 버튼)
- 색·간격 값: `web/app/globals.css` 맨 위 `:root` (디자인시스템 문서 v1.0의 파랑 대신 시안의 보라 #6A4FF5 사용)

## 설정 값 (숫자는 여기서만 바꿈)
- 변환 규격·서버 제한: `server/sfx_builder/settings.json`
- 화면의 파일 제한: `web/config/upload.json` (서버 값과 같게)
- 폰 보관함 용량: `web/config/vault.json`

## 한계 (솔직하게)
- 무료 서버라 15분 쉬면 잠들고, 깨우는 데 30초~1분 걸립니다.
- 보관함은 그 폰·그 브라우저에만 있습니다. 브라우저 데이터를 지우면 함께 사라집니다.
- 소리를 사람 귀로 들어 품질을 확인하지는 않았습니다. 규격 값은 예시이며 판매처 공식 안내와 대조하지 않았습니다.

## 실행
```
cd web && npm install && npm run dev
cd server && pip install -r requirements.txt && uvicorn app.main:app --reload
cd server && python -m pytest -q
```
