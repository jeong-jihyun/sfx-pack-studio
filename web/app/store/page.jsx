"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { unzipSync } from "fflate";
import { listPacks, updatePackMeta, deletePack, saveZipToDevice, savePreviewToDevice, fmt } from "../../lib/vault";
import { IconAlert, IconStore } from "../../components/Icons";

// UI-06 판매 자료 (F-10) — CSV 미리보기·내보내기, 상품 설명 초안, 태그. 마켓 업로드는 직접(F-12 제외).
const COLS = [
  { key: "file", label: "파일" },
  { key: "seconds", label: "길이(초)" },
  { key: "peak_db", label: "최대(dB)" },
  { key: "issues", label: "주의" },
];

function toCsv(rows) {
  if (!rows.length) return "";
  const keys = Object.keys(rows[0]);
  const esc = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + [keys.join(","), ...rows.map((r) => keys.map((k) => esc(r[k])).join(","))].join("\n");
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function StorePage() {
  const [packs, setPacks] = useState(undefined);
  const [sel, setSel] = useState(null);
  const [desc, setDesc] = useState("");
  const [tags, setTags] = useState([]);
  const [newTag, setNewTag] = useState("");
  const [copied, setCopied] = useState("");
  const [saved, setSaved] = useState(true);
  const [contents, setContents] = useState(null);
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => {
    listPacks().then((all) => {
      const usable = all.filter((p) => p.meta?.rows?.length);
      setPacks(usable);
      if (usable[0]) pick(usable[0]);
    }).catch(() => setPacks([]));
  }, []);

  function pick(p) {
    setSel(p);
    setConfirmDel(false);
    setContents(null);
    p.zip?.arrayBuffer().then((ab) => {
      try {
        const all = Object.keys(unzipSync(new Uint8Array(ab)));
        setContents({ wav: all.filter((n) => n.startsWith("wav/")).length, mp3: all.filter((n) => n.startsWith("mp3/")).length,
          csv: all.includes("list.csv"), desc: all.includes("description.txt"), demo: all.includes("demo.mp3") });
      } catch { setContents(null); }
    });
    setDesc(p.meta.description || "");
    setTags(p.meta.tags || []);
    setSaved(true);
  }

  async function persist(nextDesc = desc, nextTags = tags) {
    await updatePackMeta(sel.id, { description: nextDesc, tags: nextTags });
    setSaved(true);
  }

  async function copy(label, text) {
    try { await navigator.clipboard.writeText(text); setCopied(label === "설명" ? "설명을 복사했어요." : "태그를 복사했어요."); }
    catch { setCopied("복사가 막혀 있어요. 길게 눌러 직접 복사해 주세요."); }
    setTimeout(() => setCopied(""), 2500);
  }

  function addTag() {
    const t = newTag.trim().toLowerCase();
    if (!t || tags.includes(t)) { setNewTag(""); return; }
    const next = [...tags, t];
    setTags(next); setNewTag(""); persist(desc, next);
  }

  if (packs === undefined) return <p className="muted">불러오는 중…</p>;
  if (!packs.length || !sel) {
    return (
      <section className="card empty">
        <div className="empty-icon"><IconStore /></div>
        <h2 className="h2">빌드가 끝나면 판매 자료가 만들어져요.</h2>
        <p className="muted">파일 고르기 → 팩 설정 → 빌드를 마치면 목록 CSV·설명·태그 초안이 여기에 나와요.</p>
        <Link href="/home" className="btn btn-primary btn-block">홈으로</Link>
      </section>
    );
  }

  const rows = sel.meta.rows;
  const warns = sel.meta.warnings || [];

  return (
    <div className="stack">
      {packs.length > 1 && (
        <label className="field">
          <span className="field-label">어느 팩의 자료를 볼까요?</span>
          <select className="input" value={sel.id} onChange={(e) => pick(packs.find((p) => p.id === e.target.value))}>
            {packs.map((p) => <option key={p.id} value={p.id}>{p.name} · {new Date(p.savedAt).toLocaleDateString("ko-KR")}</option>)}
          </select>
        </label>
      )}

      <section className="card stack-sm">
        <div className="row"><h2 className="h2">판매용 ZIP</h2><span className="badge">{fmt(sel.zip?.size || 0)}</span></div>
        {contents && (
          <p className="muted" style={{ margin: 0 }}>
            WAV {contents.wav}개{contents.mp3 ? ` · MP3 ${contents.mp3}개` : ""}{contents.csv ? " · 목록 CSV" : ""}{contents.desc ? " · 설명" : ""}
          </p>
        )}
        <button className="btn btn-white btn-outline btn-block" onClick={() => saveZipToDevice(sel)}>ZIP을 폰 파일로 저장</button>
        {sel.demo && (
          <>
            <p className="caption" style={{ margin: 0 }}>미리듣기 MP3는 ZIP에 넣지 않고 판매처에 따로 올려요.{sel.meta?.preview?.watermarked ? " (워터마크 포함)" : " (워터마크 없음)"}</p>
            <button className="btn btn-white btn-outline btn-block" onClick={() => savePreviewToDevice(sel)}>미리듣기 MP3 저장</button>
          </>
        )}
        <button className={`btn btn-ghost btn-block ${confirmDel ? "text-danger" : ""}`} onClick={async () => {
          if (!confirmDel) { setConfirmDel(true); setTimeout(() => setConfirmDel(false), 4000); return; }
          await deletePack(sel.id);
          const rest = packs.filter((p) => p.id !== sel.id);
          setPacks(rest);
          if (rest[0]) pick(rest[0]); else setSel(null);
        }}>{confirmDel ? "정말 지울까요? 한 번 더 누르면 보관함에서 지워져요" : "이 팩을 보관함에서 지우기"}</button>
      </section>

      <section className="card stack-sm">
        <div className="row"><h2 className="h2">목록 CSV</h2><span className="badge">{rows.length}개 파일</span></div>
        <div className="table-wrap" tabIndex={0} aria-label="목록 CSV 미리보기">
          <table className="table">
            <thead><tr>{COLS.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.file}>{COLS.map((c) => <td key={c.key}>{String(r[c.key] ?? "") || "-"}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <button className="btn btn-white btn-outline btn-block" onClick={() => download(`${sel.prefix || "sfx"}_list.csv`, toCsv(rows), "text/csv;charset=utf-8")}>CSV 내려받기</button>
      </section>

      <section className="card stack-sm">
        <div className="row"><h2 className="h2">상품 설명 초안</h2>{!saved && <span className="caption">저장 안 됨</span>}</div>
        <textarea className="input textarea" rows={6} value={desc} aria-label="상품 설명 초안"
          onChange={(e) => { setDesc(e.target.value); setSaved(false); }} onBlur={() => persist()} />
        {warns.map((w, i) => <p key={i} className="notice warn"><IconAlert /> {w}</p>)}
        <button className="btn btn-white btn-outline btn-block" onClick={() => copy("설명", desc)}>설명 복사</button>
      </section>

      <section className="card stack-sm">
        <h2 className="h2">태그</h2>
        <div className="chips">
          {tags.map((t) => (
            <button key={t} className="chip chip-btn-plain chip-remove" onClick={() => { const n = tags.filter((x) => x !== t); setTags(n); persist(desc, n); }} aria-label={`태그 ${t} 지우기`}>
              {t} <span aria-hidden>×</span>
            </button>
          ))}
          {!tags.length && <span className="muted">태그가 없어요. 아래에서 추가해 주세요.</span>}
        </div>
        <div className="row">
          <input className="input" style={{ flex: 1 }} value={newTag} placeholder="태그 추가 (예: door)" autoCapitalize="none"
            onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTag()} aria-label="새 태그" />
          <button className="chip-btn" onClick={addTag}>추가</button>
        </div>
        <button className="btn btn-white btn-outline btn-block" onClick={() => copy("태그", tags.join(", "))}>태그 복사</button>
      </section>

      {copied && <p className="toast" role="status">{copied}</p>}

      <p className="notice warn"><IconAlert /> 마켓(AudioJungle·Pond5 등) 등록·업로드는 직접 하셔야 해요. 판매처의 최신 규격도 꼭 확인해 주세요.</p>
    </div>
  );
}
