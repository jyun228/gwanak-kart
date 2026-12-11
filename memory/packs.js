import { decodeAsset } from "./transfer-codecs.js?v=3";
import { decompress } from "./fzstd.mjs";

const utf8 = new TextDecoder("utf-8", { fatal: true });

export async function getManifest(version = 2, allowFallback = true) {
  const response = await fetch(new URL(`./packs/manifest-v${version}.json`, import.meta.url), { cache: "no-cache" });
  if (allowFallback && version > 2 && response.status === 404) return getManifest(version - 1);
  if (!response.ok) throw new Error("코스 파일 목록을 받지 못했습니다. HTTP " + response.status);
  const manifest = await response.json();
  const names = new Set();
  if (manifest.version !== version || manifest.track !== "gwanak-loop" ||
      !/^[a-z0-9_-]+$/i.test(manifest.kart ?? "") || !Array.isArray(manifest.packs) || !manifest.packs.length ||
      !Array.isArray(manifest.deferredPacks) || !Array.isArray(manifest.deferredMusic) ||
      manifest.deferredMusic.some(name => !/^music\/[a-z_]+\.ogg$/.test(name) || name === "music/garden.ogg")) {
    throw new Error("코스 파일 목록이 올바르지 않습니다.");
  }
  const scenery = version >= 4 ? manifest.sceneryPacks : [];
  if (!Array.isArray(scenery)) throw new Error("풍경 파일 목록이 올바르지 않습니다.");
  const models = new Set();
  for (const pack of scenery) {
    if (!/^scenery-\d{3}-[a-f0-9]{16}\.zst$/.test(pack.file) || !Array.isArray(pack.models) || !pack.models.length)
      throw new Error("풍경 묶음이 올바르지 않습니다.");
    for (const {name, bounds} of pack.models) {
      if (!/^[a-z][a-z0-9-]+\.(?:spm|b3d)$/.test(name) || models.has(name) ||
          !Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite))
        throw new Error("풍경 모델 정보가 올바르지 않습니다.");
      models.add(name);
    }
  }
  for (const pack of [...manifest.packs, ...manifest.deferredPacks, ...scenery]) {
    const namePattern = version >= 3 ? /^(base|campus|music|scenery)-\d{3}-[a-f0-9]{16}\.zst$/ : /^[a-zA-Z0-9_-]+\.zip$/;
    if (!namePattern.test(pack.file) || names.has(pack.file) ||
        !Number.isSafeInteger(pack.bytes) || pack.bytes <= 0 || !/^[a-f0-9]{64}$/.test(pack.sha256)) {
      throw new Error("코스 파일 목록에 잘못된 항목이 있습니다.");
    }
    names.add(pack.file);
  }
  return manifest;
}

async function fetchPack(pack, onBytes, cache, signal) {
  const response = await fetch(new URL("./packs/" + pack.file, import.meta.url), { cache, signal });
  if (!response.ok) throw new Error(pack.file + " 다운로드에 실패했습니다. HTTP " + response.status);
  const reader = response.body.getReader();
  const bytes = new Uint8Array(pack.bytes);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > bytes.length) throw new Error(pack.file + "의 파일 크기가 달라졌습니다.");
      bytes.set(value, offset);
      offset += value.length;
      onBytes(offset);
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== bytes.length) throw new Error(pack.file + " 다운로드가 중단됐습니다.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (hex !== pack.sha256) throw new Error(pack.file + "의 내용이 파일 목록과 다릅니다.");
  return bytes;
}

