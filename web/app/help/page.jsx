import EngineTest from "../../components/EngineTest";
import { IconAlert } from "../../components/Icons";

// UI-07 설정/도움말 — 사용 순서, 규격 안내, 권리 체크리스트, 서버 상태·엔진 시험
const FLOW = [
  ["파일", "하단 '파일' 탭에서 효과음을 고르고 미리 들어요."],
  ["팩 설정", "이름·테마·파일 이름 앞글자와 변환 옵션을 정해요."],
  ["빌드", "서버가 무음 정리·음량 맞춤·WAV 변환·품질 검사를 해요."],
  ["결과", "파일별로 들어 보고, 폰 '내 보관함'에 자동으로 담겨요."],
  ["스토어", "목록 CSV·설명·태그를 복사하거나 내려받아요."],
];
const CHECK = [
  "직접 녹음·제작했거나 상업적 사용 권한이 있는 소리인가요?",
  "다른 사람의 음악·영상에서 잘라 온 소리가 섞이지 않았나요?",
  "샘플·루프를 썼다면 그 라이선스가 재판매를 허락하나요?",
  "설명에 상표·캐릭터 이름이나 과장 표현이 없나요?",
];

export default function Page() {
  return (
    <div className="stack">
      <section className="card stack-sm">
        <h2 className="h2">사용 순서</h2>
        <ol className="list">
          {FLOW.map(([t, s], i) => (
            <li key={t} className="list-row">
              <span className="num" aria-hidden>{i + 1}</span>
              <div className="list-main"><div className="list-title">{t}</div><div className="list-sub">{s}</div></div>
            </li>
          ))}
        </ol>
      </section>

      <section className="card stack-sm">
        <h2 className="h2">변환 규격 (예시 값)</h2>
        <p className="muted" style={{ margin: 0 }}>16비트 WAV · 44.1kHz · 음량 목표 -16 LUFS · 무음 기준 -50dB · 미리듣기 MP3 최대 30초</p>
        <p className="notice warn"><IconAlert /> 판매처(AudioJungle·Pond5 등)의 최신 오디오 규격을 꼭 확인해 주세요.</p>
      </section>

      <section className="card stack-sm">
        <h2 className="h2">저작권 체크리스트</h2>
        <ul className="list">
          {CHECK.map((c) => <li key={c} className="list-row"><span className="num" aria-hidden>✓</span><div className="list-main">{c}</div></li>)}
        </ul>
      </section>

      <section className="card stack-sm">
        <h2 className="h2">파일 보관</h2>
        <p className="notice"><IconAlert /> 서버에 올린 파일은 결과를 받는 즉시 지워지고, 받지 않은 파일도 1시간 뒤 자동으로 지워져요.</p>
        <p className="notice"><IconAlert /> 결과는 이 폰의 &apos;내 보관함&apos;(300MB)에만 남아요. 아이폰은 &apos;홈 화면에 추가&apos;를 해 두면 더 안전해요.</p>
      </section>

      <details className="card">
        <summary className="h2" style={{ cursor: "pointer" }}>서버 상태·엔진 시험</summary>
        <div style={{ marginTop: 12 }}><EngineTest /></div>
      </details>
    </div>
  );
}
