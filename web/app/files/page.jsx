"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import cfg from "../../config/upload.json";
import { getDraft, updateDraft } from "../../lib/draft";
import { fmt } from "../../lib/vault";
import { IconFiles, IconPlay, IconAlert, IconArrow, IconPlus } from "../../components/Icons";
import Wave from "../../components/Wave";
import TrimEditor from "../../components/TrimEditor";

// UI-02 원본 파일 선택 (F-01 다중 선택·목록, F-02 미리듣기)
const MB = 1024 * 1024;
const extOf = (n) => (n.match(/\.[^.]+$/)?.[0] || "").toLowerCase();

// 브라우저가 재생할 수 있으면 길이(초)를, 아니면 null
function probeDuration(blob) {
  return new Promise((res) => {
    const url = URL.createObjectURL(blob);
    const a = new Audio();
    const done = (v) => { URL.revokeObjectURL(url); res(v); };
    a.preload = "metadata";
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration * 10) / 10 : null);
    a.onerror = () => done(null);
    setTimeout(() => done(null), 4000);
    a.src = url;
  });
}

export default function FilesPage() {
  const router = useRouter();
  const [files, setFiles] = useState(null); // null = 읽는 중
  const [notes, setNotes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(null);
  const [editing, setEditing] = useState(null);
  const [samples, setSamples] = useState([]);
  const input = useRef(null);
  const audio = useRef(null);

  useEffect(() => {
    fetch("/samples/index.json").then((r) => r.json()).then(setSamples).catch(() => setSamples([]));
    getDraft().then((d) => setFiles(d?.files || [])).catch((e) => { setFiles([]); setNotes([e.message]); });
    return () => audio.current?.pause();
  }, []);

  async function add(list) {
    setBusy(true);
    const msgs = [];
    const next = [...files];
    let total = next.reduce((a, f) => a + f.size, 0);
    for (const f of list) {
      if (!cfg.extensions.includes(extOf(f.name))) { msgs.push(`${f.name}: 지원하지 않는 형식이라 뺐어요.`); continue; }
      if (next.some((x) => x.name === f.name && x.size === f.size)) { msgs.push(`${f.name}: 이미 들어 있어요.`); continue; }
      if (next.length >= cfg.max_files_per_pack) { msgs.push(`파일은 ${cfg.max_files_per_pack}개까지라 ${f.name}은(는) 뺐어요.`); continue; }
      if (f.size > cfg.max_file_mb * MB) { msgs.push(`${f.name}: 파일 하나는 ${cfg.max_file_mb}MB까지예요.`); continue; }
      if (total + f.size > cfg.max_total_mb * MB) { msgs.push(`${f.name}: 전체 ${cfg.max_total_mb}MB를 넘어서 뺐어요.`); continue; }
      const blob = new Blob([await f.arrayBuffer()], { type: f.type || "application/octet-stream" });
      const seconds = await probeDuration(blob);
      next.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, name: f.name, size: f.size, type: f.type, ext: extOf(f.name), seconds, blob });
      total += f.size;
    }
    try {
      await updateDraft({ files: next });
      setFiles(next);
    } catch (e) { msgs.push(e.message); }
    setNotes(msgs);
    setBusy(false);
  }

  // 코드로 직접 합성한 주제별 샘플(web/public/samples)을 담는다
  async function addSamples(tp) {
    setBusy(true);
    try {
      const list = await Promise.all(tp.sounds.map(async (s) => {
        const r = await fetch(`/samples/${tp.id}/${s.file}`);
        if (!r.ok) throw new Error("샘플을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
        return new File([await r.blob()], s.file, { type: "audio/wav" });
      }));
      const d = await getDraft();
      if (!d?.prefix) await updateDraft({ name: `${tp.title} 샘플 팩`, theme: tp.theme, prefix: tp.prefix });
      setBusy(false);
      await add(list);
    } catch (e) { setNotes([e.message]); setBusy(false); }
  }

  async function saveTrim(id, trim) {
    const next = files.map((f) => (f.id === id ? { ...f, trim } : f));
    await updateDraft({ files: next });
    setFiles(next);
    setEditing(null);
  }

  async function remove(id) {
    if (playing === id) { audio.current?.pause(); setPlaying(null); }
    const next = files.filter((f) => f.id !== id);
    await updateDraft({ files: next });
    setFiles(next);
  }

  function toggle(f) {
    if (playing === f.id) { audio.current?.pause(); setPlaying(null); return; }
    audio.current?.pause();
    const url = URL.createObjectURL(f.blob);
    const a = new Audio(url);
    a.onended = () => { setPlaying(null); URL.revokeObjectURL(url); };
    a.play().then(() => setPlaying(f.id)).catch(() => { setPlaying(null); setNotes([`${f.name}: 이 폰에서는 미리 들을 수 없는 형식이에요. 변환은 서버에서 됩니다.`]); });
    audio.current = a;
  }

  if (files === null) return <p className="muted">불러오는 중…</p>;
  const total = files.reduce((a, f) => a + f.size, 0);

  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>팩에 넣을 효과음 파일을 고르고 미리 들어봅니다.</p>

      <input ref={input} type="file" multiple hidden accept={["audio/*", ...cfg.extensions].join(",")}
        onChange={(e) => { const l = [...e.target.files]; e.target.value = ""; if (l.length) add(l); }} />

      <section className="card stack-sm">
        <div className="row">
          <h2 className="h2">선택한 파일</h2>
          <span className="badge">{files.length}개 · {fmt(total)}</span>
        </div>
        <p className="caption" style={{ margin: 0 }}>최대 {cfg.max_files_per_pack}개 · 하나당 {cfg.max_file_mb}MB · 전체 {cfg.max_total_mb}MB · WAV·MP3·FLAC·OGG·M4A·AIFF</p>

        {files.length === 0 ? (
          <div className="empty" style={{ padding: "24px 8px" }}>
            <div className="empty-icon"><IconFiles /></div>
            <h2 className="h2">먼저 효과음 파일을 추가해 주세요.</h2>
            <p className="muted">여러 개를 한 번에 고를 수 있어요.</p>
          </div>
        ) : (
          <ul className="list">
            {files.map((f) => (
              <li key={f.id} className="list-row">
                <button className="play" onClick={() => toggle(f)} aria-label={playing === f.id ? `${f.name} 멈춤` : `${f.name} 재생`}>
                  {playing === f.id ? <span aria-hidden style={{ fontWeight: 800 }}>❚❚</span> : <IconPlay />}
                </button>
                <div className="list-main" title={f.name}>
                  <div className="list-title ellipsis">{f.name}</div>
                  <div className="list-sub">{f.ext.slice(1).toUpperCase()} · {fmt(f.size)}{f.seconds != null ? ` · ${f.seconds}초` : " · 길이 확인 불가"}{f.trim ? ` · ✂ ${f.trim.start}~${f.trim.end}초` : ""}</div>
                  <Wave blob={f.blob} height={22} label={`${f.name} 파형`} />
                </div>
                <div className="row-actions">
                  <button className="chip-btn" disabled={f.seconds == null} onClick={() => { audio.current?.pause(); setPlaying(null); setEditing(f); }}
                    aria-label={`${f.name} 편집`} title={f.seconds == null ? "이 형식은 폰에서 읽을 수 없어 편집할 수 없어요" : ""}>편집</button>
                  <button className="chip-btn" onClick={() => remove(f.id)} aria-label={`${f.name} 빼기`}>빼기</button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <button className="btn btn-white btn-outline btn-block" onClick={() => input.current.click()} disabled={busy || files.length >= cfg.max_files_per_pack}>
          <IconPlus /> {busy ? "담는 중…" : files.length ? "파일 더 추가" : "파일 추가"}
        </button>
        {notes.map((n, i) => <p key={i} className="notice warn"><IconAlert /> {n}</p>)}
      </section>

      {samples.length > 0 && (
        <section className="card stack-sm">
          <h2 className="h2">샘플 팩으로 시작</h2>
          <p className="caption" style={{ margin: 0 }}>녹음한 소리가 없어도 바로 시험해 볼 수 있어요. 코드로 직접 만든 소리라 판매해도 저작권 걱정이 없어요.</p>
          <div className="chips">
            {samples.map((tp) => (
              <button key={tp.id} className="chip-btn" disabled={busy || files.length >= cfg.max_files_per_pack} onClick={() => addSamples(tp)}
                aria-label={`${tp.title} 샘플 ${tp.sounds.length}개 담기`}>
                {tp.title} {tp.sounds.length}
              </button>
            ))}
          </div>
        </section>
      )}

      {editing && <TrimEditor file={editing} onClose={() => setEditing(null)} onSave={(t) => saveTrim(editing.id, t)} />}

      <p className="notice warn"><IconAlert /> 직접 제작했거나 상업적 사용 권한이 확인된 소리만 사용하세요.</p>

      <button className="btn btn-primary btn-block" disabled={!files.length || busy} onClick={() => router.push("/settings")}>
        다음: 팩 설정 <IconArrow />
      </button>
    </div>
  );
}
