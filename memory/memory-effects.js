// The engine supplies boost, position and contact state every six physics ticks.
const noticeDistance = 24;
const modes = ["", "drift", "pad", "stock"];
const palettes = ["", "140,240,255", "255,207,112", "91,214,255"];

function boostTrails(stage) {
  const overlay = stage.querySelector("#boost-flow");
  const viewport = overlay.parentElement;
  const ctx = overlay.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let mode = 0, lastTick = 0, updatedAt = 0, animation = 0;
  new ResizeObserver(() => {
    const width = Math.min(viewport.clientWidth, 1440);
    overlay.width = Math.max(1, width);
    overlay.height = Math.max(1, Math.round(width * viewport.clientHeight / Math.max(1, viewport.clientWidth)));
  }).observe(viewport);

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    mode = 0;
    delete stage.dataset.boost;
    overlay.hidden = true;
  }

  function paint(now) {
    animation = 0;
    if (!mode || now - updatedAt > 300 || !ctx) { stop(); return; }
    const w = overlay.width, h = overlay.height;
    ctx.clearRect(0, 0, w, h);
    const era = stage.dataset.era;
    const tint = era === "mine" ? "255,191,91" : era === "northeu" ? "87,246,233" : palettes[mode];
    const count = ({mine:10, northeu:16, beach:20, alpine:24, abyss:28, jeju:32})[era] || 10;
    const strength = mode === 3 ? 1 : mode === 2 ? .85 : .62;
    // Keep the centre of the road, the kart and the bottom-centre gauge unobstructed.
    const glow = ctx.createLinearGradient(0, 0, w, 0);
    glow.addColorStop(0, `rgba(${tint},${strength * .38})`);
    glow.addColorStop(.20, `rgba(${tint},0)`);
    glow.addColorStop(.80, `rgba(${tint},0)`);
    glow.addColorStop(1, `rgba(${tint},${strength * .38})`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    if (!reduced.matches) {
      const time = lastTick / 120 + Math.min(.08, (now - updatedAt) / 1000);
      for (let i = 0; i < count; ++i) {
        const side = i % 2 ? 1 : -1;
        const lane = ((Math.floor(i / 2) * .618034 + side * .13 + 1) % 1) * 1.74 - .83;
        const phase = (time * (1.38 + (i % 5) * .15) + i * .381966) % 1;
        const tail = .25 + phase * .41;
        const head = tail + (.036 + phase * .22) * strength;
        const x = (.5 + side * tail) * w, y = (.46 + lane * tail) * h;
        const endX = (.5 + side * head) * w, endY = (.46 + lane * head) * h;
        const width = (.001 + .0035 * phase) * h;
        const streak = ctx.createLinearGradient(x, y, endX, endY);
        streak.addColorStop(0, `rgba(${tint},0)`);
        streak.addColorStop(.70, `rgba(${tint},${strength * .70})`);
        streak.addColorStop(1, `rgba(255,255,255,${strength * .95})`);
        ctx.fillStyle = streak;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(endX, endY - width);
        ctx.lineTo(endX, endY + width);
        ctx.closePath();
        ctx.fill();
      }
    }
    animation = requestAnimationFrame(paint);
  }

  return (next, tick) => {
    if (!next) { if (mode) stop(); return; }
    mode = next;
    updatedAt = performance.now();
    lastTick = tick;
    stage.dataset.boost = modes[next];
    overlay.hidden = false;
    if (!animation) animation = requestAnimationFrame(paint);
  };
}

export function createMemoryEffects(stage, isLastChapter, finish, closeRace) {
  const notice = stage.querySelector("#connection-notice");
  const confirm = stage.querySelector("#notice-confirm");
  const ending = stage.querySelector("#memory-ending");
  const setBoost = boostTrails(stage);
  let previousDistance = null, previousTick = 0;
  let notified = false, closed = false;

  function acknowledge() {
    if (!notified || closed || stage.dataset.screen !== "race") return;
    closed = true;
    setBoost(0, previousTick);
    closeRace();
    stage.dataset.finish = "held";
    stage.dataset.screen = "ending";
    notice.hidden = true;
    stage.querySelector("#hud").hidden = true;
    ending.hidden = false;
    ending.focus({ preventScroll: true });
  }
  confirm.addEventListener("click", acknowledge);
  // Only a deliberate Enter or click dismisses the connection notice.
  window.addEventListener("keydown", event => {
    if (notified && !closed && stage.dataset.screen === "race" && !event.repeat && event.key === "Enter" &&
        (document.activeElement === stage.querySelector("#canvas") || document.activeElement === confirm)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      acknowledge();
    }
  }, true);

  return {
    frame(tick, boost, _graphDistance, speed, data) {
      if (closed) return;
      if (tick < previousTick) {
        previousDistance = null;
        notified = false;
        delete stage.dataset.finish;
        notice.hidden = ending.hidden = true;
      }
      previousTick = tick;
      setBoost(boost, tick);
      if (!isLastChapter() || !data || data.sector < finish.sector - 40) {
        previousDistance = null;
        return;
      }
      // Signed distance along the final straight, independent of the virtual
      // graph edge required by STK. Crossing the line leaves the kart in Jeju.
      const x = finish.x - data.x, z = finish.z - data.z;
      const remaining = x * finish.dx + z * finish.dz;
      const lateral = Math.abs(x * finish.dz - z * finish.dx);
      if (!notified && previousDistance !== null && previousDistance > noticeDistance &&
          remaining <= noticeDistance && remaining >= 0 && lateral <= finish.halfWidth) {
        notified = true;
        stage.dataset.finish = "notice";
        notice.hidden = false;
        // The prompt is non-modal. Space still belongs to the V1 kart.
        stage.querySelector("#canvas").focus({preventScroll:true});
      }
      if (notified && remaining <= 0 && previousDistance > 0) stage.dataset.finish = "crossed";
      previousDistance = remaining;
    },
  };
}
