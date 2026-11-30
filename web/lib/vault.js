"use client";
// 폰 안 '내 보관함' — 브라우저 저장소(IndexedDB)에 결과 팩을 보관한다. 서버에는 남기지 않는다.
import { unzipSync } from "fflate";
import cfg from "../config/vault.json";

import { run } from "./db";

export const QUOTA = cfg.quota_mb * 1024 * 1024;
export const WARN_RATIO = cfg.warn_ratio;
const tx = (mode, fn) => run("packs", mode, fn);

export async function listPacks() {
  const all = await tx("readonly", (s) => s.getAll());
  return (all || []).sort((a, b) => b.savedAt - a.savedAt);
}

export async function usage() {
  const all = await listPacks();
  return all.reduce((a, p) => a + p.size, 0);
}

export async function getPack(id) {
  return tx("readonly", (s) => s.get(id));
}

// 판매 자료(설명·태그)를 고치면 보관함 기록에 다시 저장
export async function updatePackMeta(id, patch) {
  const rec = await getPack(id);
  if (!rec) return null;
  rec.meta = { ...rec.meta, ...patch };
  await tx("readwrite", (s) => s.put(rec));
  return rec;
}

export async function deletePack(id) {
  return tx("readwrite", (s) => s.delete(id));
}

// zipBlob: 서버에서 받은 결과 ZIP, meta: 서버 메타데이터
export async function savePack({ id, name, theme, prefix, zipBlob, meta, files, preview }) {
  const used = await usage();
  if (used + zipBlob.size + (preview?.size || 0) > QUOTA) {
    const e = new Error(`보관함이 가득 찼어요 (${fmt(used)} / ${fmt(QUOTA)}). 홈의 '최근 팩'에서 오래된 팩을 지운 뒤 다시 보관해 주세요.`);
    e.code = "VAULT_FULL";
    throw e;
  }
  // 미리듣기 MP3는 ZIP 안에서 꺼내 따로 둔다 (바로 재생하려고)
  let demo = preview || null; // 서버가 따로 준 미리듣기(워터마크 포함)
  if (!demo) try {
    const entries = unzipSync(new Uint8Array(await zipBlob.arrayBuffer()), { filter: (f) => f.name === "demo.mp3" });
    if (entries["demo.mp3"]) demo = new Blob([entries["demo.mp3"]], { type: "audio/mpeg" });
  } catch { /* 미리듣기가 없어도 보관은 한다 */ }
  // 브라우저가 공간이 모자랄 때 임의로 지우지 않도록 요청 (홈 화면에 추가하면 더 안전)
  try { await navigator.storage?.persist?.(); } catch {}
  const rec = { id, name, theme, prefix, zip: zipBlob, demo, meta, files, size: zipBlob.size + (demo?.size || 0), savedAt: Date.now() };
  await tx("readwrite", (s) => s.put(rec));
  return rec;
}

export function fmt(bytes) {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

// 미리듣기 MP3를 폰 '파일'로 저장 (판매처에 따로 올리는 파일)
export function savePreviewToDevice(rec) {
  if (!rec?.demo) return;
  const url = URL.createObjectURL(rec.demo);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${rec.prefix || "sfx"}_preview.mp3`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ZIP을 폰 '파일'로 저장
export function saveZipToDevice(rec) {
  const url = URL.createObjectURL(rec.zip);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${rec.prefix || "sfx"}_pack.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
