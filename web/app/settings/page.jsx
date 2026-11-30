"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getDraft, updateDraft, DEFAULT_OPTIONS, getWatermark, saveWatermark, clearWatermark } from "../../lib/draft";
import { fmt } from "../../lib/vault";
import { IconAlert, IconArrow, IconFiles } from "../../components/Icons";
import audioCfg from "../../config/audio.json";

// UI-03 팩 설정 (F-03 팩 정보, F-04~F-06·F-09 처리 옵션) + 기능정의서 4장 입력 검증
const THEMES = ["Doors", "Game", "Notification", "Comic", "Nature", "Robot", "UI Click", "Rain"];
const OPTIONS = [
  { key: "removeLeadingSilence", label: "앞 무음 제거", sub: "소리 시작 전 조용한 부분 자르기" },
  { key: "removeTrailingSilence", label: "뒤 무음 제거", sub: "소리 끝난 뒤 조용한 부분 자르기" },
  { key: "normalize", label: "음량 정규화", sub: "파일마다 소리 크기를 비슷하게" },
  { key: "createPreviewMp3", label: "MP3 미리듣기 만들기", sub: "검토용 짧은 MP3 (최대 30초)" },
];

const toPrefix = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);

function validate(v) {
  const e = {};
  const name = v.name.trim();
  if (!name) e.name = "팩 이름을 적어 주세요.";
  else if (name.length > 80) e.name = "80자까지 쓸 수 있어요.";
  else if (/[\\/\x00-\x1f]/.test(name)) e.name = "/ \\ 같은 글자는 쓸 수 없어요.";
  const theme = v.theme.trim();
  if (!theme) e.theme = "테마를 적거나 아래에서 골라 주세요.";
  else if (theme.length > 40) e.theme = "40자까지 쓸 수 있어요.";
  if (!/^[a-z0-9-]{2,24}$/.test(v.prefix)) e.prefix = "영문 소문자·숫자·하이픈(-)으로 2~24자로 적어 주세요.";
  if (!v.rights) e.rights = "권리를 확인해 주세요.";
  return e;
}

