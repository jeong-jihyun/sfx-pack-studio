"use client";
// 폰 안 '내 보관함' — 브라우저 저장소(IndexedDB)에 결과 팩을 보관한다. 서버에는 남기지 않는다.
import { unzipSync } from "fflate";
import cfg from "../config/vault.json";

const DB = "soundpack";
const STORE = "packs";
export const QUOTA = cfg.quota_mb * 1024 * 1024;
export const WARN_RATIO = cfg.warn_ratio;

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(new Error("이 브라우저에서는 보관함을 쓸 수 없어요. (사생활 보호 모드인지 확인해 주세요)"));
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error?.name === "QuotaExceededError"
      ? new Error("폰 저장 공간이 부족해 보관하지 못했어요.") : new Error("보관함 저장에 실패했어요."));
  });
}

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

export async function deletePack(id) {
  return tx("readwrite", (s) => s.delete(id));
}

// zipBlob: 서버에서 받은 결과 ZIP, meta: 서버 메타데이터
export async function savePack({ id, name, theme, prefix, zipBlob, meta, files }) {
  const used = await usage();
  if (used + zipBlob.size > QUOTA) {
    const e = new Error(`보관함이 가득 찼어요 (${fmt(used)} / ${fmt(QUOTA)}). 홈의 '최근 팩'에서 오래된 팩을 지운 뒤 다시 보관해 주세요.`);
    e.code = "VAULT_FULL";
    throw e;
  }
  // 미리듣기 MP3는 ZIP 안에서 꺼내 따로 둔다 (바로 재생하려고)
  let demo = null;
  try {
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
