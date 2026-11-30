import Placeholder from "../../components/Placeholder";
import { IconSliders } from "../../components/Icons";
// UI-03 팩 설정
export default function Page() {
  return <Placeholder title="팩 설정" desc="팩 이름·테마·파일명 앞글자와 변환 규격을 정합니다." icon={<IconSliders />}
    emptyTitle="파일을 고르면 설정할 수 있어요." emptyText="테마(예: Doors), 앞글자(doors), 무음 제거·음량 맞춤·16비트 WAV·MP3 미리듣기를 켜고 끕니다."
    cta="다음: 빌드" stage={5} />;
}
