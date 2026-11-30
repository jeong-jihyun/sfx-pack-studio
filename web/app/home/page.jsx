"use client";
import { useState } from "react";
import Link from "next/link";
import Steps from "../../components/Steps";
import { HeroBars } from "../../components/Waveform";
import { IconPlus, IconChevron, IconFiles } from "../../components/Icons";

// UI-01 홈 (시안 4번째 화면 '나의 효과음 팩' 구성)
export default function Home() {
  const [tab, setTab] = useState("steps");
  return (
    <div className="stack">
      <Link href="/files" className="hero" aria-label="나의 효과음 팩 0개, 새 팩 만들기로 이동">
        <div className="row"><span className="caption">나의 효과음 팩</span><IconChevron /></div>
        <p className="hero-num">0개</p>
        <span className="caption">아직 만든 팩이 없어요</span>
        <HeroBars />
      </Link>

      <div className="seg" role="group" aria-label="홈 보기 선택">
        <button aria-pressed={tab === "steps"} onClick={() => setTab("steps")}>작업 순서</button>
        <button aria-pressed={tab === "recent"} onClick={() => setTab("recent")}>최근 팩</button>
      </div>

      <section className="card">
        {tab === "steps" ? <Steps /> : (
          <div className="empty" style={{ padding: "24px 8px" }}>
            <div className="empty-icon"><IconFiles /></div>
            <h2 className="h2">아직 만든 팩이 없어요</h2>
            <p className="muted">팩을 만들면 여기에 표시됩니다.</p>
          </div>
        )}
      </section>

      <Link href="/files" className="btn btn-primary btn-block"><IconPlus /> 새 팩 만들기</Link>
    </div>
  );
}
