const $ = id => document.getElementById(id);
const titles = {collection:"코스 도감", controls:"조작법", break:"일시정지"};
const stories = {
  mine: "끊어진 다리 앞에 카트 두 대가 기다립니다. 막자 사이로 빠져나갈 틈을 찾아보세요.",
  northeu: "별이 쏟아지는 철로를 달립니다. 부스터를 쓰는 순간 코튼 SR의 양옆이 펼쳐집니다.",
  beach: "바다를 따라 길게 도는 코너입니다. 방향키를 톡톡 끊어 누르며 미끄러지는 시간을 늘려 보세요.",
  alpine: "장난감 사이에 난 좁은 입구를 노리세요. 뛰어오르기 전에 차체를 곧게 잡아야 착지가 편합니다.",
  abyss: "불빛이 길을 그려 주는 해저 도시입니다. 이온 X의 부스터가 끝날 무렵 한 번 더 속도가 붙습니다.",
  jeju: "해가 떠오르는 제주의 마지막 내리막입니다. 블랙 코튼 V1에 모아 둔 익시드를 쓸 차례입니다."
};
const clamp = x => Math.max(0, Math.min(1, x || 0));

// Use the tyre recording already in the STK sound pack. The memory rider
// has custom wheels, so the engine's standard wheel sound isn't attached.
function tyreSound() {
  let sample, source, gain, tone, lastPacket, module;
  let decoding = false;
  function load(context) {
    if (!context || !module || sample || decoding) return;
    decoding = true;
    Promise.resolve().then(() => context.decodeAudioData(module.FS.readFile("/data/sfx/skid.ogg").buffer))
    .then(decoded => { sample = decoded; }).catch(() => {
      // Some browsers can play STK's Vorbis music via WASM but cannot decode
      // Vorbis with Web Audio. Generate a short band of tyre noise in that case.
      sample = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = sample.getChannelData(0);
      let timbre = 0, low = 0;
      for (let i=0; i<data.length; i++) {
        timbre += .32 * (Math.random()*2 - 1 - timbre);
        low += .09 * (timbre - low);
        data[i] = timbre - low + .11 * Math.sin(i*2*Math.PI*970/context.sampleRate + 6*low);
      }
    });
  }
  function stop(quick = false) {
    if (!source) return;
    clearTimeout(lastPacket);
    const t = source.context.currentTime;
    gain.gain.setTargetAtTime(0, t, quick ? .005 : .024);
    source.stop(t + (quick ? .035 : .15));
    source = null;
  }
  function update(context, data, speed) {
    if (!context || !sample || !data.drifting || !data.grounded || speed < 12) {
      stop(!data.grounded);
      return;
    }
    const intensity = .55*clamp(data.slide) + .45*clamp((speed-12)/150);
    const now = context.currentTime;
    if (!source) {
      source = context.createBufferSource();
      source.buffer = sample;
      source.loop = true;
      tone = context.createBiquadFilter();
      tone.type = "lowpass";
      tone.Q.value = .6;
      gain = context.createGain();
      gain.gain.value = 0;
      source.connect(tone).connect(gain).connect(context.destination);
      source.playbackRate.value = .78;
      source.start(now, Math.random()*sample.duration);
    }
    source.playbackRate.setTargetAtTime(.84 + intensity*.27,now,.07);
    tone.frequency.setTargetAtTime(1800 + intensity*2800,now,.05);
    gain.gain.setTargetAtTime(.14 + intensity*.24,now,.025);
    // Do not leave the loop running if the renderer stops delivering frames.
    clearTimeout(lastPacket);
    lastPacket = setTimeout(stop, 320);
  }
  return { install(engine) { module = engine; }, load, update, stop };
}

