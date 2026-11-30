"use client";
// 폰 브라우저 저장소(IndexedDB) 공용 연결
// v1: packs(내 보관함)  v2: draft(이번 작업)
const NAME = "soundpack";
const VERSION = 2;

export function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("packs")) db.createObjectStore("packs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("draft")) db.createObjectStore("draft", { keyPath: "key" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(new Error("이 브라우저에서는 저장소를 쓸 수 없어요. (사생활 보호 모드인지 확인해 주세요)"));
  });
}

export async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error?.name === "QuotaExceededError"
      ? new Error("폰 저장 공간이 부족해 저장하지 못했어요.") : new Error("저장에 실패했어요."));
  });
}
