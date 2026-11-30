// 처리 단계 (기능정의서 5. 처리 워크플로)
export const BUILD_STEPS = [
  { code: "VALIDATE", label: "입력 검증", sub: "파일과 설정 확인" },
  { code: "TRIM_SILENCE", label: "무음 정리", sub: "앞뒤 조용한 부분 자르기" },
  { code: "NORMALIZE", label: "음량 정규화", sub: "파일마다 소리 크기 맞추기" },
  { code: "CONVERT_WAV", label: "WAV 변환", sub: "16비트 WAV로 저장" },
  { code: "RENAME", label: "파일명 정리", sub: "앞글자 + 번호로 이름 바꾸기" },
  { code: "QC", label: "품질 검사", sub: "너무 짧음·작음·클리핑 확인" },
  { code: "METADATA", label: "메타데이터", sub: "CSV·설명·태그 초안" },
];

export default function Steps() {
  return (
    <ol className="list">
      {BUILD_STEPS.map((s, i) => (
        <li key={s.code} className="list-row">
          <span className="num" aria-hidden>{i + 1}</span>
          <div className="list-main">
            <div className="list-title">{s.label}</div>
            <div className="list-sub">{s.sub}</div>
          </div>
          <span className="badge">대기</span>
        </li>
      ))}
    </ol>
  );
}