function read(key) {
  try { return localStorage.getItem("first-corner:"+key); } catch { return null; }
}
function save(key, value) {
  try { localStorage.setItem("first-corner:"+key, value); } catch { /* private browsing */ }
}
function soundboard() {
  let context;
  const tyres = tyreSound();
  let muted = read("sound") === "off";
  const sound = $("sound");
  function display() {
    const label = muted ? "소리 켜기" : "소리 끄기";
    sound.querySelector("use").setAttribute("href", muted ? "#silent" : "#volume");
    sound.title = label;
    sound.setAttribute("aria-label", label);
  }
  display();
  function unlock() {
    if (muted || !window.AudioContext) return;
    try {
      context ??= new AudioContext();
      if (context.state === "suspended") context.resume().catch(()=>{});
      tyres.load(context);
    } catch (error) { console.warn("소리를 준비하지 못했습니다.", error); }
  }
  // Retry on a keyboard gesture after a restart without a title-screen click.
  function resumeAudio() {
    if (context?.state !== "running") unlock();
  }
  window.addEventListener("keydown", resumeAudio, true);
  window.addEventListener("pointerdown", resumeAudio, true);
  function play(notes) {
    unlock();
    if (!context || muted) return;
    try {
      notes.forEach((note, i) => {
        const osc = context.createOscillator(), env = context.createGain();
        const start = context.currentTime + .072 * i;
        osc.type = "triangle";
        osc.frequency.value = 440 * Math.pow(2, note / 12);
        env.gain.setValueAtTime(.0001, start);
        env.gain.exponentialRampToValueAtTime(.076, start + .009);
        env.gain.exponentialRampToValueAtTime(.0001, start + .24);
        osc.connect(env).connect(context.destination);
        osc.start(start);
        osc.stop(start + .25);
      });
    } catch { /* Web Audio is optional */ }
  }
  sound.onclick = () => {
    muted = !muted;
    save("sound", muted ? "off" : "on");
    display();
    if (muted && context) { tyres.stop(true); context.close().catch(()=>{}); context = null; }
    play([3,10]);
    if ($("stage").dataset.screen === "paused") window.Module._wg_memory_mute(+muted);
  };
  return {
    play,
    apply(module) {
      module._wg_memory_mute(+muted);
      tyres.install(module);
      unlock();
    },
    skid: (data, speed) => tyres.update(muted ? null : context, data, speed),
    stop: () => tyres.stop(true)
  };
}

