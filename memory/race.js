import { getManifest, loadGameFiles, loadDeferredMusic } from "./packs.js?v=6";
import { createArcade } from "./arcade.js?v=33";
import { createMemoryEffects } from "./memory-effects.js?v=33";
import { createTouchPad } from "./touch.js?v=33";

const canvas = document.getElementById("canvas");
const stage = document.getElementById("stage");
const view = document.getElementById("road-view");
const curtain = document.getElementById("curtain");
const activity = document.getElementById("activity");
const detail = document.getElementById("detail");
const progress = document.getElementById("progress");
const retry = document.getElementById("retry");
const engineRoot = new URL("./engine/", import.meta.url);
const title = document.title;
const engineVersion = 28;
const pad = createTouchPad(stage, canvas);
const arcade = createArcade(stage, driver => begin(driver).catch(fail), pad);
let failure;
let running = false;

function fail(error) {
  if (failure) return;
  failure = error instanceof Error ? error : new Error(String(error));
  console.error(title, failure);
  running = false;
  arcade.stop();
  stage.dataset.screen = "error";
  document.getElementById("menu").hidden = true;
  document.getElementById("drivers").hidden = true;
  document.getElementById("load-info").hidden = false;
  document.getElementById("hud").hidden = true;
  document.getElementById("panel").close();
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
      const chapter = /MemoryEra:\s*([a-z0-9-]+)\b/.exec(text);
      if (chapter) arcade.showChapter(chapter[1]);
      if (text.includes("MineDifficulty ") || text.includes("MineFall ")) arcade.bridge(text);
      if (/\[fatal\s*\]|Aborting SuperTuxKart/i.test(text)) fail(new Error(text));
    }
    const module = {
      canvas,
      noInitialRun: true,
      memoryHUD: true,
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
  const box = view.getBoundingClientRect();
  const mobile = stage.dataset.touch === "true";
  const scale = Math.min(window.devicePixelRatio || 1, 1.5, (mobile ? 1080 : 1440) / box.width, (mobile ? 720 : 900) / box.height);
  return [Math.max(320, Math.round(box.width * scale)), Math.max(180, Math.round(box.height * scale))];
}

function showProgress(label, bytes, total) {
  if (failure) return;
  activity.textContent = label;
  progress.max = total;
  progress.value = bytes;
  detail.textContent = (bytes / 1e6).toFixed(1) + " / " + (total / 1e6).toFixed(1) + " MB";
}

async function prepare() {
  checkBrowser();
  activity.textContent = "주행 엔진 준비 중";
  const engine = initEngine();
  const packs = getManifest(22, false);
  const [module, manifest] = await Promise.all([engine, packs,
    packs.then(m => loadGameFiles(engine.then(e => e.FS), m, showProgress))]);
  const effects = createMemoryEffects(stage, arcade.last, manifest.finish, () => {
    arcade.stop();
    module._wg_close_memory_race();
  });
  module.onMemoryRaceFrame = (...args) => {
    effects.frame(...args);
    arcade.frame(...args);
  };
  activity.textContent = "광산 꼬불꼬불 다운힐 출발선";
  progress.max = progress.value = 1;
  detail.textContent = pad.active() ? "출발 신호가 바뀌면 자동으로 가속합니다" : "출발 신호에 맞춰 ↑를 누르세요";
  return { module, manifest };
}

// Warm the engine behind the painted title. Begin the actual race only on request.
const ready = new Promise(resolve => requestAnimationFrame(resolve)).then(prepare).catch(fail);
async function begin(driver) {
  const game = await ready;
  if (!game || failure) return;
  const { module, manifest } = game;
  const fs = module.FS;
  // Stock STK achievement popups render behind the touch controls. This
  // single-run mode has no persistent profile. Scope this to its in-memory FS.
  if (pad.active()) fs.writeFile("/data/achievements.xml", '<achievements version="1"/>');
  for (const name of fs.readdir("/data/memory-variants")) {
    if (name === "." || name === "..") continue;
    const source = "/data/memory-variants/" + name;
    if (driver === "female") fs.writeFile("/data/karts/memory-rider/" + name, fs.readFile(source));
    fs.unlink(source);
  }
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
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
  // At first the camera is behind the starting barrier. Keep the loading
  // art up while the renderer settles onto the grid, before the countdown.
  if (pad.active()) {
    let previous = await new Promise(resolve => requestAnimationFrame(resolve));
    let remaining = 950;
    while (remaining > 0 && !failure) {
      const now = await new Promise(resolve => requestAnimationFrame(resolve));
      // Shader compilation on the first frame can take longer than the intro.
      remaining -= Math.min(100, now - previous);
      previous = now;
    }
    if (failure) return;
  }
  arcade.ready(module);
  const resize = module.cwrap("wg_resize", null, ["number", "number"]);
  new ResizeObserver(() => {
    if (running) resize(...renderSize());
  }).observe(view);
  canvas.focus({ preventScroll: true });
  requestAnimationFrame(() => requestAnimationFrame(() => {

    loadDeferredMusic(module.FS, manifest).catch(error => {
      // The current course music remains available for every menu and result cue, even offline.
      console.warn("추가 음악을 받지 못해 코스 음악을 사용합니다.", error);
    });
  }));
}

retry.addEventListener("click", () => location.reload());
canvas.addEventListener("contextmenu", event => event.preventDefault());
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));
canvas.addEventListener("webglcontextlost", () => fail(new Error("그래픽 연결이 끊겼습니다. 게임을 다시 열어 주세요.")));
