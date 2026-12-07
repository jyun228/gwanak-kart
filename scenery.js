// Distant silhouettes exist for the entire race, including a disconnected
// race. Full geometry replaces each silhouette in the engine's scene graph.
export function loadScenery(module, packs) {
  if (!packs?.length) return;
  const root = "/data/tracks/gwanak-loop/";
  const activate = module.cwrap("wg_activate_scenery", "number", ["string","number"]);
  const stage = module.cwrap("wg_stage_scenery", "number", ["string","number"]);
  const pending = [];
  const ready = [];
  let scheduled = false;
  let lastWork = -Infinity;
  const event = detail => window.dispatchEvent(new CustomEvent("gwanak-scenery", { detail }));
  function schedule() {
    if (scheduled || !(pending.length || ready.length)) return;
    scheduled = true;
    requestAnimationFrame(() => {
      function afterPaint(deadline) {
        scheduled = false;
        const elapsed = performance.now() - lastWork;
        if (elapsed < 15 || (deadline && deadline.timeRemaining() < 3 && elapsed < 45)) {
          schedule();
          return;
        }
        lastWork = performance.now();
        install();
      }
      if (typeof requestIdleCallback === "function") requestIdleCallback(afterPaint, {timeout: 32});
      else setTimeout(afterPaint, 0);
    });
  }
  function install() {
    const start = performance.now();
    // Warm at most one native mesh per frame. Keep the silhouette in place
    // until the full building is ready, including during an interrupted download.
    if (pending.length) {
      const job=pending[0];
      if (job.original) {
        module.FS.writeFile(root+job.name,job.original,{canOwn:true});
        job.original=null;
      }
      if (job.index < job.parts.length) {
        const partPath=root+"stream-"+job.name+"-"+job.index+".spm";
        if (job.parts[job.index]) {
          module.FS.writeFile(partPath,job.parts[job.index],{canOwn:true});
          job.parts[job.index]=null;
        }
        const state=stage(job.name,job.index);
        if (state!==0) module.FS.unlink(partPath);
        if (state<0) { pending.shift(); job.ack(); console.warn("풍경 조각을 열지 못했습니다.",job.name); }
        else if (state===1) job.index++;
        event({type:"prepare",name:job.name,cost:performance.now()-start});
      }
      if (pending[0]===job && job.index===job.parts.length) {
        ready.push(job);
        pending.shift();
        job.ack();
      }
    }
    if (ready.length && performance.now()-start < 3) {
      const job=ready.shift();
      const at=performance.now(), state=activate(job.name,job.parts.length);
      if (state===1) event({type:"installed",name:job.name,cost:performance.now()-at});
      else if (state>=0) ready.push(job);
      else console.warn("풍경 모델을 열지 못했습니다.",job.name);
    }
    schedule();
  }
  function fetchGroups(groups, attempt = 0) {
    const worker = new Worker(new URL("./scenery-worker.js?v=4", import.meta.url), { type: "module" });
    let ended = false;
    function finish(failed) {
      if (ended) return;
      ended = true;
      worker.terminate();
      if (!failed.length) return;
      const retry = () => fetchGroups(failed, attempt + 1);
      if (!navigator.onLine) addEventListener("online", retry, {once:true});
      else if (attempt < 3) setTimeout(retry, 2000 * 4**attempt);
    }
    worker.onerror = () => finish(groups);
    worker.onmessage = ({data}) => {
      if (data.finished) {
        event({type:"network",transfers:data.transfers});
        finish(groups.filter(p => data.failed.includes(p.file)));
        return;
      }
      pending.push({name:data.name,original:data.bytes,parts:data.parts,index:0,
        ack:() => { if (!ended) worker.postMessage("received"); }});
      schedule();
    };
    worker.postMessage(groups);
  }
  fetchGroups(packs);
}
