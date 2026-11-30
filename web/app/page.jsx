import Link from "next/link";
import Steps from "../components/Steps";
import { IconPlus } from "../components/Icons";

// UI-01 홈/작업현황
export default function Home() {
  return (
    <div className="stack">
      <section>
        <p className="caption">손안의 오디오 제작 스튜디오</p>
        <h1 className="display">효과음을 판매용 팩으로<br />정리해 보세요</h1>
      </section>

      <section className="card panel stack-sm" aria-labelledby="now">
        <div className="row">
          <h2 id="now" className="h2">이번 작업</h2>
          <span className="badge">작업 없음</span>
        </div>
        <p className="muted">아직 만든 팩이 없어요. 원본 소리 파일을 고르는 것부터 시작합니다.</p>
        <Link href="/files" className="btn btn-primary btn-block">
          <IconPlus /> 새 팩 만들기
        </Link>
      </section>

      <section className="card stack-sm" aria-labelledby="flow">
        <h2 id="flow" className="h2">처리 단계</h2>
        <Steps />
      </section>

      <section className="card stack-sm" aria-labelledby="recent">
        <h2 id="recent" className="h2">최근 팩</h2>
        <p className="muted">최근 작업이 여기에 표시됩니다.</p>
      </section>
    </div>
  );
}
