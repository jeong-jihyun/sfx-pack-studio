"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Steps from "../../components/Steps";
import VaultList from "../../components/VaultList";
import { HeroBars } from "../../components/Waveform";
import { IconPlus, IconChevron } from "../../components/Icons";
import { listPacks } from "../../lib/vault";

// UI-01 홈 (시안 4번째 화면 '나의 효과음 팩' 구성) + 폰 안 내 보관함
export default function Home() {
  const [tab, setTab] = useState("steps");
  const [packs, setPacks] = useState([]);
  const [err, setErr] = useState("");

  const load = useCallback(() => listPacks().then(setPacks).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "recent") setTab("recent");
    load();
  }, [load]);

  return (
    <div className="stack">
      <button className="hero" onClick={() => setTab("recent")} aria-label={`나의 효과음 팩 ${packs.length}개, 보관함 보기`}>
        <div className="row"><span className="caption">나의 효과음 팩</span><IconChevron /></div>
        <p className="hero-num">{packs.length}개</p>
        <span className="caption">{packs.length ? "이 폰의 보관함에 있어요" : "아직 만든 팩이 없어요"}</span>
        <HeroBars />
      </button>

      <div className="seg" role="group" aria-label="홈 보기 선택">
        <button aria-pressed={tab === "steps"} onClick={() => setTab("steps")}>작업 순서</button>
        <button aria-pressed={tab === "recent"} onClick={() => setTab("recent")}>최근 팩 {packs.length ? packs.length : ""}</button>
      </div>

      <section className="card">
        {tab === "steps" ? <Steps /> : err ? <p className="notice warn">{err}</p> : <VaultList packs={packs} onChange={load} />}
      </section>

      <Link href="/files" className="btn btn-primary btn-block"><IconPlus /> 새 팩 만들기</Link>
    </div>
  );
}
