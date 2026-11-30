"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { newDraft, clearDraft, progressOf } from "../lib/draft";
import { IconPlus, IconArrow } from "./Icons";

// UI-01 '이번 작업' 카드 — 만들고 있는 팩의 진행과 다음 할 일
export default function DraftCard({ draft, onChange }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);

  async function start() {
    await newDraft();
    router.push("/files");
  }

  async function discard() {
    if (!confirm) { setConfirm(true); setTimeout(() => setConfirm(false), 4000); return; }
    await clearDraft();
    setConfirm(false);
    onChange?.();
  }

  if (!draft) {
    return (
      <section className="card stack-sm" aria-labelledby="now">
        <div className="row"><h2 id="now" className="h2">이번 작업</h2><span className="badge">없음</span></div>
        <p className="muted" style={{ margin: 0 }}>효과음 파일을 골라 판매용 팩을 만들어 보세요.</p>
        <button className="btn btn-primary btn-block" onClick={start}><IconPlus /> 새 팩 만들기</button>
      </section>
    );
  }

  const { steps, next, status } = progressOf(draft);
  return (
    <section className="card stack-sm" aria-labelledby="now">
      <div className="row">
        <h2 id="now" className="h2 ellipsis">{draft.name}</h2>
        <span className={`badge ${status === "완료" ? "badge-ok" : status === "빌드 실패" ? "badge-bad" : ""}`}>{status}</span>
      </div>
      <ol className="mini-steps" aria-label="이번 작업 진행">
        {steps.map((s, i) => (
          <li key={s.key} className={s.done ? "done" : ""}>
            <span className="mini-dot" aria-hidden>{s.done ? "✓" : i + 1}</span>
            <span className="mini-label">{s.label}</span>
            <span className="mini-detail">{s.detail}</span>
          </li>
        ))}
      </ol>
      <button className="btn btn-primary btn-block" onClick={() => router.push(next.href)}>{next.label} <IconArrow /></button>
      <button className={`btn btn-ghost btn-block ${confirm ? "text-danger" : ""}`} onClick={discard}>
        {confirm ? "정말 지울까요? 한 번 더 누르면 지워져요" : "이번 작업 지우기"}
      </button>
    </section>
  );
}
