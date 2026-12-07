const utf8 = new TextDecoder("utf-8", { fatal: true });

export async function getManifest() {
  const response = await fetch(new URL("./packs/manifest.json", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error("코스 파일 목록을 받지 못했습니다. HTTP " + response.status);
  const manifest = await response.json();
  const names = new Set();
  if (manifest.version !== 1 || manifest.track !== "gwanak-loop" ||
      !/^[a-z0-9_-]+$/i.test(manifest.kart ?? "") || !Array.isArray(manifest.packs) || !manifest.packs.length) {
    throw new Error("서울대 코스 파일 목록이 올바르지 않습니다.");
  }
  for (const pack of manifest.packs) {
    if (!/^[a-zA-Z0-9_-]+\.zip$/.test(pack.file) || names.has(pack.file) ||
        !Number.isSafeInteger(pack.bytes) || pack.bytes <= 0 || !/^[a-f0-9]{64}$/.test(pack.sha256)) {
      throw new Error("코스 파일 목록에 잘못된 항목이 있습니다.");
    }
    names.add(pack.file);
  }
  return manifest;
}

async function fetchPack(pack, onBytes, cache) {
  const response = await fetch(new URL("./packs/" + pack.file, import.meta.url), { cache });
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
export async function unpackIntoGame(bytes, fs, directories) {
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
      fs.writeFile(path, content, { canOwn: method === 8 });
    }
    if (performance.now() - lastYield > 30) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
  }
}

export async function loadGameFiles(fs, manifest, onProgress) {
  const total = manifest.packs.reduce((sum, pack) => sum + pack.bytes, 0);
  const directories = new Set(["/data"]);
  fs.mkdirTree("/data/replay");
  let downloaded = 0;
  for (const pack of manifest.packs) {
    const report = current => onProgress("게임 데이터 받는 중", downloaded + current, total);
    let bytes;
    try {
      bytes = await fetchPack(pack, report, "force-cache");
    } catch (error) {
      console.warn("데이터를 다시 받습니다", pack.file, error);
      bytes = await fetchPack(pack, report, "reload");
    }
    downloaded += bytes.byteLength;
    onProgress("게임 데이터 여는 중", downloaded, total);
    await unpackIntoGame(bytes, fs, directories);
  }
  const required = ["/data/stk_config.xml", "/data/tracks/" + manifest.track + "/scene.xml",
    "/data/karts/" + manifest.kart + "/kart.xml"];
  for (const file of required) {
    try {
      fs.stat(file);
    } catch {
      throw new Error("게임 실행에 필요한 파일이 없습니다. " + file);
    }
  }
}
