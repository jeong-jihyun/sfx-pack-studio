"use client";
import { useEffect, useState } from "react";
import { health } from "./api";

// 변환 서버 깨우기 + 상태. 잠들어 있으면 기다린 초를 보여 준다.
export function useServer() {
  const [s, setS] = useState({ state: "checking", sec: 0 });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const t0 = Date.now();
    setS({ state: "checking", sec: 0 });
    const timer = setInterval(() => alive && setS((v) => (v.state === "checking" ? { ...v, sec: Math.round((Date.now() - t0) / 1000) } : v)), 1000);
    health()
      .then((h) => alive && setS({ state: h.ffmpeg.installed ? "ok" : "noffmpeg", info: h }))
      .catch((e) => alive && setS({ state: "error", message: e.message }))
      .finally(() => clearInterval(timer));
    return () => { alive = false; clearInterval(timer); };
  }, [tick]);
  return { ...s, retry: () => setTick((n) => n + 1) };
}

export function ServerBadge({ server }) {
  const cls = server.state === "ok" ? "badge-ok" : server.state === "error" ? "badge-bad" : "";
  const text = server.state === "ok" ? "변환 서버 연결됨" : server.state === "checking" ? `서버 깨우는 중 ${server.sec}초` : server.state === "noffmpeg" ? "서버에 ffmpeg 없음" : "서버 연결 안 됨";
  return <span className={`badge ${cls}`} aria-live="polite">{text}</span>;
}