export default function SettingsPage() {
  const router = useRouter();
  const [v, setV] = useState(null);
  const [fileCount, setFileCount] = useState(0);
  const [prefixTouched, setPrefixTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const [wm, setWm] = useState(null);
  const wmInput = useRef(null);

  useEffect(() => {
    getDraft().then((d) => {
      setFileCount(d?.files?.length || 0);
      setV({
        name: d?.name && d.name !== "새 효과음 팩" ? d.name : "",
        theme: d?.theme || "",
        prefix: d?.prefix || "",
        options: { ...DEFAULT_OPTIONS, ...(d?.options || {}) },
        rights: !!d?.rights,
      });
      setPrefixTouched(!!d?.prefix);
    });
    getWatermark().then(setWm);
  }, []);

  if (!v) return <p className="muted">불러오는 중…</p>;
  const errors = validate(v);
  const show = (k) => tried && errors[k];

  const set = (patch) => setV((cur) => {
    const next = { ...cur, ...patch };
    if ("theme" in patch && !prefixTouched) next.prefix = toPrefix(patch.theme);
    return next;
  });

  async function save() {
    setTried(true);
    if (Object.keys(errors).length) {
      document.querySelector(".field-error")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    await updateDraft({ name: v.name.trim(), theme: v.theme.trim(), prefix: v.prefix, options: v.options, rights: true, settingsDone: true });
    router.push("/build");
  }

  if (!fileCount) {
    return (
      <section className="card empty">
        <div className="empty-icon"><IconFiles /></div>
        <h2 className="h2">파일을 먼저 골라 주세요.</h2>
        <p className="muted">팩에 넣을 효과음을 고르면 설정할 수 있어요.</p>
        <Link href="/files" className="btn btn-primary btn-block">파일 고르러 가기</Link>
      </section>
    );
  }

  return (
    <div className="stack">
      {tried && Object.keys(errors).length > 0 && (
        <p className="notice warn" role="alert"><IconAlert /> 고칠 곳이 {Object.keys(errors).length}군데 있어요. 빨간 글씨를 확인해 주세요.</p>
      )}

      <section className="card stack-sm">
        <h2 className="h2">팩 정보</h2>
        <label className="field">
          <span className="field-label">팩 이름</span>
          <input className={`input ${show("name") ? "is-error" : ""}`} value={v.name} maxLength={80} placeholder="예: Rainy Street SFX"
            onChange={(e) => set({ name: e.target.value })} />
          {show("name") && <span className="field-error">{errors.name}</span>}
        </label>
        <label className="field">
          <span className="field-label">테마</span>
          <input className={`input ${show("theme") ? "is-error" : ""}`} value={v.theme} maxLength={40} placeholder="예: Doors"
            onChange={(e) => set({ theme: e.target.value })} />
          {show("theme") && <span className="field-error">{errors.theme}</span>}
        </label>
        <div className="chips" role="group" aria-label="추천 테마">
          {THEMES.map((t) => (
            <button key={t} type="button" className={`chip chip-btn-plain ${v.theme === t ? "chip-on" : ""}`} onClick={() => set({ theme: t })}>{t}</button>
          ))}
        </div>
      </section>

      <section className="card stack-sm">
        <h2 className="h2">파일명 규칙</h2>
        <label className="field">
          <span className="field-label">파일 이름 앞글자</span>
          <input className={`input ${show("prefix") ? "is-error" : ""}`} value={v.prefix} maxLength={24} placeholder="예: doors" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            onChange={(e) => { setPrefixTouched(true); setV({ ...v, prefix: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }); }} />
          <span className="field-help">결과 파일 이름: {v.prefix || "prefix"}_01_파일이름.wav</span>
          {show("prefix") && <span className="field-error">{errors.prefix}</span>}
        </label>
        <p className="caption" style={{ margin: 0 }}>규칙: 앞글자_번호_원래이름.wav · 같은 이름이 나오면 서버가 겹치지 않게 바꿔요.</p>
      </section>

      <section className="card stack-sm">
        <h2 className="h2">출력 규격</h2>
        <div className="field">
          <span className="field-label">판매용 WAV · 16비트 · 스테레오(고정) · 샘플레이트</span>
          <div className="chips" role="radiogroup" aria-label="샘플레이트">
            {audioCfg.sample_rates.map((hz) => (
              <button key={hz} type="button" role="radio" aria-checked={v.options.sampleRate === hz}
                className={`chip chip-btn-plain ${v.options.sampleRate === hz ? "chip-on" : ""}`}
                onClick={() => setV({ ...v, options: { ...v.options, sampleRate: hz } })}>{(hz / 1000).toFixed(1)}kHz</button>
            ))}
          </div>
        </div>
        {v.options.sampleRate !== 44100 && <p className="notice warn"><IconAlert /> AudioJungle은 44.1kHz만 받아요. 48kHz는 다른 판매처용으로 쓰세요.</p>}
        <ul className="list">
          <li className="list-row">
            <div className="list-main"><div className="list-title">MP3 사본도 만들기</div><div className="list-sub">파일마다 320kbps MP3를 ZIP의 mp3 폴더에 함께 넣어요</div></div>
            <button type="button" role="switch" aria-checked={v.options.mp3Copies} aria-label="MP3 사본도 만들기"
              className={`switch ${v.options.mp3Copies ? "on" : ""}`} onClick={() => setV({ ...v, options: { ...v.options, mp3Copies: !v.options.mp3Copies } })}><span /></button>
          </li>
          <li className="list-row"><div className="list-main"><div className="list-title">미리듣기</div><div className="list-sub">MP3 128kbps · 모든 파일을 끝까지 이어 붙임 · ZIP과 따로</div></div><span className="badge">{v.options.createPreviewMp3 ? "만듦" : "안 만듦"}</span></li>
        </ul>
        <p className="caption" style={{ margin: 0 }}>예시 값이에요. 판매처(AudioJungle·Pond5 등) 최신 규격을 확인해 주세요.</p>
      </section>

      <section className="card stack-sm">
        <h2 className="h2">오디오 옵션</h2>
        <ul className="list">
          {OPTIONS.map((o) => (
            <li key={o.key} className="list-row">
              <div className="list-main">
                <div className="list-title">{o.label}</div>
                <div className="list-sub">{o.sub}</div>
              </div>
              <button type="button" role="switch" aria-checked={v.options[o.key]} aria-label={o.label}
                className={`switch ${v.options[o.key] ? "on" : ""}`}
                onClick={() => setV({ ...v, options: { ...v.options, [o.key]: !v.options[o.key] } })}>
                <span />
              </button>
            </li>
          ))}
        </ul>
        <div className="field">
          <span className="field-label">잡음 줄이기 (쉬익 하는 바탕 잡음)</span>
          <div className="chips" role="radiogroup" aria-label="잡음 줄이기">
            {[["off", "없음"], ["light", "약하게"], ["strong", "강하게"]].map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={v.options.denoise === k}
                className={`chip chip-btn-plain ${v.options.denoise === k ? "chip-on" : ""}`}
                onClick={() => setV({ ...v, options: { ...v.options, denoise: k } })}>{label}</button>
            ))}
          </div>
          {v.options.denoise === "strong" && <span className="field-help">강하게는 소리 끝의 울림까지 줄어들 수 있어요. 결과의 &apos;전/후&apos;로 꼭 들어 보세요.</span>}
        </div>
        {[["fadeInMs", "페이드 인 (시작을 부드럽게)"], ["fadeOutMs", "페이드 아웃 (끝을 부드럽게)"]].map(([k, label]) => (
          <div key={k} className="field">
            <span className="field-label">{label}</span>
            <div className="chips" role="radiogroup" aria-label={label}>
              {audioCfg.fade_choices_ms.map((ms) => (
                <button key={ms} type="button" role="radio" aria-checked={v.options[k] === ms}
                  className={`chip chip-btn-plain ${v.options[k] === ms ? "chip-on" : ""}`}
                  onClick={() => setV({ ...v, options: { ...v.options, [k]: ms } })}>{ms === 0 ? "없음" : `${ms}ms`}</button>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="card stack-sm">
        <h2 className="h2">미리듣기 워터마크</h2>
        <p className="muted" style={{ margin: 0 }}>AudioJungle은 2초보다 긴 소리의 미리듣기에 공식 워터마크를 겹쳐야 해요. 판매자 도움말에서 받은 워터마크 WAV를 한 번 넣어 두면 계속 써요.</p>
        <a className="caption" href="https://help.author.envato.com/hc/en-us/articles/360000471886" target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>워터마크 받는 곳(Envato 판매자 도움말) ↗</a>
        <input ref={wmInput} type="file" hidden accept="audio/*,.wav,.mp3"
          onChange={async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) setWm(await saveWatermark(f)); }} />
        {wm ? (
          <div className="row">
            <span className="badge badge-ok ellipsis">✓ {wm.name} · {fmt(wm.size)}</span>
            <button type="button" className="chip-btn" onClick={async () => { await clearWatermark(); setWm(null); }}>빼기</button>
          </div>
        ) : <p className="notice warn" style={{ margin: 0 }}><IconAlert /> 워터마크가 없으면 미리듣기를 AudioJungle에 낼 수 없어요.</p>}
        <button type="button" className="btn btn-white btn-outline btn-block" onClick={() => wmInput.current.click()}>{wm ? "워터마크 바꾸기" : "워터마크 파일 넣기"}</button>
      </section>

      <section className="card stack-sm">
        <label className={`check ${show("rights") ? "is-error" : ""}`}>
          <input type="checkbox" checked={v.rights} onChange={(e) => setV({ ...v, rights: e.target.checked })} />
          <span>이 팩의 소리는 <b>직접 제작·녹음</b>했거나 <b>상업적 사용 권한</b>이 확인된 것입니다.</span>
        </label>
        {show("rights") && <span className="field-error">{errors.rights}</span>}
      </section>

      <button className="btn btn-primary btn-block" onClick={save}>다음: 빌드 <IconArrow /></button>
    </div>
  );
}
