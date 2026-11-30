"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { unzipSync } from "fflate";
import Steps from "../../components/Steps";
import { getDraft, updateDraft, clearDraft } from "../../lib/draft";
import { createPack, uploadFiles, startBuild, getJob, getMetadata, fetchZip } from "../../lib/api";
import { savePack, getPack, saveZipToDevice, fmt } from "../../lib/vault";
import { useServer, ServerBadge } from "../../lib/useServer";
import { IconAlert, IconArrow, IconPlay, IconBuild, IconPlus } from "../../components/Icons";

// UI-04 빌드/검사 (F-04~F-09, F-11) + UI-05 결과/미리듣기
export default function BuildPage() {
  const router = useRouter();
  const server = useServer();
  const [d, setD] = useState(undefined); // undefined = 읽는 중, null = 작업 없음
  const [job, setJob] = useState(null);
  const [phase, setPhase] = useState("idle"); // idle | uploading | building | saving | done | failed
  const [msg, setMsg] = useState("");
  const [wavs, setWavs] = useState({}); // 결과 WAV·demo 미리듣기 (ZIP에서 꺼냄)
  const [playing, setPlaying] = useState(null);
  const audio = useRef(null);
  const alive = useRef(true);

  const openResult = useCallback(async (draft) => {
    const rec = draft.build?.vaultId ? await getPack(draft.build.vaultId) : null;
    const zip = rec?.zip || draft.build?.zip;
    if (!zip) return;
    try {
      const out = unzipSync(new Uint8Array(await zip.arrayBuffer()));
      const m = {};
      for (const [n, bytes] of Object.entries(out)) {
        if (n.endsWith(".wav")) m[n.replace(/^wav\//, "")] = new Blob([bytes], { type: "audio/wav" });
        if (n === "demo.mp3") m.__demo = new Blob([bytes], { type: "audio/mpeg" });
      }
      setWavs(m);
    } catch { /* 미리듣기 없이 결과만 보여 줌 */ }
  }, []);

  // 진행 조회 (페이지를 떠났다 돌아와도 이어서 본다)
  const poll = useCallback(async (packId, jobId) => {
    setPhase("building");
    let finalJob = null;
    for (;;) {
      if (!alive.current) return;
      let j;
      try { j = await getJob(jobId); } catch (e) {
        const lost = e.code === "JOB_NOT_FOUND";
        const m = lost ? "서버가 쉬었다 다시 켜지면서 작업이 사라졌어요. 다시 빌드해 주세요." : e.message;
        setMsg(m); setPhase("failed");
        await updateDraft({ build: { status: "FAILED", message: m } }).then(setD);
        return;
      }
      setJob(j);
      if (j.status === "DONE") { finalJob = j; break; }
      if (j.status === "FAILED") {
        const m = j.errors[0]?.message || "변환에 실패했어요.";
        setMsg(m); setPhase("failed");
        await updateDraft({ build: { status: "FAILED", message: m, steps: j.steps, files: j.files } }).then(setD);
        return;
      }
      await new Promise((r) => setTimeout(r, 800));
    }
    // 끝: 메타데이터 → ZIP 받기(서버 즉시 삭제) → 폰 보관함
    setPhase("saving");
    const cur = await getDraft();
    try {
      const meta = await getMetadata(packId);
      const zipBlob = await fetchZip(packId);
      // ZIP을 받으면 서버가 작업 기록도 지우므로, 끝났을 때의 기록을 그대로 남긴다
      const build = { status: "DONE", packId, progress: 100, meta, steps: finalJob.steps, files: finalJob.files };
      try {
        const rec = await savePack({ id: packId, name: cur.name, theme: cur.theme, prefix: cur.prefix, zipBlob, meta,
          files: meta.rows.map((r) => ({ file: r.file, source: r.source, seconds: r.seconds, issues: r.issues })) });
        build.vaultId = rec.id;
      } catch (e) {
        build.zip = zipBlob; // 보관함이 가득 차도 결과는 잃지 않게
        setMsg(e.message);
      }
      const next = await updateDraft({ build });
      setD(next);
      await openResult(next);
      setPhase("done");
    } catch (e) {
      setMsg(e.message); setPhase("failed");
      setD(await updateDraft({ build: { status: "FAILED", message: e.message } }));
    }
  }, [openResult]);

  useEffect(() => {
    alive.current = true;
    getDraft().then(async (draft) => {
      setD(draft);
      if (draft?.build?.status === "RUNNING" && draft.build.jobId) poll(draft.build.packId, draft.build.jobId);
      else if (draft?.build?.status === "DONE") { await openResult(draft); setPhase("done"); }
      else if (draft?.build?.status === "FAILED") { setMsg(draft.build.message || ""); setPhase("failed"); }
    });
    return () => { alive.current = false; audio.current?.pause(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setMsg(""); setJob(null); setWavs({});
    try {
      setPhase("uploading");
      const pack = await createPack({ name: d.name, theme: d.theme, prefix: d.prefix, ...d.options });
      const files = d.files.map((f) => new File([f.blob], f.name, { type: f.type || "application/octet-stream" }));
      const up = await uploadFiles(pack.id, files);
      if (up.rejected.length) setMsg(`서버가 뺀 파일: ${up.rejected.map((r) => `${r.name}(${r.message})`).join(", ")}`);
      if (!up.added.length) throw new Error("올릴 수 있는 오디오 파일이 없어요.");
      const { jobId } = await startBuild(pack.id);
      setD(await updateDraft({ build: { status: "RUNNING", packId: pack.id, jobId, progress: 0 } }));
      poll(pack.id, jobId);
    } catch (e) {
      setMsg(e.message); setPhase("failed");
    }
  }

  function toggle(key, blob) {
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
  const failedFiles = (job?.files || d.build?.files || []).filter((f) => f.status === "FAILED");
  const warnCount = rows.filter((r) => r.issues).length;
  const result = phase === "done" && d.build?.status === "DONE";

  return (
    <div className="stack">
      <section className="card stack-sm">
        <div className="row"><h2 className="h2 ellipsis">{d.name}</h2><ServerBadge server={server} /></div>
        <p className="muted" style={{ margin: 0 }}>{d.theme} · 앞글자 {d.prefix} · 파일 {d.files.length}개 ({fmt(d.files.reduce((a, f) => a + f.size, 0))})</p>
        {server.state === "checking" && <p className="caption" style={{ margin: 0 }}>무료 서버라 잠들어 있으면 깨우는 데 30초~1분 걸려요.</p>}
        {server.state === "error" && <p className="notice warn"><IconAlert /> {server.message} <button className="chip-btn" onClick={server.retry}>다시 연결</button></p>}
        {!result && (
          <button className="btn btn-primary btn-block" onClick={start} disabled={busy || server.state !== "ok"}>
            {phase === "uploading" ? "파일 올리는 중…" : phase === "building" ? "변환 중…" : phase === "saving" ? "보관함에 담는 중…" : phase === "failed" ? "다시 빌드하기" : "빌드 시작"}
          </button>
        )}
        {busy && <p className="caption" style={{ margin: 0 }}>파일을 정리하고 있어요. 다른 화면에 다녀와도 이어서 보여 드려요.</p>}
        {msg && <p className="notice warn" role="alert"><IconAlert /> {msg}</p>}
      </section>

      {(busy || job || d.build) && (
        <section className="card stack-sm">
          <div className="row"><h2 className="h2">진행 상황</h2><strong>{progress}%</strong></div>
          <div className="progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>
          {!result && <Steps statuses={statuses} />}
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
            <ul className="list">
              {rows.map((r) => (
                <li key={r.file} className="list-row">
                  <button className="play" disabled={!wavs[r.file]} onClick={() => toggle(r.file, wavs[r.file])} aria-label={`${r.file} ${playing === r.file ? "멈춤" : "재생"}`}>
                    {playing === r.file ? <span aria-hidden style={{ fontWeight: 800 }}>❚❚</span> : <IconPlay />}
                  </button>
                  <div className="list-main" title={r.file}>
                    <div className="list-title ellipsis">{r.file}</div>
                    <div className="list-sub">{r.seconds}초 · 최대 {r.peak_db}dB{r.issues ? ` · ${r.issues}` : ""}</div>
                  </div>
                  <span className={`badge ${r.issues ? "badge-warn" : "badge-ok"}`}>{r.issues ? "주의" : "통과"}</span>
                </li>
              ))}
              {failedFiles.map((f, i) => (
                <li key={`x${i}`} className="list-row">
                  <span className="num num-bad" aria-hidden>!</span>
                  <div className="list-main"><div className="list-title ellipsis">{f.source}</div><div className="list-sub">{f.message}</div></div>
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
