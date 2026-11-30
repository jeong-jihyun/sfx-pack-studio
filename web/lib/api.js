// 변환 서버(Render) 연결. 주소는 환경변수로 바꿀 수 있다.
// 팩마다 받는 '받기 열쇠(token)'를 X-Pack-Token 머리글로 보낸다.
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
      e.status = r.status;
      throw e;
    }
    return body;
  } catch (e) {
    if (e.name === "AbortError") { const x = new Error("서버 응답이 없어요."); x.code = "TIMEOUT"; throw x; }
    if (e instanceof TypeError) { const x = new Error("서버에 연결할 수 없어요."); x.code = "NETWORK"; throw x; }
    throw e;
  } finally {
    clearTimeout(t);
  }
}

const h = (token, extra = {}) => ({ headers: { "X-Pack-Token": token, ...extra } });

// 무료 서버는 잠들어 있으면 깨우는 데 30초~1분 걸린다
export const health = () => call("/api/v1/health", {}, 90000);
export const createPack = (body) =>
  call("/api/v1/packs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const uploadFiles = (packId, token, files) => {
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f, f.name));
  return call(`/api/v1/packs/${packId}/files`, { method: "POST", body: fd, ...h(token) }, 180000);
};
export const startBuild = (packId, token, cuts = {}) =>
  call(`/api/v1/packs/${packId}/build`, { method: "POST", body: JSON.stringify({ cuts }), ...h(token, { "Content-Type": "application/json" }) });
export const getJob = (jobId, token) => call(`/api/v1/jobs/${jobId}`, h(token), 30000);
export const getMetadata = (packId, token) => call(`/api/v1/packs/${packId}/metadata`, h(token));

export const uploadWatermark = (packId, token, blob, name) => {
  const fd = new FormData();
  fd.append("file", blob, name);
  return call(`/api/v1/packs/${packId}/watermark`, { method: "POST", body: fd, ...h(token) });
};

// 판매처에 따로 올리는 미리듣기 MP3 (ZIP을 받기 전에 받아야 한다)
export async function fetchPreview(packId, token) {
  const r = await fetch(`${API_URL}/api/v1/packs/${packId}/preview`, h(token));
  return r.ok ? r.blob() : null;
}

// ZIP을 받아 온다 (받는 순간 서버의 원본·결과는 지워진다)
export async function fetchZip(packId, token) {
  const r = await fetch(`${API_URL}/api/v1/packs/${packId}/download`, h(token));
  if (!r.ok) throw new Error("결과 ZIP을 받지 못했어요. 다시 빌드해 주세요.");
  return r.blob();
}

// 오류 코드 → 원인과 해결 방법 (UX: 실패 원인과 해결 방법을 함께 안내)
export const HELP = {
  NETWORK: "인터넷 연결을 확인한 뒤 '다시 빌드하기'를 눌러 주세요.",
  TIMEOUT: "서버가 깨어나는 중일 수 있어요. 1분쯤 뒤 다시 시도해 주세요.",
  FILES_LOST: "서버가 쉬었다 다시 켜졌어요. 폰에 있는 파일로 자동으로 다시 만들어요.",
  JOB_NOT_FOUND: "작업 기록이 정리됐어요. '다시 빌드하기'를 눌러 주세요.",
  PACK_NOT_FOUND: "작업 기록이 정리됐어요. '다시 빌드하기'를 눌러 주세요.",
  BROKEN_AUDIO: "손상됐거나 이름만 오디오인 파일이에요. 원본을 다시 저장하거나 빼 주세요.",
  CONVERT_FAILED: "이 파일은 변환되지 않았어요. 다른 형식(WAV·MP3)으로 저장해 다시 넣어 보세요.",
  UNSUPPORTED_MEDIA_TYPE: "WAV·MP3·FLAC·OGG·M4A·AIFF만 넣을 수 있어요.",
  FILE_TOO_LARGE: "파일을 나누거나 짧게 잘라 다시 넣어 주세요.",
  JOB_ALREADY_RUNNING: "이미 빌드 중이에요. 잠시 기다려 주세요.",
  AUDIO_PROCESSING_FAILED: "실패한 파일을 빼고 다시 빌드해 보세요.",
};
