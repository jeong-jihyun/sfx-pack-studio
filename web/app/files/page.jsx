import Placeholder from "../../components/Placeholder";
import { IconFiles } from "../../components/Icons";
// UI-02 원본 파일 선택
export default function Page() {
  return <Placeholder title="원본 파일" desc="팩에 넣을 효과음 파일을 고르고 미리 들어봅니다." icon={<IconFiles />}
    emptyTitle="먼저 효과음 파일을 추가해 주세요." emptyText="WAV, MP3, FLAC, OGG, M4A, AIFF 파일을 여러 개 고를 수 있어요."
    cta="파일 추가" stage={4} />;
}
