"use client";
// '이번 작업' — 만들고 있는 팩 하나를 폰에 저장해 두고, 앱을 닫았다 열어도 이어서 하게 한다.
// 4단계(파일), 5단계(설정), 6단계(빌드)가 이 기록을 함께 쓴다.
import { run } from "./db";

const KEY = "current";
const tx = (mode, fn) => run("draft", mode, fn);

export const DEFAULT_OPTIONS = {
  removeLeadingSilence: true,
  removeTrailingSilence: true,
  normalize: true,
  createPreviewMp3: true,
  fadeInMs: 0,
  fadeOutMs: 0,
  sampleRate: 44100,
  mp3Copies: false,
  denoise: "off",
};

export async function getDraft() {
  return (await tx("readonly", (s) => s.get(KEY))) || null;
}

export async function newDraft() {
  const d = {
    key: KEY,
    name: "새 효과음 팩",
    theme: "",
    prefix: "",
    options: { ...DEFAULT_OPTIONS },
    files: [],            // [{ id, name, size, type, blob }]
    settingsDone: false,
    build: null,          // { status: "RUNNING"|"DONE"|"FAILED", packId, jobId, progress }
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await tx("readwrite", (s) => s.put(d));
  return d;
}

export async function updateDraft(patch) {
  const cur = (await getDraft()) || (await newDraft());
  const next = { ...cur, ...patch, key: KEY, updatedAt: Date.now() };
  // 파일이나 설정이 바뀌면 이전 빌드 결과는 무효 (UI 설계서 4장)
  const changed = ["files", "options", "prefix", "name", "theme"].some((k) => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(cur[k]));
  if (changed && !("build" in patch)) next.build = null;
  await tx("readwrite", (s) => s.put(next));
  return next;
}

export async function clearDraft() {
  return tx("readwrite", (s) => s.delete(KEY));
}

// 진행 단계 3개와 '다음 할 일'
export function progressOf(d) {
  const filesDone = d.files.length > 0;
  const settingsDone = filesDone && d.settingsDone;
  const buildDone = d.build?.status === "DONE";
  const steps = [
    { key: "files", label: "파일", done: filesDone, detail: filesDone ? `${d.files.length}개` : "아직" },
    { key: "settings", label: "설정", done: settingsDone, detail: settingsDone ? "완료" : "아직" },
    { key: "build", label: "빌드", done: buildDone,
      detail: buildDone ? "완료" : d.build?.status === "RUNNING" ? `${d.build.progress || 0}%` : d.build?.status === "FAILED" ? "실패" : "아직" },
  ];
  let next;
  if (!filesDone) next = { label: "다음: 파일 고르기", href: "/files" };
  else if (!settingsDone) next = { label: "다음: 팩 설정하기", href: "/settings" };
  else if (!buildDone) next = { label: d.build?.status === "FAILED" ? "다시 빌드하기" : d.build?.status === "RUNNING" ? "빌드 진행 보기" : "다음: 빌드 시작", href: "/build" };
  else next = { label: "판매 자료 보기", href: "/store" };
  const status = buildDone ? "완료" : d.build?.status === "RUNNING" ? "빌드 중" : d.build?.status === "FAILED" ? "빌드 실패" : "작성 중";
  return { steps, next, status };
}

// 미리듣기 워터마크(예: AudioJungle 공식 워터마크) — 팩이 바뀌어도 계속 쓰도록 따로 보관
export async function getWatermark() {
  return (await tx("readonly", (s) => s.get("watermark"))) || null;
}
export async function saveWatermark(file) {
  const rec = { key: "watermark", name: file.name, size: file.size, blob: new Blob([await file.arrayBuffer()], { type: file.type || "audio/wav" }) };
  await tx("readwrite", (s) => s.put(rec));
  return rec;
}
export async function clearWatermark() {
  return tx("readwrite", (s) => s.delete("watermark"));
}