// The build generates regular, comment-free ZIP archives containing UTF-8 paths.
// Read one entry at a time so a whole uncompressed track is never duplicated in JS memory.
export async function unpackIntoGame(bytes, fs, directories, deferredFiles) {
  if (bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd) {
    bytes = decompress(bytes);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const footer = view.byteLength - 22;
  if (footer < 0 || view.getUint32(footer, true) !== 0x06054b50 || view.getUint16(footer + 20, true) !== 0) {
    throw new Error("코스 압축 파일을 읽을 수 없습니다.");
  }
  const count = view.getUint16(footer + 10, true);
  let cursor = view.getUint32(footer + 16, true);
  let lastYield = performance.now();
  for (let idx = 0; idx < count; idx++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("코스 압축 파일의 목차가 손상됐습니다.");
    const method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const name = utf8.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    const header = view.getUint32(cursor + 42, true);
    cursor += 46 + nameLength + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
    const parts = name.split("/");
    if (name.endsWith("/")) parts.pop();
    if (!parts.length || name.includes("\\") || parts.some(part => !part || part === "." || part === "..")) {
      throw new Error("코스 압축 파일의 경로가 올바르지 않습니다.");
    }
    const path = "/data/" + parts.join("/");
    const folder = name.endsWith("/") ? path : path.slice(0, path.lastIndexOf("/"));
    if (!directories.has(folder)) {
      fs.mkdirTree(folder);
      directories.add(folder);
    }
    if (!name.endsWith("/")) {
      if (view.getUint32(header, true) !== 0x04034b50) throw new Error("코스 파일을 열 수 없습니다.");
      const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
      let content = bytes.subarray(start, start + compressed);
      if (method === 8) {
        const stream = new Blob([content]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        content = new Uint8Array(await new Response(stream).arrayBuffer());
      } else if (method !== 0) {
        throw new Error("지원하지 않는 코스 압축 형식입니다.");
      }
      if (content.length !== size) throw new Error(name + "의 압축을 풀지 못했습니다.");
      if (deferredFiles) {
        if (!deferredFiles.has(path)) throw new Error("추가 음악 파일 경로가 올바르지 않습니다.");
        // Replace the startup alias atomically, preserving any already-open fallback stream.
        fs.writeFile(path + ".pending", content, { canOwn: method === 8 });
        fs.rename(path + ".pending", path);
        deferredFiles.delete(path);
      } else if (path.endsWith(".spm.lanes") || path.endsWith(".spm.fields") ||
                 path.endsWith(".b3d.lanes") || path.endsWith(".png.webp") || path.endsWith(".png.grit")) {
        const restored = await decodeAsset(path, content);
        fs.writeFile(restored.path, restored.bytes, { canOwn: true });
      } else {
        fs.writeFile(path, content, { canOwn: method === 8 });
      }
    }
    if (performance.now() - lastYield > 30) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
  }
}

export async function loadPacks(fsReady, packs, onProgress, deferredFiles) {
  const total = packs.reduce((sum, pack) => sum + pack.bytes, 0);
  const directories = new Set(["/data"]);
  const received = packs.map(() => 0);
  let downloaded = 0;
  const controller = new AbortController();
  const queue = new Map();
  async function download(index) {
    const pack = packs[index];
    function report(bytes) {
      if (bytes <= received[index]) return;
      downloaded += bytes - received[index];
      received[index] = bytes;
      onProgress?.(downloaded === total ? "게임 데이터 여는 중" : "게임 데이터 받는 중", downloaded, total);
    }
    try {
      return await fetchPack(pack, report, "force-cache", controller.signal);
    } catch (error) {
      if (controller.signal.aborted) throw error;
      console.warn("데이터를 다시 받습니다", pack.file, error);
      return fetchPack(pack, report, "reload", controller.signal);
    }
  }
  function enqueue(index) {
    if (index < packs.length) {
      // A later fetch can fail while the previous pack is still unpacking.
      queue.set(index, download(index).then(bytes => ({ bytes }), error => ({ error })));
    }
  }
  enqueue(0);
  enqueue(1);
  try {
    const fs = await fsReady;
    fs.mkdirTree("/data");
    for (let index = 0; index < packs.length; index++) {
      const result = await queue.get(index);
      queue.delete(index);
      if (result.error) throw result.error;
      enqueue(index + 2);
      await unpackIntoGame(result.bytes, fs, directories, deferredFiles);
    }
  } finally {
    controller.abort();
  }
}

export async function loadGameFiles(fsReady, manifest, onProgress) {
  await loadPacks(fsReady, manifest.packs, onProgress);
  const fs = await fsReady;
  fs.mkdirTree("/data/replay");
  const required = ["/data/stk_config.xml", "/data/tracks/" + manifest.track + "/scene.xml",
    "/data/karts/" + manifest.kart + "/kart.xml", "/data/music/garden.ogg"];
  for (const file of required) {
    try {
      fs.stat(file);
    } catch {
      throw new Error("게임 실행에 필요한 파일이 없습니다. " + file);
    }
  }
  for (const name of manifest.deferredMusic) fs.symlink("/data/music/garden.ogg", "/data/" + name);
}

export async function loadDeferredMusic(fs, manifest) {
  const pending = new Set(manifest.deferredMusic.map(name => "/data/" + name));
  await loadPacks(fs, manifest.deferredPacks, null, pending);
  if (pending.size) throw new Error("배경 음악 묶음에 빠진 파일이 있습니다.");
}
