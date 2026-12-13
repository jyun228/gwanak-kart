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
const compatibility = new URLSearchParams(location.search).get("display") === "compat";
const switchDisplay = document.getElementById("switch-display");
let mobile = false, afterDraw, checkAt = 0, checksLeft = 0;
let failure;
let running = false;

function changeDisplay() {
  const url = new URL(location.href);
  if (compatibility) url.searchParams.delete("display");
  else url.searchParams.set("display", "compat");
  try { sessionStorage.setItem("first-corner:restart", stage.dataset.driver); } catch {}
  location.replace(url);
}
if (switchDisplay) switchDisplay.onclick = changeDisplay;

function fail(error) {
  if (failure) return;
  failure = error instanceof Error ? error : new Error(String(error));
  console.error(title, failure);
  if (running) window.Module?._wg_close_memory_race?.();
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
  if (mobile) {
    document.querySelector(".touch-tip").hidden = true;
    retry.textContent = compatibility ? "기본 화면으로 다시 시작" : "호환 모드로 다시 시작";
  }
  retry.hidden = false;
}

// SDL normally multiplies the window size by devicePixelRatio. The browser
// already converts CSS pixels to the desired physical resolution in renderSize.
function mobileGraphics(fs, args) {
  const gl = canvas.getContext("webgl2", {
    alpha:false, antialias:false, depth:true, stencil:false, preserveDrawingBuffer:!compatibility
  });
  if (!gl) throw new Error("3D 화면을 열 수 없습니다. Chrome이나 Safari에서 직접 열어 주세요.");

  // v28 reserves 584 bytes for Matrices (9 mat4 + vec2). Some mobile
  // drivers require the final std140 slot to be padded to a full vec4.
  const allocate = gl.bufferData.bind(gl);
  gl.bufferData = (target, source, usage, ...rest) => {
    if (target === gl.UNIFORM_BUFFER && source === 584) source = 592;
    return allocate(target, source, usage, ...rest);
  };
  args.push("--disable-mlaa", "--disable-ssao", "--disable-bloom", "--disable-glow", "--shadows=0");
  let copy;
  if (!compatibility) {
    // Forward rendering avoids the floating-point MRT and depth blit passes.
    args.push("--disable-dynamic-lights");
  } else {
    // Alternate path for devices that cannot present the WebGL surface:
    // render into 8-bit targets and present the completed frame via Canvas2D.
    const path = "/data/graphical_restrictions.xml";
    const rules = fs.readFile(path, {encoding:"utf8"});
    fs.writeFile(path, rules.replace("</graphical-restrictions>",
      '<card disable="ColorBufferFloat"/></graphical-restrictions>'));
    const screen = document.createElement("canvas");
    screen.id = "road-copy";
    screen.setAttribute("aria-hidden","true");
    screen.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    copy = screen.getContext("2d", {alpha:false});
    if (copy) canvas.after(screen);
  }

  if (switchDisplay) {
    switchDisplay.hidden = false;
    if (compatibility) switchDisplay.textContent = "기본 화면으로 다시 시작";
  }
  let blank = 0;
  const pixels = new Uint8Array(4 * 128);
  return () => {
    if (!running || document.hidden || stage.dataset.screen !== "race" || gl.isContextLost()) return;
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    if (w < 1 || h < 1) return;
    if (copy) {
      if (copy.canvas.width !== w) copy.canvas.width = w;
      if (copy.canvas.height !== h) copy.canvas.height = h;
      copy.drawImage(canvas, 0, 0);
    }
    // Only sample on startup or resize, after rendering and before submission.
    // The HTML timer and controls can still work if every 3D draw failed.
    const now = performance.now();
    if (!checksLeft || now < checkAt || gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)) return;
    const rows = Math.min(128, h);
    pixels.fill(0);
    gl.readPixels(w >> 1, (h - rows) >> 1, 1, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (pixels.some((v,i) => i % 4 !== 3 && v > 6)) {
      blank = 0;
      --checksLeft;
      checkAt = now + 2400;
    } else if (++blank >= 4) {
      fail(new Error(compatibility ? "주행 화면이 보이지 않습니다. Chrome이나 Safari에서 직접 열어 주세요."
        : "주행 화면이 검게 나와 게임을 멈췄습니다. 호환 모드로 다시 시작해 주세요."));
    } else checkAt = now + 180;
  };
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
      preRun: [m => {
        if (pad.active() || compatibility) m.ENV.SDL_VIDEO_HIGHDPI_DISABLED = "1";
      }],
      postMainLoop: () => afterDraw?.(),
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
  if (!box.width || !box.height) return [canvas.width, canvas.height];
  const width = compatibility ? 800 : mobile ? 1080 : 1440;
  const height = compatibility ? 540 : mobile ? 720 : 900;
  let scale = Math.min(window.devicePixelRatio || 1, 1.5, width / box.width, height / box.height);
  // SDL clamps each side to 480. Scale both sides together on narrow phones
  // so the kart stays in proportion after rotation and in compatibility mode.
  if (mobile) scale = Math.max(scale, Math.min(480 / Math.min(box.width, box.height),
    1440 / Math.max(box.width, box.height)));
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
  mobile = pad.active() || compatibility;
  if (mobile) module.ENV.SDL_VIDEO_HIGHDPI_DISABLED = "1";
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
  if (mobile) afterDraw = mobileGraphics(fs, args);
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
    if (!running) return;
    resize(...renderSize());
    checksLeft = 6;
    checkAt = performance.now() + 250;
  }).observe(view);
  canvas.focus({ preventScroll: true });
  requestAnimationFrame(() => requestAnimationFrame(() => {

    loadDeferredMusic(module.FS, manifest).catch(error => {
      // The current course music remains available for every menu and result cue, even offline.
      console.warn("추가 음악을 받지 못해 코스 음악을 사용합니다.", error);
    });
  }));
}

retry.addEventListener("click", () => mobile ? changeDisplay() : location.reload());
canvas.addEventListener("contextmenu", event => event.preventDefault());
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));
canvas.addEventListener("webglcontextlost", () => fail(new Error("그래픽 연결이 끊겼습니다. 게임을 다시 열어 주세요.")));
