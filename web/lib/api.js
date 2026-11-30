// 변환 서버(Render) 연결. 주소는 환경변수로 바꿀 수 있다.
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://sfx-pack-studio-api.onrender.com").replace(/\/$/, "");

async function call(path, opts = {}, timeoutMs = 90000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(API_URL + path, { ...opts, signal: ctrl.signal });
    const body = r.status === 204 ? null : await r.json().catch(() => null);
    if (!r.ok) {
      const e = new Error(body?.error?.message || `서버 오류 (${r.status})`);
      e.code = body?.error?.code;
      throw e;
    }
    return body;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("서버 응답이 없어요. 잠시 뒤 다시 시도해 주세요.");
    if (e instanceof TypeError) throw new Error("서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.");
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// 무료 서버는 잠들어 있으면 깨우는 데 30초~1분 걸린다
export const health = () => call("/api/v1/health", {}, 90000);
export const createPack = (body) =>
  call("/api/v1/packs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const uploadFiles = (packId, files) => {
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f, f.name));
  return call(`/api/v1/packs/${packId}/files`, { method: "POST", body: fd }, 180000);
};
export const startBuild = (packId) => call(`/api/v1/packs/${packId}/build`, { method: "POST" });
export const getJob = (jobId) => call(`/api/v1/jobs/${jobId}`);
export const getMetadata = (packId) => call(`/api/v1/packs/${packId}/metadata`);
export const downloadUrl = (packId) => `${API_URL}/api/v1/packs/${packId}/download`;

// ZIP을 받아 온다 (받는 순간 서버의 원본·결과는 지워진다)
export async function fetchZip(packId) {
  const r = await fetch(downloadUrl(packId));
  if (!r.ok) throw new Error("결과 ZIP을 받지 못했어요. 다시 빌드해 주세요.");
  return r.blob();
}