export function createArcade(stage, startRace, pad) {
  const { play, apply, skid, stop: stopSound } = soundboard();
  function stop() {
    pad.clear();
    stopSound();
  }
  const panel = $("panel"), tools = $("tools"), canvas = $("canvas");
  const choices = Array.from(document.querySelectorAll("#drivers input"));
  const chapters = Array.from(document.querySelectorAll("li[data-chapter]"), node => {
    const id = node.dataset.chapter;
    const {start,end} = $("sector-"+id).dataset;
    const year = node.querySelector("small").textContent;
    const title = node.querySelector("strong").textContent;
    const kart = node.querySelector("span").textContent;
    const button = document.createElement("button");
    button.textContent = year;
    button.setAttribute("aria-label", year + "년 " + title);
    node.appendChild(button);
    const bar = document.createElement("i");
    $("segments").appendChild(bar);
    return { node, id, title, kart, year, button, bar, start:+start, end:+end, color:node.style.getPropertyValue("--era") };
  });
  const segment = id => chapters.find(c => c.id === id);
  let page = 0, live, chapterTimer, bridgeTimer, taught = false;
  const screen = name => { stage.dataset.screen = name; };
  const mode = () => stage.dataset.screen;
  const finished = () => !$("memory-ending").hidden;
  const focusCanvas = () => canvas.focus({preventScroll:true});
  function select(value, clicked) {
    const radio = choices.find(c => c.value === value) || choices[0];
    radio.checked = true;
    stage.dataset.driver = radio.value;
    if (clicked) {
      save("driver", radio.value);
      play(radio === choices[0] ? [-2,5] : [2,9]);
    }
  }
  select(read("driver"), false);
  choices.forEach(c => c.onchange = () => select(c.value, true));
  const imageFor = id => "./art/garage-" + stage.dataset.driver + "-" + id + ".png";

  function browse(index, sound = true) {
    page = (index + chapters.length) % chapters.length;
    const item = chapters[page];
    for (const c of chapters) c.button.setAttribute("aria-pressed", String(c === item));
    $("collection").style.setProperty("--paint", item.color);
    const model = $("model");
    model.src = imageFor(item.id);
    model.alt = item.kart;
    if (!matchMedia("(prefers-reduced-motion:reduce)").matches)
      model.animate([{transform:"translateX(6%)", opacity:.1}, {transform:"none",opacity:1}], {duration:230,easing:"ease-out"});
    const entry = document.querySelector(".entry");
    entry.querySelector("small").textContent = item.year;
    entry.querySelector("h3").textContent = item.title;
    entry.querySelector("strong").textContent = item.kart;
    entry.querySelector("p").textContent = stories[item.id];
    if (sound) play([2+page]);
  }
  chapters.forEach((item,i) => item.button.onclick = () => browse(i));
  $("prev").onclick = () => browse(page - 1);
  $("next-course").onclick = () => browse(page + 1);

  function showPanel(name) {
    for (const id of Object.keys(titles)) $(id).hidden = id !== name;
    panel.dataset.panel = name;
    $("panel-title").textContent = titles[name];
    if (name === "collection") browse(page,false);
    if (!panel.open) panel.showModal();
    (name === "break" ? $("resume") : $("close")).focus({preventScroll:true});
    play([5,10]);
  }
  document.querySelectorAll("[data-open]").forEach(btn => btn.onclick = () => showPanel(btn.dataset.open));
  function closePanel() {
    if (!panel.open) return;
    if (mode() === "paused") {
      if (panel.dataset.panel !== "break") { showPanel("break"); return; }
      if (!window.Module._wg_memory_pause(0)) return;
      screen("race");
      stage.insertBefore(tools, panel);
      tools.hidden = true;
    }
    panel.close();
    if (mode() === "race") focusCanvas();
    play([3]);
  }
  function pause() {
    if (mode() !== "race" || finished() || !window.Module._wg_memory_pause(1)) return;
    stop();
    screen("paused");
    panel.querySelector("header").insertBefore(tools, $("close"));
    tools.hidden = false;
    showPanel("break");
  }
  $("close").onclick = $("resume").onclick = closePanel;
  panel.oncancel = e => { e.preventDefault(); closePanel(); };
  panel.onclick = e => {
    const box = panel.getBoundingClientRect();
    if (e.target === panel && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) closePanel();
  };
  $("pause").onclick = pause;
  window.addEventListener("blur", pause);
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  const fullscreen = $("fullscreen");
  if (document.fullscreenEnabled) {
    fullscreen.hidden = false;
    fullscreen.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await stage.requestFullscreen();
      } catch (error) { console.warn("전체 화면 전환", error); }
    };
    document.addEventListener("fullscreenchange", () => {
      const full = !!document.fullscreenElement;
      fullscreen.querySelector("use").setAttribute("href", full ? "#collapse" : "#expand");
      fullscreen.title = full ? "전체 화면 종료" : "전체 화면";
      fullscreen.setAttribute("aria-label", fullscreen.title);
    });
  }
  $("home").onclick = $("memory-ending").onclick = () => location.reload();
  $("restart").onclick = () => {
    try { sessionStorage.setItem("first-corner:restart", stage.dataset.driver); } catch {}
    location.reload();
  };
  $("start-race").onclick = () => {
    if (mode() !== "home") return;
    screen("loading");
    $("load-info").hidden = false;
    $("menu").hidden = $("drivers").hidden = tools.hidden = true;
    play([-5,2,7,11,14]);
    startRace(stage.dataset.driver);
  };
  try {
    const restart = sessionStorage.getItem("first-corner:restart");
    if (restart) {
      sessionStorage.removeItem("first-corner:restart");
      select(restart,false);
      queueMicrotask(() => $("start-race").click());
    }
  } catch {}
  window.addEventListener("keydown", e => {
    if (e.metaKey || e.altKey || e.isComposing) return;
    const dir = e.code === "ArrowLeft" ? -1 : e.code === "ArrowRight" ? 1 : 0;
    const escape = e.key === "Escape";
    if (finished()) {
      if (!$("memory-ending").hidden && escape) location.reload();
      return;
    }
    if (panel.open) {
      if (escape || (mode() === "paused" && e.code === "KeyP")) {
        e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) closePanel();
      }
      else if (dir && panel.dataset.panel === "collection") { e.preventDefault(); browse(page+dir); }
      else if (mode() === "paused") e.stopImmediatePropagation();
      return;
    }
    if (mode() === "race") {
      if (escape || e.code === "KeyP") { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) pause(); }
      else if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","ShiftLeft","ControlLeft","KeyR","KeyB","Space"].includes(e.code)) {
        if (document.activeElement === canvas || !$("connection-notice").hidden) {
          e.preventDefault();
          if (document.activeElement !== canvas) focusCanvas();
        }
      }
    } else if (mode() === "home") {
      if (dir) { e.preventDefault(); select(dir < 0 ? "male" : "female",true); }
      if (e.key === "Enter" && !e.repeat && !e.target.closest("button,a")) { e.preventDefault(); $("start-race").click(); }
    }
  },true);

  function bridge(message) {
    const score = /MineDifficulty .*reason=(\w+).*hits=(\d+) level=(\d+)->(\d+)/.exec(message);
    if ((!score && !message.includes("scored=0")) || live.id !== "mine") return;
    const note = $("bridge-note");
    const success = score?.[1] === "clear";
    const easier = score && Number(score[4]) < Number(score[3]);
    note.textContent = success ? (score[2] === "0" ? "막자 돌파!" : "다리 통과!") :
      (easier ? "이번엔 막자가 한결 느슨해요" : "다리 앞에서 다시 출발!");
    note.hidden = false;
    if (success) play([7,12]);
    clearTimeout(bridgeTimer);
    bridgeTimer = setTimeout(() => { note.hidden = true; }, success ? 1400 : 2200);
  }
  function showChapter(name) {
    const current = segment(name);
    if (!current || live === current) return;
    const previous = live;
    live = current;
    for (const c of chapters) {
      if (c === current) c.node.setAttribute("aria-current","step");
      else c.node.removeAttribute("aria-current");
      c.bar.className = c === current ? "now" : c.start < current.start ? "done" : "";
    }
    stage.style.setProperty("--accent",current.color);
    stage.dataset.era = name;
    $("year").textContent = current.year;
    $("track").textContent = current.title;
    $("kart").textContent = current.kart;
    $("sector").setAttribute("href","#sector-"+name);
    $("exceed").hidden = name !== "jeju";
    if (!previous) return;
    $("bridge-note").hidden = true;
    const note = $("chapter-note"), teach = name === "jeju" && !taught;
    const preview = new Image();
    preview.src = imageFor(name);
    preview.alt = "";
    note.replaceChildren(...[...current.node.children].slice(0,3).map(n=>n.cloneNode(true)), preview);
    if (teach) {
      const hint = document.createElement("b");
      hint.textContent = pad.active() ? "보라색 익시드 버튼을 누르세요" : "스페이스바로 익시드 사용";
      note.appendChild(hint);
      taught = true;
    }
    clearTimeout(chapterTimer);
    note.hidden = false;
    chapterTimer = setTimeout(()=>{ note.hidden = true; }, teach ? 4200 : 2550);
    play([2,9,14]);
  }
  showChapter("mine");
  const timer = $("time"), digits = timer.firstChild, ms = timer.lastElementChild;
  const slots = Array.from(document.querySelectorAll(".slot"));
  const speed = $("velocity"), arrow = $("pointer"), needle = $("needle"), gear = $("gear");
  const charge = $("charge"), exceed = $("exceed"), reserve = exceed.querySelector("i");
  const digitsOf = (n,len=2) => String(n).padStart(len,"0");
  const length = Number(document.querySelector("#nav-map svg").dataset.length);
  function frame(tick, boost, remaining, velocity, data) {
    if (!data || mode() !== "race") return;
    pad.frame(tick, boost, data);
    skid(data, Math.abs(velocity));
    const elapsed = Math.round(Math.max(0,data.elapsed)*1000);
    const clock = digitsOf(Math.floor(elapsed/60000))+":"+digitsOf(Math.floor(elapsed/1000)%60);
    if (digits.nodeValue !== clock) digits.nodeValue = clock;
    ms.textContent = "."+digitsOf(elapsed%1000,3);
    speed.textContent = Math.round(Math.abs(velocity));
    gear.textContent = velocity < -1 ? "R" : "D";
    needle.setAttribute("stroke-dasharray", (clamp(Math.abs(velocity)/300)*100).toFixed(1)+" 100");
    arrow.setAttribute("transform", "translate("+(.93*data.x+.37*data.z)+" "+(.37*data.x-.93*data.z)+") rotate("+(21.7+data.heading*180/Math.PI)+")");
    charge.style.transform = "scaleX("+clamp(data.charge)+")";
    slots.forEach((node,i)=> node.classList.toggle("full",i < data.stock));
    $("boost-bank").classList.toggle("drift",data.drifting);
    const lap = clamp(data.progress)*length;
    live.bar.style.setProperty("--fraction", clamp((lap-live.start)/(live.end-live.start)));
    if (!exceed.hidden) {
      reserve.style.transform = "scaleX("+clamp(data.exceed)+")";
      exceed.classList.toggle("charged", data.exceed>=.3);
      exceed.classList.toggle("firing",data.activeExceed);
    }
  }
  return {
    showChapter, frame, bridge, stop, last:()=>live === chapters.at(-1),
    ready(module) {
      screen("race");
      apply(module);
      tools.hidden = true;
      $("curtain").hidden = true;
      $("hud").hidden = false;
      focusCanvas();
    }
  };
}
