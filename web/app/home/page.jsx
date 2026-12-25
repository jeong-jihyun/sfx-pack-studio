"use client";
import { useCallback, useEffect, useState } from "react";
import Steps from "../../components/Steps";
import VaultList from "../../components/VaultList";
import DraftCard from "../../components/DraftCard";
import { HeroBars } from "../../components/Waveform";
import { IconChevron } from "../../components/Icons";
import { listPacks, fmt, QUOTA } from "../../lib/vault";
import { getDraft } from "../../lib/draft";

// UI-01 홈: 나의 효과음 팩(보라 카드) · 이번 작업 · 작업 순서/내 보관함
export default function Home() {
  const [tab, setTab] = useState("steps");
  const [packs, setPacks] = useState([]);
  const [draft, setDraft] = useState(undefined); // undefined = 읽는 중
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    listPacks().then(setPacks).catch((e) => setErr(e.message));
    getDraft().then(setDraft).catch((e) => { setDraft(null); setErr(e.message); });
  }, []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "recent") setTab("recent");
    load();
  }, [load]);

  return (
    <div className="stack home-grid">
      <button className="hero" onClick={() => setTab("recent")} aria-label={`나의 효과음 팩 ${packs.length}개, 보관함 보기`}>
        <div className="row"><span className="caption">나의 효과음 팩</span><IconChevron /></div>
        <p className="hero-num">{packs.length}개</p>
        <span className="caption">{packs.length ? `보관함 ${fmt(packs.reduce((a, p) => a + p.size, 0))} / ${fmt(QUOTA)} 사용` : "아직 만든 팩이 없어요"}</span>
        <HeroBars />
      </button>

      <div className="home-draft">{draft !== undefined && <DraftCard draft={draft} onChange={load} />}</div>

      <div className="seg" role="group" aria-label="홈 보기 선택">
        <button aria-pressed={tab === "steps"} onClick={() => setTab("steps")}>작업 순서</button>
        <button aria-pressed={tab === "recent"} onClick={() => setTab("recent")}>최근 팩 {packs.length ? packs.length : ""}</button>
      </div>

      <section className="card home-list">
        {tab === "steps" ? <Steps /> : err ? <p className="notice warn">{err}</p> : <VaultList packs={packs} onChange={load} />}
      </section>
    </div>
  );
}
