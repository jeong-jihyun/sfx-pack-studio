"use client";
import { useEffect, useRef, useState } from "react";
import Steps from "./Steps";
import { health, createPack, uploadFiles, startBuild, getJob, downloadUrl } from "../lib/api";
import { IconFiles, IconAlert } from "./Icons";

// 2단계 확인용: 변환 엔진(서버)을 실제 파일로 시험한다
export default function EngineTest() {
  const [server, setServer] = useState({ state: "checking", sec: 0 });
  const [files, setFiles] = useState([]);
  const [phase, setPhase] = useState("idle"); // idle | uploading | building | done | failed | downloaded
  const [job, setJob] = useState(null);
  const [packId, setPackId] = useState(null);
  const [msg, setMsg] = useState("");
  const inputRef = useRef(null);

  // 서버 깨우기 — 기다리는 시간을 초 단위로 보여 준다
  useEffect(() => {
    let alive = true;
    const t0 = Date.now();
    const timer = setInterval(() => alive && setServer((s) => (s.state === "checking" ? { ...s, sec: Math.round((Date.now() - t0) / 1000) } : s)), 1000);
    health()
      .then((h) => alive && setServer({ state: h.ffmpeg.installed ? "ok" : "noffmpeg", info: h }))
      .catch((e) => alive && setServer({ state: "error", message: e.message }))
      .finally(() => clearInterval(timer));
    return () => { alive = false; clearInterval(timer); };
  }, []);

  async function run() {
    setMsg(""); setJob(null);
    try {
      setPhase("uploading");
      const pack = await createPack({ name: "엔진 시험 팩", theme: "Test", prefix: "test" });
      setPackId(pack.id);
      const up = await uploadFiles(pack.id, files);
      if (up.rejected.length) setMsg(`제외된 파일: ${up.rejected.map((r) => `${r.name}(${r.message})`).join(", ")}`);
      if (!up.added.length) throw new Error("올릴 수 있는 오디오 파일이 없어요.");
      setPhase("building");
      const { jobId } = await startBuild(pack.id);
      for (;;) {
        const j = await getJob(jobId);
        setJob(j);
        if (j.status === "DONE") { setPhase("done"); break; }
        if (j.status === "FAILED") { setPhase("failed"); setMsg(j.errors[0]?.message || "변환에 실패했어요."); break; }
        await new Promise((r) => setTimeout(r, 800));
      }
    } catch (e) {
      setPhase("failed");
      setMsg(e.message);
    }
  }

  const statuses = Object.fromEntries((job?.steps || []).map((s) => [s.code, s.status]));
  const busy = phase === "uploading" || phase === "building";
  const bytes = files.reduce((a, f) => a + f.size, 0);
  const totalSize = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;

  return (
    <div className="stack">
      <section className="card stack-sm" aria-live="polite">
        <div className="row">
          <h2 className="h2">변환 서버</h2>
          <span className={`badge ${server.state === "ok" ? "badge-ok" : server.state === "error" ? "badge-bad" : ""}`}>
            {server.state === "ok" ? "연결됨" : server.state === "checking" ? `깨우는 중 ${server.sec}초` : server.state === "noffmpeg" ? "ffmpeg 없음" : "연결 안 됨"}
          </span>
        </div>
        {server.state === "checking" && <p className="muted">무료 서버라 잠들어 있으면 깨우는 데 30초~1분 걸려요.</p>}
        {server.state === "ok" && <p className="muted">{server.info.ffmpeg.version?.split(" Copyright")[0]} · 파일 {server.info.limits.max_files_per_pack}개, 하나당 {server.info.limits.max_file_mb}MB까지</p>}
        {server.state === "error" && <p className="notice warn"><IconAlert /> {server.message}</p>}
      </section>

      <section className="card stack-sm">
        <h2 className="h2">엔진 시험</h2>
        <p className="muted">효과음 파일을 몇 개 골라 실제로 변환해 봅니다. 결과 ZIP을 내려받으면 서버에서 바로 지워져요.</p>
        <input ref={inputRef} type="file" multiple accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aif,.aiff" hidden
          onChange={(e) => { setFiles([...e.target.files]); setPhase("idle"); setJob(null); setMsg(""); }} />
        <button className="btn btn-white btn-block btn-outline" onClick={() => inputRef.current.click()} disabled={busy}>
          <IconFiles /> {files.length ? `${files.length}개 선택됨 (${totalSize}) · 다시 고르기` : "파일 고르기"}
        </button>
        <button className="btn btn-primary btn-block" onClick={run} disabled={!files.length || busy || server.state !== "ok"}>
          {phase === "uploading" ? "올리는 중…" : phase === "building" ? "변환 중…" : "시험 빌드 시작"}
        </button>
        {msg && <p className="notice warn"><IconAlert /> {msg}</p>}
      </section>

      {job && (
        <section className="card stack-sm">
          <div className="row"><h2 className="h2">진행 상황</h2><strong>{job.progress}%</strong></div>
          <div className="progress" role="progressbar" aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${job.progress}%` }} />
          </div>
          <Steps statuses={statuses} />
        </section>
      )}

      {job?.files?.length > 0 && (phase === "done" || phase === "failed" || phase === "downloaded") && (
        <section className="card stack-sm">
          <h2 className="h2">파일별 결과</h2>
          <ul className="list">
            {job.files.map((f, i) => (
              <li key={i} className="list-row">
                <span className={`num ${f.status === "FAILED" ? "num-bad" : ""}`} aria-hidden>{f.status === "FAILED" ? "!" : "✓"}</span>
                <div className="list-main">
                  <div className="list-title ellipsis">{f.file || f.source}</div>
                  <div className="list-sub">
                    {f.status === "FAILED" ? `${f.source} · ${f.message}` : `${f.seconds}초 · 최대 ${f.peak_db}dB${f.issues?.length ? " · " + f.issues.join(", ") : ""}`}
                  </div>
                </div>
                <span className={`badge ${f.status === "OK" ? "badge-ok" : f.status === "FAILED" ? "badge-bad" : "badge-warn"}`}>
                  {f.status === "OK" ? "통과" : f.status === "FAILED" ? "실패" : "주의"}
                </span>
              </li>
            ))}
          </ul>
          {phase === "done" && (
            <a className="btn btn-primary btn-block" href={downloadUrl(packId)} onClick={() => setTimeout(() => setPhase("downloaded"), 500)}>
              결과 ZIP 내려받기
            </a>
          )}
          {phase === "downloaded" && <p className="notice"><IconAlert /> 내려받기를 시작했어요. 서버의 원본·결과는 지워졌어요.</p>}
        </section>
      )}
    </div>
  );
}
