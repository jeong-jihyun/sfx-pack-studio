import Link from "next/link";
import { LogoWave, IconArrow } from "../components/Icons";
import { WaveDeco } from "../components/Waveform";

// 시작 화면 (시안 1번째 화면)
export default function Splash() {
  return (
    <main className="splash">
      <div>
        <div className="app-icon"><LogoWave size={48} /></div>
        <h1 className="splash-title">SoundPack</h1>
        <p className="muted" style={{ margin: "8px 0 0" }}>직접 만든 효과음을<br />판매용 팩으로 정리하는 가장 쉬운 방법</p>
      </div>
      <WaveDeco />
      <div className="splash-actions stack-sm">
        <Link href="/home" className="btn btn-primary btn-block">시작하기 <IconArrow /></Link>
        <Link href="/help" className="btn btn-ghost btn-block">둘러보기</Link>
      </div>
    </main>
  );
}
