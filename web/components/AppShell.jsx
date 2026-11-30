"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { IconHome, IconFiles, IconSliders, IconBuild, IconStore, IconGear, IconBack, IconSparkle } from "./Icons";

const TABS = [
  { href: "/home", label: "홈", Icon: IconHome },
  { href: "/files", label: "파일", Icon: IconFiles },
  { href: "/settings", label: "팩 설정", Icon: IconSliders },
  { href: "/build", label: "빌드", Icon: IconBuild },
  { href: "/store", label: "스토어", Icon: IconStore },
];

const TITLES = { "/home": "SoundPack", "/files": "원본 파일", "/settings": "팩 설정", "/build": "빌드", "/store": "판매 자료", "/help": "설정·도움말" };

export default function AppShell({ children }) {
  const path = usePathname();
  const router = useRouter();

  // 시작 화면은 탭·헤더 없이 전체 화면
  if (path === "/") return children;

  const isHome = path === "/home";
  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          {isHome ? <span /> : (
            <button className="icon-btn" aria-label="뒤로" onClick={() => router.back()}><IconBack /></button>
          )}
          <div className="topbar-title">{TITLES[path] || "SoundPack"}</div>
          <Link href="/help" className="icon-btn" aria-label="설정·도움말"><IconGear /></Link>
        </div>
      </header>

      <main className="content">
        <div className="container">
          <div className="stage-banner" role="note">
            <IconSparkle />
            <span>개발 3단계 미리보기 · 파일 고르기는 4단계에서 열려요 (엔진 시험은 ⚙ 도움말)</span>
          </div>
          {children}
        </div>
      </main>

      <nav className="tabbar" aria-label="주요 메뉴">
        <div className="container tabbar-inner">
          {TABS.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="tab" aria-current={path.startsWith(href) ? "page" : undefined}>
              <Icon /><span>{label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
