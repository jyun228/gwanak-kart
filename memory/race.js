import { getManifest, loadGameFiles, loadDeferredMusic } from "./packs.js?v=6";
import { loadScenery } from "./scenery.js?v=4";

const canvas = document.getElementById("canvas");
const stage = document.getElementById("stage");
const curtain = document.getElementById("curtain");
const activity = document.getElementById("activity");
const detail = document.getElementById("detail");
const progress = document.getElementById("progress");
const retry = document.getElementById("retry");
const fullscreen = document.getElementById("fullscreen");
const engineRoot = new URL("./engine/", import.meta.url);
const title = document.title;
const memoryLap = document.documentElement.dataset.course === "memory";
const engineVersion = memoryLap ? 23 : 14;
const chapterNodes = Array.from(document.querySelectorAll("[data-chapter]"));
let chapterTimeout;
function showChapter(name) {
  const current = chapterNodes.find(node => node.dataset.chapter === name);
  if (!current || current.getAttribute("aria-current") === "step") return;
  const note = document.getElementById("chapter-note");
  if (note) {
    note.textContent = Array.from(current.children, part => part.textContent).join(" / ");
    note.hidden = false;
    clearTimeout(chapterTimeout);
    chapterTimeout = setTimeout(() => { note.hidden = true; }, 2600);
  }
  for (const node of chapterNodes) {
    if (node.dataset.chapter === name) node.setAttribute("aria-current", "step");
    else node.removeAttribute("aria-current");
  }
}
const courseSummary = document.getElementById("course-summary");
const modernSummary = courseSummary.textContent;
let failure;
let running = false;

function fail(error) {
  if (failure) return;
  failure = error instanceof Error ? error : new Error(String(error));
  console.error(title, failure);
  running = false;
  curtain.hidden = false;
  progress.hidden = true;
  activity.textContent = "게임을 열지 못했습니다";
  detail.textContent = failure.message;
  retry.hidden = false;
}

function checkBrowser() {
  if (!window.WebAssembly || !window.DecompressionStream || !crypto.subtle) {
    throw new Error("최신 Chrome, Edge, Firefox 또는 Safari에서 HTTPS 링크를 열어 주세요.");
  }
  const testCanvas = document.createElement("canvas");
  const context = testCanvas.getContext("webgl2");
  if (!context) throw new Error("WebGL 2를 사용할 수 없습니다. 브라우저에서 그래픽 가속을 켜고 다시 열어 주세요.");
  context.getExtension("WEBGL_lose_context")?.loseContext();
}

function initEngine() {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    function engineMessage(message, log) {
      log("[STK]", message);
      const text = String(message).replace(/\x1b\[[0-9;]*m/g, "");
      const chapter = memoryLap && /MemoryEra:\s*([a-z0-9-]+)\b/.exec(text);
      if (chapter) showChapter(chapter[1]);
      if (!memoryLap && text.includes("CampusRoute:")) {
        const historical = /1978 route active: \d+ sectors, ([\d.]+) m\./.exec(text);
        if (historical) {
          const km = (Number(historical[1]) / 1000).toFixed(2);
          courseSummary.textContent = `1978년 관악캠퍼스 / ${km} km 타임어택`;
        } else if (text.includes("Modern route active:") || text.includes("1978 route ready:")) {
          courseSummary.textContent = modernSummary;
        }
      }
      if (/\[fatal\s*\]|Aborting SuperTuxKart/i.test(text)) fail(new Error(text));
    }
    const module = {
      canvas,
      noInitialRun: true,
      locateFile: name => new URL(name === "supertuxkart.wasm" ? `supertuxkart-v${engineVersion}.wasm` : name, engineRoot).href,
      wgTrackReady: () => 1,
      print: message => engineMessage(message, console.info),
      printErr: message => engineMessage(message, console.warn),
      onRuntimeInitialized() { resolve(module); },
      onAbort(reason) {
        const error = new Error("주행 엔진을 중단했습니다. " + reason);
        reject(error);
        fail(error);
      },
    };
    window.Module = module;
    script.src = new URL(`supertuxkart-v${engineVersion}.js`, engineRoot).href;
    script.onerror = () => reject(new Error("주행 엔진 파일을 받지 못했습니다. 연결 상태를 확인해 주세요."));
    document.head.appendChild(script);
  });
}

