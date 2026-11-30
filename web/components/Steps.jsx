// UI-04 처리 단계 (기능정의서 5. 처리 워크플로)
export const BUILD_STEPS = [
  { code: "VALIDATE", label: "입력 검증" },
  { code: "TRIM_SILENCE", label: "무음 정리" },
  { code: "NORMALIZE", label: "음량 정규화" },
  { code: "CONVERT_WAV", label: "WAV 변환" },
  { code: "RENAME", label: "파일명 정리" },
  { code: "QC", label: "품질 검사" },
  { code: "METADATA", label: "메타데이터" },
];

export default function Steps() {
  return (
    <ol className="steps">
      {BUILD_STEPS.map((s, i) => (
        <li key={s.code} className="step">
          <span className="step-dot" aria-hidden>{i + 1}</span>
          <span className="step-label">{s.label}</span>
          <span className="badge">대기</span>
        </li>
      ))}
    </ol>
  );
}
