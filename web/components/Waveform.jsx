// 장식용 파형 그래픽 (실제 분석 결과가 아님 — 디자인시스템 6장 규칙)
export function WaveDeco() {
  return (
    <svg className="wave-deco" viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="wg1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#b9a6ff" />
          <stop offset="1" stopColor="#a9c2ff" />
        </linearGradient>
        <linearGradient id="wg2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9cfff" />
          <stop offset="1" stopColor="#efeaff" />
        </linearGradient>
      </defs>
      <path d="M0 60 C70 10 140 120 220 70 S350 10 400 50 V300 H0Z" fill="url(#wg1)" opacity=".55" />
      <path d="M0 110 C90 60 150 170 240 120 S350 80 400 115 V300 H0Z" fill="url(#wg1)" opacity=".6" />
      <path d="M0 165 C80 130 170 210 250 170 S360 140 400 170 V300 H0Z" fill="url(#wg2)" />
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
