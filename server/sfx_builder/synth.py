"""샘플 효과음 합성기 — 남의 소리를 쓰지 않고 ffmpeg 식으로 직접 만든다.

사용:
  python -m sfx_builder.synth 출력폴더                # 주제별 폴더 + index.json (앱 '샘플 팩으로 시작'용)
  python -m sfx_builder.synth 출력폴더 --packs 팩폴더   # 위 + 주제별 판매용 ZIP과 미리듣기 MP3
"""
import argparse, json, subprocess, sys, zipfile
from pathlib import Path
from . import core

RECIPES = Path(__file__).with_name("synth_recipes.json")


def load_recipes(path=None):
    return json.loads(Path(path or RECIPES).read_text(encoding="utf-8"))


def render(sound, dst, st, rc):
    """소리 하나를 WAV(설정의 샘플레이트·스테레오·16비트)로 만든다."""
    sec = sound["seconds"]
    expr = sound["expr"]
    chain = [sound["filter"]] if sound.get("filter") else []
    chain += [f"afade=t=in:d={rc['edge_fade_in_ms'] / 1000}",
              f"afade=t=out:st={max(sec - rc['edge_fade_out_ms'] / 1000, 0):.3f}:d={rc['edge_fade_out_ms'] / 1000}",
              f"alimiter=limit={rc['limit']}:level=false"]
    src = f"aevalsrc=exprs='{expr}|{expr}':s={st['sample_rate']}:d={sec}"
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", src, "-af", ",".join(chain),
           "-ar", str(st["sample_rate"]), "-ac", str(st.get("channels", 2)), "-c:a", "pcm_s16le", str(dst)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"{sound['name']} 합성 실패: {r.stderr.strip()[-300:]}")


def synth_all(out, st=None, recipes=None):
    st = st or core.load_settings()
    rc = recipes or load_recipes()
    out = Path(out)
    index = []
    for tp in rc["topics"]:
        d = out / tp["id"]
        d.mkdir(parents=True, exist_ok=True)
        items = []
        for s in tp["sounds"]:
            f = d / f"{s['name']}.wav"
            render(s, f, st, rc)
            info = core.wav_info(f, st)
            items.append({"file": f.name, "label": s["label"], "seconds": round(info["seconds"], 2),
                          "issues": core.quality_issues(info, st)})
        index.append({k: tp[k] for k in ("id", "title", "theme", "prefix")} | {"sounds": items})
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    return index


def make_sale_packs(src, packs, st=None):
    """주제별 판매용 ZIP(wav·list.csv·description.txt)과 ZIP 밖 미리듣기 MP3."""
    st = st or core.load_settings()
    index = json.loads((Path(src) / "index.json").read_text(encoding="utf-8"))
    packs = Path(packs)
    made = []
    for tp in index:
        work = packs / "_work" / tp["id"]
        res = core.build_pack(Path(src) / tp["id"], work, tp["prefix"], st)
        text, _ = core.description_draft(tp["theme"], res["rows"])
        (work / "description.txt").write_text(text, encoding="utf-8")
        z = packs / f"{tp['prefix']}_sample_pack.zip"
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
            for f in sorted((work / "wav").glob("*.wav")):
                zf.write(f, f"wav/{f.name}")
            zf.write(work / "list.csv", "list.csv")
            zf.write(work / "description.txt", "description.txt")
        prev = packs / f"{tp['prefix']}_preview.mp3"
        core.make_preview(sorted((work / "wav").glob("*.wav")), prev, st)
        made.append((z.name, prev.name, len(res["rows"]), [r["issues"] for r in res["rows"] if r["issues"]]))
    return made


def main(argv=None):
    ap = argparse.ArgumentParser(prog="sfx-synth", description="샘플 효과음 합성 (직접 제작, 자동 업로드 없음)")
    ap.add_argument("out")
    ap.add_argument("--packs")
    a = ap.parse_args(argv)
    st = core.load_settings()
    for tp in synth_all(a.out, st):
        bad = [s for s in tp["sounds"] if s["issues"]]
        print(f"{tp['title']}: {len(tp['sounds'])}개", "확인 필요: " + str([(s['file'], s['issues']) for s in bad]) if bad else "OK")
    if a.packs:
        for z, p, n, issues in make_sale_packs(a.out, a.packs, st):
            print(z, p, f"{n}개", issues or "OK")
    print("※ 사람 귀로 직접 들어보고, 마켓에는 직접 업로드하세요.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
