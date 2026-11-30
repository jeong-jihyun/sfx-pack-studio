import EngineTest from "../../components/EngineTest";
import { IconAlert } from "../../components/Icons";

// UI-07 설정/도움말 (2단계: 변환 서버 상태 + 엔진 시험)
export default function Page() {
  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>변환 서버 상태를 보고, 실제 파일로 변환 엔진을 시험합니다.</p>
      <EngineTest />
      <section className="card stack-sm">
        <h2 className="h2">꼭 확인하세요</h2>
        <p className="notice warn"><IconAlert /> 판매처의 최신 오디오 규격을 확인해 주세요. 현재 값은 예시입니다.</p>
        <p className="notice warn"><IconAlert /> 직접 제작했거나 상업적 사용 권한이 확인된 소리만 사용하세요.</p>
        <p className="notice"><IconAlert /> 올린 파일은 결과를 내려받는 즉시 서버에서 삭제됩니다. 내려받지 않은 파일도 1시간 뒤 자동으로 지워져요.</p>
      </section>
    </div>
  );
}
