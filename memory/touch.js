// STK's SDL keyboard driver listens for bubbling events, including their
// physical code. Keep timing, drift qualification and charge in the engine.
const keys = {
  gas:    ["ArrowUp",    "ArrowUp",    38],
  brake:  ["ArrowDown",  "ArrowDown",  40],
  left:   ["ArrowLeft",  "ArrowLeft",  37],
  right:  ["ArrowRight", "ArrowRight", 39],
  drift:  ["ShiftLeft",  "Shift",      16],
  boost:  ["ControlLeft","Control",    17],
  rescue: ["KeyR",       "r",          82],
  exceed: ["Space",      " ",          32]
};

export function createTouchPad(stage, canvas) {
  const pad = document.getElementById("touch-pad");
  const buttons = new Map(Array.from(pad.querySelectorAll("[data-drive]"), b => [b.dataset.drive, b]));
  const fingers = new Map(), held = new Set(), timers = new Map();
  const active = () => stage.dataset.touch === "true";
  const racing = () => active() && stage.dataset.screen === "race" && !document.hidden;
  let started = false, tick = 0, restoreAt = 0, sliding = false;

  function key(action, down) {
    if (held.has(action) === down) return;
    if (down) held.add(action); else held.delete(action);
    const [code, value, legacy] = keys[action];
    const e = new KeyboardEvent(down ? "keydown" : "keyup", {
      code, key:value, location:code.endsWith("Left") && !code.startsWith("Arrow") ? 1 : 0,
      keyCode:legacy, which:legacy, shiftKey:held.has("drift"), ctrlKey:held.has("boost"),
      bubbles:true, cancelable:true
    });
    // Some WebKit versions ignore the legacy constructor fields.
    if (e.keyCode !== legacy) Object.defineProperty(e, "keyCode", {value:legacy});
    if (e.which !== legacy) Object.defineProperty(e, "which", {value:legacy});
    canvas.dispatchEvent(e);
  }
  function sync() {
    if (!racing() || !started) return;
    const wanted = new Set(fingers.values());
    // The most recently touched arrow wins, even when the other is still held.
    const turn = [...fingers.values()].reverse().find(a => a === "left" || a === "right");
    for (const a of ["left","right"]) if (a !== turn) key(a,false);
    if (turn) key(turn,true);
    key("drift", wanted.has("drift"));
    key("gas", !wanted.has("brake") && tick >= restoreAt);
    key("brake", wanted.has("brake"));
  }
  function clear() {
    fingers.clear();
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    restoreAt = 0;
    sliding = false;
    for (const action of [...held]) key(action,false);
    for (const b of buttons.values()) b.classList.remove("pressed");
  }
  function choose(touch) {
    if (active() && !touch) clear();
    stage.dataset.touch = String(touch);
    canvas.setAttribute("aria-label",touch ? "게임 화면. 자동 가속. 화면 아래의 버튼으로 운전합니다." :
      "게임 화면. 방향키로 주행하고 왼쪽 Shift로 드리프트합니다.");
  }
  choose(matchMedia("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints > 0 && matchMedia("(hover: none)").matches));
  window.addEventListener("pointerdown", e => {
    if (e.pointerType === "touch" && !active()) choose(true);
  }, true);
  // A hardware keyboard can take over on tablets and convertible laptops.
  window.addEventListener("keydown", e => {
    if (e.isTrusted && active() && Object.values(keys).some(k => k[0] === e.code)) choose(false);
  }, true);

  function change(id, action, cancelled = false) {
    const old = fingers.get(id);
    if (old === action) return;
    fingers.delete(id);
    if (action) fingers.set(id,action);
    if (old && ![...fingers.values()].includes(old)) {
      buttons.get(old).classList.remove("pressed");
      if (old === "drift" && sliding && !cancelled && !action) {
        // Lift for at least one simulation update before reapplying throttle.
        // Use physics time, not a wall-clock timeout on a slow device.
        restoreAt = tick + 12;
      }
    }
    if (action) buttons.get(action).classList.add("pressed");
    if (action === "brake") restoreAt = 0;
    sync();
    if (started && ["boost","exceed","rescue"].includes(action) && !timers.has(action)) {
      key(action,true);
      timers.set(action,setTimeout(() => {
        key(action,false);
        timers.delete(action);
      },110));
    }
  }
  pad.addEventListener("pointerdown", e => {
    const b = e.target.closest("[data-drive]");
    if (!b || !racing() || e.button !== 0) return;
    e.preventDefault();
    canvas.focus({preventScroll:true});
    pad.setPointerCapture(e.pointerId);
    change(e.pointerId,b.dataset.drive);
  });
  pad.addEventListener("pointermove", e => {
    const old = fingers.get(e.pointerId);
    if (!old || !racing()) return;
    const target = document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-drive]");
    if (target && target.parentElement === buttons.get(old).parentElement &&
        (old === "left" || old === "right")) change(e.pointerId,target.dataset.drive);
  });
  for (const event of ["pointerup","pointercancel","lostpointercapture"]) {
    pad.addEventListener(event, e => {
      if (fingers.has(e.pointerId)) change(e.pointerId,null,event !== "pointerup");
    });
  }
  pad.addEventListener("contextmenu", e => e.preventDefault());
  window.addEventListener("blur",clear);
  window.addEventListener("pagehide",clear);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clear(); });
  matchMedia("(orientation: portrait)").addEventListener("change",clear);

  function frame(t, boost, data) {
    if (!racing()) return;
    tick = t;
    started = t > 0 && data.elapsed > 0;
    sliding = data.drifting && data.grounded && !boost;
    buttons.get("boost").classList.toggle("ready",data.stock > 0 && !boost);
    buttons.get("exceed").classList.toggle("ready",data.exceed >= .30 && !data.activeExceed);
    // Avoid calling back into SDL in the middle of an engine physics update.
    if (started && !held.has("gas") && !held.has("brake") && tick >= restoreAt)
      queueMicrotask(sync);
  }
  return { active, frame, clear };
}
