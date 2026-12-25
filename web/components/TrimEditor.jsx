"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Wave from "./Wave";
import { IconPlay } from "./Icons";

// 파일 구간 편집 (시안의 '편집하기' 화면): 큰 파형 위에서 시작·끝을 정하고, 고른 구간만 들어 본다.
// 실제 자르기는 서버가 빌드할 때 한다(원본은 그대로 둔다).
const STEP = 0.01;
const r2 = (n) => Math.round(n * 100) / 100;

export default function TrimEditor({ file, onSave, onClose }) {
  const dur = file.seconds || 0;
  const [start, setStart] = useState(file.trim?.start ?? 0);
  const [end, setEnd] = useState(file.trim?.end ?? dur);
  const [playing, setPlaying] = useState(false);
  const audio = useRef(null);
  const url = useRef(null);

  useEffect(() => {
    url.current = URL.createObjectURL(file.blob);
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => { audio.current?.pause(); URL.revokeObjectURL(url.current); window.removeEventListener("keydown", onKey); };
  }, [file, onClose]);

  function play() {
    if (playing) { audio.current?.pause(); setPlaying(false); return; }
    const a = audio.current || new Audio(url.current);
    audio.current = a;
    a.currentTime = start;
    a.ontimeupdate = () => { if (a.currentTime >= end) { a.pause(); setPlaying(false); } };
    a.onended = () => setPlaying(false);
    a.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }

  const len = r2(end - start);
  const whole = start <= 0.001 && end >= dur - 0.001;

  return createPortal(
    <div className="sheet-bg" role="dialog" aria-modal="true" aria-labelledby="trim-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet">
        <div className="row">
          <button className="icon-btn" onClick={onClose} aria-label="닫기">✕</button>
          <h2 id="trim-title" className="h2 ellipsis" style={{ flex: 1, textAlign: "center" }}>편집하기</h2>
          <button className="icon-btn" onClick={() => onSave(whole ? null : { start: r2(start), end: r2(end) })} aria-label="저장" style={{ color: "var(--primary)", fontWeight: 800 }}>✓</button>
        </div>
        <p className="caption ellipsis" style={{ margin: 0, textAlign: "center" }}>{file.name}</p>

        <div className="trim-wave">
          <Wave blob={file.blob} bars={90} height={90} label={`${file.name} 파형`} />
          <div className="trim-shade" style={{ left: 0, width: `${(start / dur) * 100}%` }} />
          <div className="trim-shade" style={{ left: `${(end / dur) * 100}%`, right: 0 }} />
          <div className="trim-handle" style={{ left: `${(start / dur) * 100}%` }} />
          <div className="trim-handle" style={{ left: `${(end / dur) * 100}%` }} />
        </div>

        <div className="row">
          <button className="play" onClick={play} aria-label={playing ? "멈춤" : "고른 구간 재생"} style={{ width: 52, height: 52, borderRadius: 999, background: "var(--grad)", color: "#fff" }}>
            {playing ? <span aria-hidden style={{ fontWeight: 800 }}>❚❚</span> : <IconPlay />}
          </button>
          <span className="trim-time">{start.toFixed(2)}s ~ {end.toFixed(2)}s · {len.toFixed(2)}초</span>
        </div>

        <label className="field">
          <span className="field-label">시작 {start.toFixed(2)}초</span>
          <input type="range" className="range" min={0} max={dur} step={STEP} value={start} aria-label="시작 위치"
            onChange={(e) => setStart(Math.min(r2(+e.target.value), r2(end - 0.05)))} />
        </label>
        <label className="field">
          <span className="field-label">끝 {end.toFixed(2)}초</span>
          <input type="range" className="range" min={0} max={dur} step={STEP} value={end} aria-label="끝 위치"
            onChange={(e) => setEnd(Math.max(r2(+e.target.value), r2(start + 0.05)))} />
        </label>
        <div className="chips">
          <button className="chip chip-btn-plain" onClick={() => setStart(r2(Math.max(0, start - 0.05)))}>시작 −0.05</button>
          <button className="chip chip-btn-plain" onClick={() => setStart(r2(Math.min(end - 0.05, start + 0.05)))}>시작 +0.05</button>
          <button className="chip chip-btn-plain" onClick={() => setEnd(r2(Math.max(start + 0.05, end - 0.05)))}>끝 −0.05</button>
          <button className="chip chip-btn-plain" onClick={() => setEnd(r2(Math.min(dur, end + 0.05)))}>끝 +0.05</button>
        </div>
        <p className="caption" style={{ margin: 0 }}>원본은 그대로 두고, 빌드할 때 고른 구간만 잘라요. 자동 무음 정리는 이 구간 안에서 한 번 더 해요.</p>
        <div className="row">
          <button className="btn btn-ghost" onClick={() => { setStart(0); setEnd(dur); }}>처음대로</button>
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => onSave(whole ? null : { start: r2(start), end: r2(end) })}>저장</button>
        </div>
      </div>
    </div>
  , document.body);
}
