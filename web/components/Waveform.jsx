// 장식용 파형 그래픽 (실제 분석 결과가 아님 — 디자인시스템 6장 규칙)
export function WaveDeco() {
  return (
    <svg className="wave-deco" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="wg" x1="0" x2="1">
          <stop offset="0" stopColor="#8b6cff" stopOpacity=".55" />
          <stop offset="1" stopColor="#5b8cff" stopOpacity=".45" />
        </linearGradient>
      </defs>
      <path d="M0 70 C60 20 120 110 200 60 S330 20 400 70 V120 H0Z" fill="url(#wg)" opacity=".5" />
      <path d="M0 85 C80 50 140 120 220 80 S340 50 400 90 V120 H0Z" fill="url(#wg)" opacity=".7" />
    </svg>
  );
}

const HEIGHTS = [6, 10, 7, 14, 9, 18, 12, 22, 15, 26, 18, 14, 20, 11, 16, 9];
export function HeroBars() {
  return (
    <span className="hero-bars" aria-hidden>
      {HEIGHTS.map((h, i) => <i key={i} style={{ height: h }} />)}
    </span>
  );
}
