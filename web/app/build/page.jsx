"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { unzipSync } from "fflate";
import Steps from "../../components/Steps";
import Wave from "../../components/Wave";
import { getDraft, updateDraft, clearDraft, getWatermark } from "../../lib/draft";
import { createPack, uploadFiles, uploadWatermark, startBuild, getJob, getMetadata, fetchPreview, fetchZip, HELP } from "../../lib/api";
import { savePack, getPack, saveZipToDevice, fmt } from "../../lib/vault";
import { useServer, ServerBadge } from "../../lib/useServer";
import { IconAlert, IconArrow, IconPlay, IconBuild, IconPlus } from "../../components/Icons";

// UI-04 빌드/검사 (F-04~F-09, F-11) + UI-05 결과/미리듣기
const STEP_TEXT = {
  VALIDATE: "파일이 실제로 재생되는지 확인하고 있어요",
  TRIM_SILENCE: "앞뒤 조용한 부분을 자르고 있어요",
  NORMALIZE: "파일마다 소리 크기를 맞추고 있어요",
  CONVERT_WAV: "16비트 WAV로 바꾸고 있어요",
  QC: "짧음·작음·클리핑·무음을 검사하고 있어요",
  PREVIEW_MP3: "미리듣기 MP3를 만들고 있어요",
  METADATA: "CSV·설명·태그를 만들고 ZIP으로 묶고 있어요",
};
const fmtRate = (f) => (f?.rate ? `${(f.rate / 1000).toFixed(1)}kHz·${f.bits}bit·${f.channels === 1 ? "모노" : "스테레오"}` : "");

