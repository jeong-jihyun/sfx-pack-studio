"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconHome, IconFiles, IconSliders, IconBuild, IconStore, IconHelp, IconWave, IconAlert } from "./Icons";

const TABS = [
  { href: "/", label: "홈", Icon: IconHome },
  { href: "/files", label: "파일", Icon: IconFiles },
  { href: "/settings", label: "팩 설정", Icon: IconSliders },
  { href: "/build", label: "빌드", Icon: IconBuild },
  { href: "/store", label: "스토어", Icon: IconStore },
];

export default function AppShell({ children }) {
  const path = usePathname();
  const isActive = (href) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link href="/" className="brand" aria-label="SFX Studio 홈">
            <span className="brand-mark"><IconWave /></span>
            SFX Studio
          </Link>
          <Link href="/help" className="icon-btn" aria-label="설정·도움말">
            <IconHelp />
          </Link>
        </div>
      </header>

      <main className="content">
        <div className="container">
          <div className="stage-banner" role="note">
            <IconAlert />
            <span>개발 1단계 미리보기 — 화면 뼈대만 있어요. 실제 소리 변환은 아직 연결되지 않았습니다.</span>
          </div>
          {children}
        </div>
      </main>

      <nav className="tabbar" aria-label="주요 메뉴">
        <div className="container tabbar-inner">
          {TABS.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="tab" aria-current={isActive(href) ? "page" : undefined}>
              <Icon />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
