import Placeholder from "../../components/Placeholder";
import { IconHelp, IconAlert } from "../../components/Icons";
// UI-07 설정/도움말
export default function Page() {
  return <Placeholder title="설정·도움말" desc="변환 서버 상태, 규격 안내, 저작권 확인 목록을 봅니다." icon={<IconHelp />}
    emptyTitle="도움말을 준비하고 있어요." emptyText="변환 서버 연결 상태와 판매처 규격 안내가 이곳에 표시됩니다." stage={9}>
    <section className="card stack-sm">
      <p className="notice warn"><IconAlert /> 판매처의 최신 오디오 규격을 확인해 주세요. 현재 값은 예시입니다.</p>
      <p className="notice warn"><IconAlert /> 직접 제작했거나 상업적 사용 권한이 확인된 소리만 사용하세요.</p>
      <p className="notice"><IconAlert /> 올린 파일은 결과를 내려받는 즉시 서버에서 삭제됩니다.</p>
    </section>
  </Placeholder>;
}