export default function BuildPage() {
  const router = useRouter();
  const server = useServer();
  const [d, setD] = useState(undefined); // undefined = 읽는 중, null = 작업 없음
  const [job, setJob] = useState(null);
  const [phase, setPhase] = useState("idle"); // idle | uploading | building | saving | done | failed
  const [err, setErr] = useState(null); // { message, code }
  const [note, setNote] = useState("");
  const [wavs, setWavs] = useState({});
  const [playing, setPlaying] = useState(null);
  const audio = useRef(null);
  const alive = useRef(true);
  const retried = useRef(false);

  const openResult = useCallback(async (draft) => {
    const rec = draft.build?.vaultId ? await getPack(draft.build.vaultId) : null;
    const zip = rec?.zip || draft.build?.zip;
    if (!zip) return;
    try {
      const out = unzipSync(new Uint8Array(await zip.arrayBuffer()));
      const m = {};
      for (const [n, bytes] of Object.entries(out)) {
        if (n.endsWith(".wav")) m[n.replace(/^wav\//, "")] = new Blob([bytes], { type: "audio/wav" });
      }
      if (rec?.demo) m.__demo = rec.demo;
      setWavs(m);
    } catch { /* 미리듣기 없이 결과만 보여 줌 */ }
  }, []);

  const fail = useCallback(async (message, code, extra = {}) => {
    setErr({ message, code }); setPhase("failed");
    setD(await updateDraft({ build: { status: "FAILED", message, code, ...extra } }));
  }, []);

  // 서버에 올리고 빌드 시작 (files: 이번에 넣을 파일)
  const run = useCallback(async (draft, files) => {
    setErr(null); setJob(null); setWavs({});
    setPhase("uploading");
    const pack = await createPack({ name: draft.name, theme: draft.theme, prefix: draft.prefix, ...draft.options });
    const up = await uploadFiles(pack.id, pack.token, files.map((f) => new File([f.blob], f.name, { type: f.type || "application/octet-stream" })));
    if (up.rejected.length) setNote(`서버가 뺀 파일: ${up.rejected.map((r) => `${r.name}(${r.message})`).join(", ")}`);
    if (!up.added.length) throw Object.assign(new Error("올릴 수 있는 오디오 파일이 없어요."), { code: "UNSUPPORTED_MEDIA_TYPE" });
    const wm = draft.options.createPreviewMp3 ? await getWatermark() : null;
    if (wm) await uploadWatermark(pack.id, pack.token, wm.blob, wm.name);
    const cuts = Object.fromEntries(files.filter((f) => f.trim).map((f) => [f.name, f.trim])); // 편집한 구간
    const { jobId } = await startBuild(pack.id, pack.token, cuts);
    const next = await updateDraft({ build: { status: "RUNNING", packId: pack.id, token: pack.token, jobId, progress: 0, fileIds: files.map((f) => f.id) } });
    setD(next);
    return next.build;
  }, []);

  // 진행 조회 (페이지를 떠났다 돌아와도 이어서 본다)
  const poll = useCallback(async (b) => {
    setPhase("building");
    let finalJob = null;
    for (;;) {
      if (!alive.current) return;
      let j;
      try { j = await getJob(b.jobId, b.token); } catch (e) {
        if (e.code === "NETWORK" || e.code === "TIMEOUT") { await new Promise((r) => setTimeout(r, 3000)); continue; } // 잠깐 끊긴 연결은 다시 시도
        return recover(e.message, e.code);
      }
      setJob(j);
      if (j.status === "DONE") { finalJob = j; break; }
      if (j.status === "FAILED") {
        const last = j.errors[j.errors.length - 1] || {};
        return recover(last.message || "변환에 실패했어요.", last.code || "AUDIO_PROCESSING_FAILED", { steps: j.steps, files: j.files });
      }
      await new Promise((r) => setTimeout(r, 800));
    }
    // 끝: 메타데이터 → ZIP 받기(서버 즉시 삭제) → 폰 보관함
    setPhase("saving");
    const cur = await getDraft();
    try {
      const meta = await getMetadata(b.packId, b.token);
      const preview = meta.preview?.made ? await fetchPreview(b.packId, b.token) : null; // ZIP보다 먼저 받기
      const zipBlob = await fetchZip(b.packId, b.token);
      const build = { status: "DONE", packId: b.packId, progress: 100, meta, steps: finalJob.steps, files: finalJob.files, fileIds: b.fileIds };
      try {
        const rec = await savePack({ id: b.packId, name: cur.name, theme: cur.theme, prefix: cur.prefix, zipBlob, meta, preview,
          files: meta.rows.map((r) => ({ file: r.file, source: r.source, seconds: r.seconds, issues: r.issues })) });
        build.vaultId = rec.id;
      } catch (e) {
        build.zip = zipBlob; // 보관함이 가득 차도 결과는 잃지 않게
        setNote(e.message);
      }
      const next = await updateDraft({ build });
      setD(next);
      await openResult(next);
      setPhase("done");
    } catch (e) {
      recover(e.message, e.code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openResult]);

  // 서버가 재시작돼 파일이 사라졌으면, 폰에 남은 파일로 한 번 자동으로 다시 만든다
  async function recover(message, code, extra) {
    const lost = ["FILES_LOST", "JOB_NOT_FOUND", "PACK_NOT_FOUND"].includes(code);
    if (lost && !retried.current) {
      retried.current = true;
      setNote("서버가 쉬었다 다시 켜졌어요. 폰에 있는 파일로 자동으로 다시 만들고 있어요.");
      try {
        const draft = await getDraft();
        const ids = draft.build?.fileIds;
        const files = ids ? draft.files.filter((f) => ids.includes(f.id)) : draft.files;
        const b = await run(draft, files.length ? files : draft.files);
        return poll(b);
      } catch (e) { return fail(e.message, e.code); }
    }
    return fail(message, code, extra);
  }

  useEffect(() => {
    alive.current = true;
    getDraft().then(async (draft) => {
      setD(draft);
      if (draft?.build?.status === "RUNNING" && draft.build.jobId) poll(draft.build);
      else if (draft?.build?.status === "DONE") { await openResult(draft); setPhase("done"); }
      else if (draft?.build?.status === "FAILED") { setErr({ message: draft.build.message || "", code: draft.build.code }); setPhase("failed"); }
    });
    return () => { alive.current = false; audio.current?.pause(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start(onlyIds) {
    retried.current = false;
    setNote("");
    try {
      const files = onlyIds ? d.files.filter((f) => onlyIds.includes(f.id)) : d.files;
      const b = await run(d, files);
      poll(b);
    } catch (e) {
      fail(e.message, e.code);
    }
  }

  // 실패한 파일을 빼고 다시 빌드
  function rebuildWithoutFailed() {
    const failedNames = new Set((job?.files || d.build?.files || []).filter((f) => f.status === "FAILED").map((f) => f.source));
    const keep = d.files.filter((f) => !failedNames.has(f.name));
    if (keep.length) start(keep.map((f) => f.id));
  }

  function toggle(key, blob) {
    if (!blob) return;
    if (playing === key) { audio.current?.pause(); setPlaying(null); return; }
    audio.current?.pause();
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    a.onended = () => { setPlaying(null); URL.revokeObjectURL(url); };
    a.play().then(() => setPlaying(key)).catch(() => setPlaying(null));
    audio.current = a;
  }

  async function newPack() {
    await clearDraft();
    router.push("/home");
  }

  if (d === undefined) return <p className="muted">불러오는 중…</p>;
  if (d === null) return <EmptyBuild text="만들고 있는 팩이 없어요." href="/home" cta="홈으로" />;
  if (!d.files?.length) return <EmptyBuild text="파일을 먼저 골라 주세요." href="/files" cta="파일 고르러 가기" />;
  if (!d.settingsDone) return <EmptyBuild text="팩 설정을 먼저 마쳐 주세요." href="/settings" cta="팩 설정하러 가기" />;

  const busy = ["uploading", "building", "saving"].includes(phase);
  const statuses = Object.fromEntries((job?.steps || d.build?.steps || []).map((s) => [s.code, s.status]));
  const progress = phase === "done" ? 100 : job?.progress ?? d.build?.progress ?? 0;
  const rows = d.build?.meta?.rows || [];
  const jobFiles = job?.files || d.build?.files || [];
  const failedFiles = jobFiles.filter((f) => f.status === "FAILED");
  const fileInfo = Object.fromEntries(jobFiles.filter((f) => f.file).map((f) => [f.file, f]));
  const original = (source) => d.files.find((f) => f.name === source)?.blob;
  const warnCount = rows.filter((r) => r.issues).length;
  const result = phase === "done" && d.build?.status === "DONE";
  const nowText = phase === "uploading" ? "파일을 서버로 올리고 있어요"
    : phase === "saving" ? "결과를 받아 폰 보관함에 담고 있어요"
    : job?.currentStep ? STEP_TEXT[job.currentStep] : job?.status === "QUEUED" ? "앞 작업이 끝나기를 기다리고 있어요" : "";

  return (
    <div className="stack">
      <section className="card stack-sm">
        <div className="row"><h2 className="h2 ellipsis">{d.name}</h2><ServerBadge server={server} /></div>
        <p className="muted" style={{ margin: 0 }}>{d.theme} · 앞글자 {d.prefix} · 파일 {d.files.length}개 ({fmt(d.files.reduce((a, f) => a + f.size, 0))})</p>
        {server.state === "checking" && <p className="caption" style={{ margin: 0 }}>무료 서버라 잠들어 있으면 깨우는 데 30초~1분 걸려요.</p>}
        {server.state === "error" && <p className="notice warn"><IconAlert /> {server.message} <button className="chip-btn" onClick={server.retry}>다시 연결</button></p>}
        {!result && (
          <button className="btn btn-primary btn-block" onClick={() => start()} disabled={busy || server.state !== "ok"}>
            {phase === "uploading" ? "파일 올리는 중…" : phase === "building" ? "변환 중…" : phase === "saving" ? "보관함에 담는 중…" : phase === "failed" ? "전체 다시 빌드하기" : "빌드 시작"}
          </button>
        )}
        {phase === "failed" && failedFiles.length > 0 && failedFiles.length < d.files.length && (
          <button className="btn btn-white btn-outline btn-block" onClick={rebuildWithoutFailed} disabled={busy}>실패한 파일 {failedFiles.length}개 빼고 다시 빌드</button>
        )}
        {busy && <p className="caption" style={{ margin: 0 }}>다른 화면에 다녀와도 이어서 보여 드려요.</p>}
        {note && <p className="notice"><IconAlert /> {note}</p>}
        {err && (
          <div className="error-box" role="alert">
            <strong>왜 안 됐나요?</strong> {err.message}
            {HELP[err.code] && <><br /><strong>어떻게 하나요?</strong> {HELP[err.code]}</>}
          </div>
        )}
      </section>

      {(busy || job || d.build) && (
        <section className="card stack-sm" aria-live="polite">
          <div className="row"><h2 className="h2">진행 상황</h2><strong>{progress}%</strong></div>
          <div className="progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>
          {busy && nowText && <p className="now-doing">{nowText}{job?.currentFile ? ` · ${job.currentFile}` : ""}</p>}
          {!result && <Steps statuses={statuses} />}
          {!result && failedFiles.length > 0 && (
            <ul className="list">
              {failedFiles.map((f, i) => (
                <li key={i} className="list-row"><span className="num num-bad" aria-hidden>!</span>
                  <div className="list-main"><div className="list-title ellipsis">{f.source}</div><div className="list-sub">{f.message}{HELP[f.code] ? ` → ${HELP[f.code]}` : ""}</div></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {result && (
        <>
          <section className="card stack-sm" aria-labelledby="res">
            <h2 id="res" className="h2">결과</h2>
            <div className="stats">
              <div><strong>{rows.length - warnCount}</strong><span>통과</span></div>
              <div><strong>{warnCount}</strong><span>주의</span></div>
              <div><strong>{failedFiles.length}</strong><span>실패</span></div>
            </div>
            {wavs.__demo && (
              <button className="btn btn-white btn-outline btn-block" onClick={() => toggle("__demo", wavs.__demo)}>
                {playing === "__demo" ? "❚❚ 미리듣기 멈춤" : <><IconPlay /> 팩 미리듣기 MP3 재생</>}
              </button>
            )}
            {d.build.meta?.preview?.made && (d.build.meta.preview.watermarked
              ? <p className="notice"><IconAlert /> 미리듣기에 워터마크를 겹쳤어요. 판매처에는 ZIP과 따로 올리세요.</p>
              : <p className="notice warn"><IconAlert /> 미리듣기에 워터마크가 없어요. AudioJungle에 내려면 팩 설정에서 워터마크를 넣고 다시 빌드하세요.</p>)}
            <p className="caption" style={{ margin: 0 }}>파일마다 &apos;전&apos;(원본)과 &apos;후&apos;(변환 결과)를 들어 비교할 수 있어요.</p>
            <ul className="list">
              {rows.map((r) => {
                const before = original(r.source);
                return (
                  <li key={r.file} className="result-row">
                    <div className="row">
                      <div className="list-main" title={r.file}>
                        <div className="list-title ellipsis">{r.file}</div>
                        <div className="list-sub">{r.seconds}초 · 최대 {r.peak_db}dB · {fmtRate(fileInfo[r.file] || r)}</div>
                      </div>
                      <span className={`badge ${r.issues ? "badge-warn" : "badge-ok"}`}>{r.issues ? "주의" : "통과"}</span>
                    </div>
                    {r.issues && <p className="list-sub" style={{ margin: 0, color: "#9a5d0f" }}>{r.issues}</p>}
                    <div className="compare">
                      <button className="cmp-btn" disabled={!before} onClick={() => toggle(`b:${r.file}`, before)} aria-label={`${r.source} 원본 ${playing === `b:${r.file}` ? "멈춤" : "재생"}`}>
                        <span className="cmp-tag">전</span>{playing === `b:${r.file}` ? "❚❚" : <IconPlay />}
                        <Wave blob={before} tone="muted" label={`${r.source} 원본 파형`} />
                      </button>
                      <button className="cmp-btn" disabled={!wavs[r.file]} onClick={() => toggle(r.file, wavs[r.file])} aria-label={`${r.file} 변환 결과 ${playing === r.file ? "멈춤" : "재생"}`}>
                        <span className="cmp-tag cmp-after">후</span>{playing === r.file ? "❚❚" : <IconPlay />}
                        <Wave blob={wavs[r.file]} label={`${r.file} 변환 후 파형`} />
                      </button>
                    </div>
                  </li>
                );
              })}
              {failedFiles.map((f, i) => (
                <li key={`x${i}`} className="list-row">
                  <span className="num num-bad" aria-hidden>!</span>
                  <div className="list-main"><div className="list-title ellipsis">{f.source}</div><div className="list-sub">{f.message}{HELP[f.code] ? ` → ${HELP[f.code]}` : ""}</div></div>
                  <span className="badge badge-bad">실패</span>
                </li>
              ))}
            </ul>
            {d.build.vaultId
              ? <p className="notice"><IconAlert /> 폰 안 &apos;내 보관함&apos;에 담았어요. 서버의 원본·결과는 지워졌어요.</p>
              : <p className="notice warn"><IconAlert /> 보관함에 담지 못했어요. ZIP을 폰 파일로 저장해 두세요.</p>}
            <button className="btn btn-white btn-outline btn-block" onClick={async () => saveZipToDevice(d.build.vaultId ? await getPack(d.build.vaultId) : { zip: d.build.zip, prefix: d.prefix })}>
              ZIP을 폰 파일로 저장
            </button>
            {failedFiles.length > 0 && <button className="btn btn-ghost btn-block" onClick={rebuildWithoutFailed}>실패한 파일 빼고 다시 빌드</button>}
          </section>
          <Link href="/store" className="btn btn-primary btn-block">다음: 판매 자료 보기 <IconArrow /></Link>
          <button className="btn btn-ghost btn-block" onClick={newPack}><IconPlus /> 이 팩 마치고 새 팩 만들기</button>
        </>
      )}
    </div>
  );
}

function EmptyBuild({ text, href, cta }) {
  return (
    <section className="card empty">
      <div className="empty-icon"><IconBuild /></div>
      <h2 className="h2">{text}</h2>
      <p className="muted">파일 고르기 → 팩 설정을 마치면 여기서 빌드할 수 있어요.</p>
      <Link href={href} className="btn btn-primary btn-block">{cta}</Link>
    </section>
  );
}
