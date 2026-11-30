// 처리 단계 (기능정의서 5. 처리 워크플로) — 서버 JobStep 코드와 같음
export const BUILD_STEPS = [
  { code: "VALIDATE", label: "입력 검증", sub: "실제로 재생되는 오디오인지 확인" },
  { code: "TRIM_SILENCE", label: "무음 정리", sub: "앞뒤 조용한 부분 자르기" },
  { code: "NORMALIZE", label: "음량 정규화", sub: "파일마다 소리 크기 맞추기" },
  { code: "CONVERT_WAV", label: "WAV 변환", sub: "16비트 WAV로 저장" },
  { code: "RENAME", label: "파일명 정리", sub: "앞글자 + 번호로 이름 바꾸기" },
  { code: "QC", label: "품질 검사", sub: "너무 짧음·작음·클리핑 확인" },
  { code: "PREVIEW_MP3", label: "미리듣기 MP3", sub: "검토용 짧은 MP3 만들기" },
  { code: "METADATA", label: "메타데이터", sub: "CSV·설명·태그 초안" },
];

const STATUS = {
  PENDING: { text: "대기", cls: "" },
  RUNNING: { text: "진행 중", cls: "is-running" },
  DONE: { text: "완료", cls: "is-done" },
  FAILED: { text: "실패", cls: "is-failed" },
  SKIPPED: { text: "건너뜀", cls: "" },
};

// statuses: { CODE: "DONE" | ... } 를 주면 상태를 표시
export default function Steps({ statuses }) {
  return (
    <ol className="list">
      {BUILD_STEPS.map((s, i) => {
        const st = STATUS[statuses?.[s.code] || "PENDING"];
        return (
          <li key={s.code} className={`list-row ${st.cls}`}>
            <span className="num" aria-hidden>{st.cls === "is-done" ? "✓" : st.cls === "is-failed" ? "!" : i + 1}</span>
            <div className="list-main">
              <div className="list-title">{s.label}</div>
              <div className="list-sub">{s.sub}</div>
            </div>
            <span className="badge">{st.text}</span>
          </li>
        );
      })}
    </ol>
  );
}
