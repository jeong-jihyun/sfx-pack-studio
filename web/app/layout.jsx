import "./globals.css";
import AppShell from "../components/AppShell";

export const metadata = {
  title: "SFX Studio · 효과음 팩 빌더",
  description: "직접 만든 효과음을 판매용 팩으로 정리하는 모바일 도구",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F4F6FA",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
