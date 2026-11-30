# 실제 서버 점검 결과

- 서버: https://sfx-pack-studio-api.onrender.com
- 시각(UTC): 2026-11-30 14:00:56

| 항목 | 결과 | 내용 |
|---|---|---|
| 서버 응답 | 통과 | 2초 |
| ffmpeg 설치 | 통과 |  |
| 상태 저장소 Redis 연결 | 통과 | {'kind': 'redis', 'ok': True} |
| 열쇠 없거나 틀리면 403 | 통과 | 403, 403 |
| 빌드 완료 | 통과 | DONE |
| 정상 파일 2개 변환 | 통과 | ['live_01_door_open.wav', 'live_02_click.wav'] |
| 깨진 파일 걸러냄(BROKEN_AUDIO) | 통과 | [{'source': 'broken.wav', 'status': 'FAILED', 'step': 'VALIDATE', 'code': 'BROKEN_AUDIO', 'message': '오디오로 읽을 수 없어요.'}] |
| 48kHz·16비트·스테레오 | 통과 |  |
| CSV·설명·태그 생성 | 통과 | 태그 ['click', 'door', 'open'] |
| 앞뒤 무음 제거 | 통과 | [(0.0, 0.001), (0.0, 0.001)] |
| 미리듣기 MP3 따로 받기 | 통과 | 200, 28076 |
| ZIP 내용 누락 없음 | 통과 | 6개 |
| 미리듣기는 ZIP에 없음 | 통과 | ['description.txt', 'list.csv', 'mp3/live_01_door_open.mp3', 'mp3/live_02_click.mp3', 'wav/live_01_door_open.wav', 'wav/ |
| 받은 뒤 서버에서 즉시 삭제(404) | 통과 | 404 |
| 앞만 제거 빌드 완료 | 통과 | DONE |
| 앞만 제거 시 뒤 무음 유지 | 통과 | (0.0, 0.4) |
| 구간 편집 + 잡음 줄이기 빌드 | 통과 | 2.0 |

**합계: 17/17 통과**
