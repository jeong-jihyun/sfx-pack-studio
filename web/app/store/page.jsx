import Placeholder from "../../components/Placeholder";
import { IconStore } from "../../components/Icons";
// UI-06 판매 자료
export default function Page() {
  return <Placeholder title="판매 자료" desc="목록 CSV, 상품 설명 초안, 태그를 확인하고 복사합니다." icon={<IconStore />}
    emptyTitle="빌드가 끝나면 판매 자료가 만들어져요." emptyText="마켓 등록·업로드는 직접 하셔야 합니다(자동 업로드 기능 없음)."
    cta="CSV 내보내기" stage={9} />;
}
