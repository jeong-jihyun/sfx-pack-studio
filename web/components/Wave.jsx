"use client";
import { useEffect, useState } from "react";

// 실제 소리를 읽어 그리는 파형 (장식이 아님). 폰이 못 읽는 형식이면 '파형 없음'.
const cache = new WeakMap();
let ctx = null;

async function peaksOf(blob, bars) {
  if (cache.has(blob)) return cache.get(blob);
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  ctx = ctx || new Ctx();
  const buf = await new Promise((res, rej) => {
    blob.arrayBuffer().then((ab) => {
      const p = ctx.decodeAudioData(ab, res, rej);
      if (p?.then) p.then(res, rej);
    }, rej);
  });
  const data = buf.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / bars));
  const out = [];
  for (let i = 0; i < bars; i++) {
    let m = 0;
    for (let j = i * step, end = Math.min(data.length, (i + 1) * step); j < end; j++) { const v = Math.abs(data[j]); if (v > m) m = v; }
    out.push(m);
  }
  cache.set(blob, out);
  return out;
}

export default function Wave({ blob, bars = 60, height = 28, tone = "primary", label }) {
  const [peaks, setPeaks] = useState(undefined);
  useEffect(() => {
    let alive = true;
    if (!blob) { setPeaks(null); return; }
    peaksOf(blob, bars).then((p) => alive && setPeaks(p)).catch(() => alive && setPeaks(null));
    return () => { alive = false; };
  }, [blob, bars]);

  if (peaks === undefined) return <div className="wave wave-loading" style={{ height }} aria-hidden />;
  if (!peaks) return <div className="wave wave-none" style={{ height }}>파형 없음</div>;
  const max = Math.max(...peaks, 0.0001);
  const w = 100 / peaks.length;
  return (
    <svg className={`wave wave-${tone}`} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ height }} role="img" aria-label={label || "파형"}>
      {peaks.map((p, i) => {
        const hgt = Math.max(1, (p / max) * (height - 2));
        return <rect key={i} x={i * w + w * 0.15} width={w * 0.7} y={(height - hgt) / 2} height={hgt} rx={0.4} />;
      })}
    </svg>
  );
}