function renderSize() {
  const box = stage.getBoundingClientRect();
  const scale = Math.min(window.devicePixelRatio || 1, 1.5, 1440 / box.width, 900 / box.height);
  return [Math.max(320, Math.round(box.width * scale)), Math.max(180, Math.round(box.height * scale))];
}

function showProgress(label, bytes, total) {
  if (failure) return;
  activity.textContent = label;
  progress.max = total;
  progress.value = bytes;
  detail.textContent = (bytes / 1e6).toFixed(1) + " / " + (total / 1e6).toFixed(1) + " MB";
}

async function start() {
  checkBrowser();
  activity.textContent = "주행 엔진 준비 중";
  // Start the first two downloads as soon as the manifest arrives, while WebAssembly initializes.
  const moduleReady = initEngine();
  const manifestReady = getManifest(memoryLap ? 20 : 15, !memoryLap);
  const presentationReady = memoryLap ? import("./memory-effects.js?v=1") : null;
  const [module, manifest, presentation] = await Promise.all([moduleReady, manifestReady, presentationReady,
    manifestReady.then(manifest => loadGameFiles(moduleReady.then(module => module.FS), manifest, showProgress))]);
  if (failure) return;
  if (presentation) {
    const lastChapter = chapterNodes[chapterNodes.length - 1];
    const effects = presentation.createMemoryEffects(stage,
      () => lastChapter?.getAttribute("aria-current") === "step",
      () => module._wg_close_memory_race());
    module.onMemoryRaceFrame = effects.frame;
    module.onMemoryFinish = effects.finish;
  }
  activity.textContent = memoryLap ? "마을 출발선을 준비하는 중" : "정문 출발선을 준비하는 중";
  progress.removeAttribute("value");
  detail.textContent = "";
  // Let the loading text paint before C++ synchronously prepares textures and the track.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const startButton = document.getElementById("start-race");
  if (startButton) {
    activity.textContent = "빌리지 손가락 출발선";
    progress.hidden = true;
    startButton.hidden = false;
    await new Promise(resolve => startButton.addEventListener("click", resolve, { once: true }));
    startButton.hidden = true;
    activity.textContent = "출발 준비 중";
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }
  const size = renderSize();
  const args = ["--windowed", "--screensize=" + size.join("x"), "--track=" + manifest.track,
    "--kart=" + manifest.kart, "--mode=1", "--laps=1", "--numkarts=1", "--use-keyboard=0", "--no-start-screen"];
  try {
    const result = module.callMain(args);
    if (typeof result === "number" && result !== 0) throw new Error("주행 엔진이 종료됐습니다. 코드 " + result);
  } catch (error) {
    // emscripten_set_main_loop unwinds main() to let requestAnimationFrame drive the race.
    if (error !== "unwind" && !(error?.name === "ExitStatus" && error.status === 0)) throw error;
  } finally {
    document.title = title;
  }
  if (failure) return;
  running = true;
  curtain.hidden = true;
  const resize = module.cwrap("wg_resize", null, ["number", "number"]);
  new ResizeObserver(() => {
    if (running) resize(...renderSize());
  }).observe(stage);
  canvas.focus({ preventScroll: true });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    loadScenery(module, manifest.sceneryPacks);
    loadDeferredMusic(module.FS, manifest).catch(error => {
      // The current course music remains available for every menu and result cue, even offline.
      console.warn("추가 음악을 받지 못해 코스 음악을 사용합니다.", error);
    });
  }));
}

retry.addEventListener("click", () => location.reload());
if (document.fullscreenEnabled) {
  fullscreen.hidden = false;
  fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stage.requestFullscreen();
      if (running) canvas.focus({ preventScroll: true });
    } catch (error) { console.warn("전체 화면 전환", error); }
  });
  document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement ? "전체 화면 종료" : "전체 화면";
  });
}
canvas.addEventListener("contextmenu", event => event.preventDefault());
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));
canvas.addEventListener("webglcontextlost", () => fail(new Error("그래픽 연결이 끊겼습니다. 게임을 다시 열어 주세요.")));
const gameKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "ShiftLeft", "ControlLeft", "KeyR", "KeyB", "Space"]);
window.addEventListener("keydown", event => {
  if (running && document.activeElement === canvas && gameKeys.has(event.code)) event.preventDefault();
}, true);
start().catch(fail);
