import { loadPacks } from "./packs.js?v=4";
import { splitMesh } from "./scenery-parts.mjs";

// Transfer each restored native mesh into MEMFS without decoding geometry on
// the rendering thread. One acknowledgment limits the buffered decoded data.
let acknowledge;
const root = "/data/tracks/gwanak-loop/";
async function download(pack) {
  const expected = new Set(pack.models.map(item => root + item.name));
  const queued = [];
  const sink = {
    mkdirTree() {},
    writeFile(path, data) {
      if (!expected.delete(path)) throw new Error("Unexpected scenery entry " + path);
      const bytes = data.byteOffset || data.byteLength !== data.buffer.byteLength ? data.slice() : data;
      queued.push({ name: path.slice(root.length), bytes });
    }
  };
  await loadPacks(sink, [pack]);
  if (expected.size) throw new Error("Incomplete scenery pack " + pack.file);
  for (const { name, bytes } of queued) {
    const received = new Promise(resolve => { acknowledge = resolve; });
    const parts = splitMesh(bytes);
    postMessage({ name, bytes, parts }, [bytes.buffer, ...parts.map(p=>p.buffer)]);
    await received;
  }
}

self.onmessage = async ({data}) => {
  if (data === "received") { acknowledge?.(); return; }
  const failed = [];
  for (const pack of data) {
    try { await download(pack); }
    catch (error) { failed.push(pack.file); console.warn(pack.file, error); }
  }
  const transfers=performance.getEntriesByType("resource").map(r=>({
    file:new URL(r.name).pathname, bytes:r.encodedBodySize, end:performance.timeOrigin+r.responseEnd
  }));
  postMessage({ finished: true, failed, transfers });
};
