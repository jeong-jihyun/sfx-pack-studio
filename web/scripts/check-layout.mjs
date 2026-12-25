// 화면 크기 자동 점검 — 폰(390)·펼친 폴더블(884)·PC(1440)에서 모든 화면을 열어 문제를 찾고 사진을 남긴다.
// 사용: npm run check:layout                         (http://localhost:3000)
//       npm run check:layout -- https://pawnote-care.vercel.app
// 결과: layout-check/ 폴더 (크기별 사진, sheet-<폭>.png 한눈에 보기, report.json)
// 점검 항목: 페이지 열림(200), 스타일 적용, 가로 넘침, 화면 밖으로 나간 요소, 깨진 그림, 콘솔 오류,
//            .narrow 묶음 안 요소들의 오른쪽 끝이 서로 맞는지(폭 규칙)
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const cfgPath = path.resolve("layout-check.config.json");
const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, "utf8")) : {};
const base = (process.argv[2] || cfg.base || "http://localhost:3000").replace(/\/$/, "");
const pages = cfg.pages || ["/"];
const sizes = cfg.sizes || [[390, 844], [884, 1104], [1440, 900]];
const out = path.resolve(cfg.outDir || "layout-check");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const problems = [];
const shots = {};

for (const [w, h] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  let consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) consoleErrors.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => consoleErrors.push(String(e).slice(0, 160)));
  page.on("response", (r) => { if (r.status() >= 400) consoleErrors.push(`${r.status()} ${r.url().replace(base, "")}`); });
  shots[w] = [];
  for (const p of pages) {
    consoleErrors = [];
    const res = await page.goto(base + p, { waitUntil: "networkidle" }).catch((e) => ({ status: () => 0, err: e }));
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const d = document.documentElement;
      const styled = [...document.styleSheets].some((s) => { try { return s.cssRules.length > 20; } catch { return true; } });
      const outside = [...document.querySelectorAll("body *")].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && b.right > d.clientWidth + 1 && getComputedStyle(e).position !== "fixed";
      }).slice(0, 3).map((e) => e.tagName.toLowerCase() + (e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : ""));
      const broken = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute("src")).slice(0, 3);
      const misaligned = [...document.querySelectorAll(".narrow")].flatMap((n) => {
        const edge = n.getBoundingClientRect().right;
        return [...n.children].filter((c) => {
          const b = c.getBoundingClientRect();
          return b.width > 0 && getComputedStyle(c).display !== "inline" && Math.abs(b.right - edge) > 2;
        }).map((c) => c.tagName.toLowerCase() + "." + String(c.className).split(" ")[0]);
      }).slice(0, 3);
      return { scroll: d.scrollWidth, client: d.clientWidth, styled, outside, broken, misaligned };
    });
    const name = (p.replace(/^\//, "").replace(/\//g, "_") || "home") + ".png";
    const file = path.join(out, `${w}_${name}`);
    await page.screenshot({ path: file });
    shots[w].push({ p, file: path.basename(file) });
    const status = res?.status?.() ?? 0;
    const add = (msg) => problems.push({ size: w, page: p, problem: msg });
    if (status !== 200) add(`열림 실패(상태 ${status})`);
    if (!r.styled) add("스타일(CSS)이 적용되지 않음");
    if (r.scroll > r.client) add(`가로 넘침 ${r.scroll - r.client}px: ${r.outside.join(", ")}`);
    if (r.broken.length) add(`깨진 그림: ${r.broken.join(", ")}`);
    if (r.misaligned.length) add(`폭 규칙 어긋남(.narrow 안 오른쪽 끝 불일치): ${r.misaligned.join(", ")}`);
    if (consoleErrors.length) add(`오류: ${[...new Set(consoleErrors)].slice(0, 3).join(" | ")}`);
  }
  await ctx.close();
}

// 크기별 한눈에 보기 사진(sheet-<폭>.png)
const sheetCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const sp = await sheetCtx.newPage();
for (const [w] of sizes) {
  const col = w <= 400 ? 5 : 3;
  const html = `<html><body style="margin:0;background:#ddd;font:12px sans-serif">
  <div style="display:grid;grid-template-columns:repeat(${col},1fr);gap:6px;padding:6px">
  ${shots[w].map((s) => `<figure style="margin:0;background:#fff"><img src="file://${path.join(out, s.file)}" style="width:100%;display:block"><figcaption style="padding:2px 4px">${w}px ${s.p}</figcaption></figure>`).join("")}
  </div></body></html>`;
  const tmp = path.join(out, `sheet-${w}.html`);
  fs.writeFileSync(tmp, html);
  await sp.goto("file://" + tmp);
  await sp.waitForTimeout(300);
  await sp.screenshot({ path: path.join(out, `sheet-${w}.png`), fullPage: true });
  fs.rmSync(tmp);
}
await browser.close();

fs.writeFileSync(path.join(out, "report.json"), JSON.stringify({ base, checkedAt: new Date().toISOString(), pages, sizes, problems }, null, 2));
const total = pages.length * sizes.length;
console.log(`\n[화면 크기 점검] ${base}  화면 ${pages.length}개 × 크기 ${sizes.length}개 = ${total}회`);
if (!problems.length) console.log("문제 없음 ✅  (사진: layout-check/sheet-*.png)");
else {
  console.log(`문제 ${problems.length}건 ❌`);
  for (const x of problems) console.log(` - ${x.size}px ${x.page}: ${x.problem}`);
  process.exitCode = 1;
}
