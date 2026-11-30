import Placeholder from "../../components/Placeholder";
import Steps from "../../components/Steps";
import { IconBuild } from "../../components/Icons";
// UI-04 빌드/검사, UI-05 결과
export default function Page() {
  return <Placeholder title="빌드" desc="서버에서 소리를 정리하고 단계별 진행 상황을 보여 줍니다." icon={<IconBuild />}
    emptyTitle="팩을 만들 준비가 아직 안 됐어요." emptyText="파일 선택과 팩 설정을 마치면 빌드를 시작할 수 있어요."
    cta="빌드 시작" stage={6}>
    <section className="card stack-sm"><h2 className="h2">처리 단계</h2><Steps /></section>
  </Placeholder>;
}
