"use client";
import { useEffect, useRef, useState } from "react";
import { deletePack, saveZipToDevice, fmt, QUOTA, WARN_RATIO } from "../lib/vault";
import { IconPlay, IconFiles, IconAlert } from "./Icons";

const when = (t) => { const d = new Date(t); return `${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

// 폰 안 '내 보관함' 목록 (시안 4번째 화면 목록 모양)
export default function VaultList({ packs, onChange }) {
  const [playing, setPlaying] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [ios, setIos] = useState(false);
  const audio = useRef(null);

  useEffect(() => {
    const isIos = /iP(hone|ad|od)/.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    setIos(isIos && !standalone);
    return () => audio.current?.pause();
  }, []);

  function toggle(p) {
    if (playing === p.id) { audio.current?.pause(); setPlaying(null); return; }
    audio.current?.pause();
    const url = URL.createObjectURL(p.demo);
    const a = new Audio(url);
    a.onended = () => { setPlaying(null); URL.revokeObjectURL(url); };
    a.play().catch(() => setPlaying(null));
    audio.current = a;
    setPlaying(p.id);
  }

  async function remove(id) {
    if (confirmId !== id) { setConfirmId(id); setTimeout(() => setConfirmId((c) => (c === id ? null : c)), 4000); return; }
    if (playing === id) { audio.current?.pause(); setPlaying(null); }
    await deletePack(id);
    setConfirmId(null);
    onChange?.();
  }

  const used = packs.reduce((a, p) => a + p.size, 0);
  const ratio = Math.min(1, used / QUOTA);

  return (
    <div className="stack-sm">
      <div className="row"><span className="caption">보관함 사용량</span><span className="caption">{fmt(used)} / {fmt(QUOTA)}</span></div>
      <div className="progress" role="progressbar" aria-label="보관함 사용량" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${ratio * 100}%`, background: ratio >= WARN_RATIO ? "var(--warning)" : undefined }} />
      </div>
      {ratio >= WARN_RATIO && <p className="notice warn"><IconAlert /> 보관함이 거의 찼어요. 쓰지 않는 팩을 지워 주세요.</p>}
      {ios && <p className="notice"><IconAlert /> 아이폰은 공유 버튼 → '홈 화면에 추가'를 해 두면 오래 안 열어도 보관함이 안전하게 남아요.</p>}

      {packs.length === 0 ? (
        <div className="empty" style={{ padding: "24px 8px" }}>
          <div className="empty-icon"><IconFiles /></div>
          <h2 className="h2">아직 보관한 팩이 없어요</h2>
          <p className="muted">팩을 만들면 이 폰의 보관함에 자동으로 담겨요.</p>
        </div>
      ) : (
        <ul className="list">
          {packs.map((p) => (
            <li key={p.id} className="list-row">
              <button className="play" onClick={() => toggle(p)} disabled={!p.demo}
                aria-label={playing === p.id ? `${p.name} 미리듣기 멈춤` : `${p.name} 미리듣기 재생`}>
                {playing === p.id ? <span aria-hidden style={{ fontWeight: 800 }}>❚❚</span> : <IconPlay />}
              </button>
              <div className="list-main">
                <div className="list-title ellipsis">{p.name}</div>
                <div className="list-sub">{fmt(p.size)} · 파일 {p.files?.length || 0}개 · {when(p.savedAt)}</div>
              </div>
              <button className="chip-btn" onClick={() => saveZipToDevice(p)} aria-label={`${p.name} ZIP 저장`}>저장</button>
              <button className={`chip-btn ${confirmId === p.id ? "chip-danger" : ""}`} onClick={() => remove(p.id)}>
                {confirmId === p.id ? "정말 삭제" : "삭제"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
