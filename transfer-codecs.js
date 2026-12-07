import { restoreFields } from "./fields-decoder.mjs";

// Restore the generated course assets under the names the native game opens.
function restoreSector(encoded) {
  const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
  if (encoded.length < 8 || view.getUint32(0) !== 0x53504c31) {
    throw new Error("풍경 모델의 전송 형식을 읽을 수 없습니다.");
  }
  const blocks = view.getUint32(4, true);
  const headerEnd = 8 + blocks * 10;
  if (headerEnd > encoded.length) throw new Error("풍경 모델의 목차가 손상됐습니다.");
  const lanes = encoded.subarray(headerEnd);
  const restored = lanes.slice();
  let previousEnd = 0;
  for (let i = 0; i < blocks; i++) {
    const entry = 8 + i * 10;
    const start = view.getUint32(entry, true);
    const rows = view.getUint32(entry + 4, true);
    const stride = view.getUint8(entry + 8);
    const width = view.getUint8(entry + 9);
    const end = start + rows * stride;
    if (start < previousEnd || end > lanes.length || ![1, 2, 4].includes(width) ||
        !stride || stride % width !== 0) {
      throw new Error("풍경 모델의 정점 정보를 읽을 수 없습니다.");
    }
    previousEnd = end;
    // Integer addition modulo the field width recovers the original float and index bits.
    for (let column = 0; column < stride; column += width) {
      let value = 0;
      for (let row = 0; row < rows; row++) {
        const lane = start + column * rows + row;
        const target = start + row * stride + column;
        let delta = lanes[lane];
        if (width >= 2) delta |= lanes[lane + rows] << 8;
        if (width === 4) delta |= lanes[lane + 2 * rows] << 16 | lanes[lane + 3 * rows] << 24;
        value = (value + delta) | 0;
        restored[target] = value;
        if (width >= 2) restored[target + 1] = value >>> 8;
        if (width === 4) {
          restored[target + 2] = value >>> 16;
          restored[target + 3] = value >>> 24;
        }
      }
    }
  }
  return restored;
}

function restoreRoadGrain(context, width, height, seed) {
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  for (let i = 0, p = 0; p < pixels.length; i++, p += 4) {
    let h = (i + seed) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    h ^= h >>> 16;
    const sum = (h & 255) + ((h >>> 8) & 255) + ((h >>> 16) & 255) + (h >>> 24);
    const grain = Math.floor((sum - 510 + 25) / 50);
    for (let c = p; c < p + 3; c++) pixels[c] = (pixels[c] + grain) & 255;
  }
  context.putImageData(image, 0, 0);
}

async function terrainPng(encoded, seed) {
  const bitmap = await createImageBitmap(new Blob([encoded], { type: "image/webp" }),
    { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: seed !== undefined });
    ctx.drawImage(bitmap, 0, 0);
    if (seed !== undefined) restoreRoadGrain(ctx, bitmap.width, bitmap.height, seed);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("지형 이미지를 열 수 없습니다.")), "image/png");
    });
  } finally {
    bitmap.close();
  }
}

let terrainCache;

async function loadTerrainPng(path, source) {
  const seeded = path.endsWith(".grit");
  if (seeded && source.length < 34) throw new Error("도로 이미지를 읽을 수 없습니다.");
  const seed = seeded ? new DataView(source.buffer, source.byteOffset, 4).getUint32(0, true) : undefined;
  const encoded = seeded ? source.subarray(4) : source;
  // Q85 terrain can be small on the wire even when it contains over a million pixels.
  const header = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
  let width = 0;
  if (encoded.length >= 30) {
    const kind = header.getUint32(12);
    if (kind === 0x56503820) width = header.getUint16(26, true) & 0x3fff;
    else if (kind === 0x5650384c) width = 1 + (header.getUint16(21, true) & 0x3fff);
    else if (kind === 0x56503858) width = 1 + (header.getUint32(24, true) & 0xffffff);
  }
  if (width < 512 && !seeded) return terrainPng(encoded, seed);
  terrainCache ??= Promise.resolve().then(() => globalThis.caches?.open("gwanak-kart-terrain-png-v1"))
    .catch(() => null);
  const cache = await terrainCache;
  if (!cache) return terrainPng(encoded, seed);

  // Reuse one record per tile across releases; a changed pixel source replaces that record.
  const key = new URL("./decoded-terrain/" + path.slice(path.lastIndexOf("/") + 1), import.meta.url);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", source));
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  try {
    const saved = await cache.match(key);
    if (saved?.headers.get("X-Source-Hash") === hash) return await saved.blob();
  } catch {
    // A full or unavailable browser cache must not prevent driving.
  }
  const png = await terrainPng(encoded, seed);
  cache.put(key, new Response(png, { headers: { "X-Source-Hash": hash } })).catch(() => {});
  return png;
}

export async function decodeAsset(path, bytes) {
  if (path.endsWith(".spm.fields")) return { path: path.slice(0, -7), bytes: restoreFields(bytes) };
  if (path.endsWith(".spm.lanes") || path.endsWith(".b3d.lanes")) {
    return { path: path.slice(0, -6), bytes: restoreSector(bytes) };
  }
  if (path.endsWith(".png.webp") || path.endsWith(".png.grit")) {
    const png = await loadTerrainPng(path, bytes);
    return { path: path.slice(0, -5), bytes: new Uint8Array(await png.arrayBuffer()) };
  }
  return { path, bytes };
}
