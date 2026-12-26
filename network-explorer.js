/* Original timetable playback and interaction layer. D3 handles viewport gestures. */
(function () {
  "use strict";
  const WIDTH = 1000;
  const HEIGHT = 520;
  const escape = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const clock = (value) => {
    const minutes = Math.round(Number(value));
    return `D${Math.floor(minutes / 1440)} ${String(Math.floor(minutes % 1440 / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  };

  window.createNetworkExplorer = function ({ host, instance, flow, layers, onStep, autoplay = true }) {
    const controller = new AbortController();
    const signal = controller.signal;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const capacities = new Map(instance.hubCapacity.map((row) => [row.hub, row.count]));
    const edges = new Map();
    const hubIds = new Set();
    instance.flows.forEach((item) => item.path.forEach((edge) => edges.set(String(edge.eid), edge)));
    instance.compressedEdges.forEach((edge) => edges.set(String(edge.eid), edge));
    edges.forEach((edge) => { hubIds.add(edge.from); hubIds.add(edge.to); });
    const hubs = Array.from(hubIds).sort();
    const coordinates = new Map();
    const parsed = hubs.map((id) => ({ id, parts: /^h(\d+)_(\d+)$/.exec(id) }));
    const rows = [...new Set(parsed.filter((hub) => hub.parts).map((hub) => Number(hub.parts[1])))].sort((a, b) => a - b);
    const cols = [...new Set(parsed.filter((hub) => hub.parts).map((hub) => Number(hub.parts[2])))].sort((a, b) => a - b);
    parsed.forEach((hub, index) => {
      const x = hub.parts ? cols.indexOf(Number(hub.parts[2])) / Math.max(1, cols.length - 1) : (index % 10) / 9;
      const y = hub.parts ? rows.indexOf(Number(hub.parts[1])) / Math.max(1, rows.length - 1) : Math.floor(index / 10) / Math.max(1, Math.ceil(hubs.length / 10) - 1);
      coordinates.set(hub.id, { x: 70 + x * 860, y: 65 + y * 375 });
    });
    let currentFlow = flow;
    let currentLayers = { ...layers };
    let minute = Number(flow?.release || 0);
    let playing = false;
    let speed = 1;
    let frame = 0;
    let lastTimestamp = 0;
    let lastStep = -1;
    let focusOnly = false;
    let disposed = false;
    let currentTransform = { x: 0, y: 0, k: 1 };
    let pointerState = null;
    let drawnSegments = [];

    host.innerHTML = `
      <div class="network-stage">
        <div class="network-stage-tools" aria-label="网络视图控制">
          <button type="button" data-net-action="zoom-in" aria-label="放大网络">＋</button>
          <button type="button" data-net-action="zoom-out" aria-label="缩小网络">−</button>
          <button type="button" data-net-action="reset">全网</button>
          <button type="button" data-net-action="fit">定位路径</button>
          <button type="button" data-net-action="focus" aria-pressed="false">聚焦路径</button>
          <output data-net-zoom>100%</output>
        </div>
        <svg id="networkMapSvg" class="network-map-svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${escape(instance.name)}恢复路径网络图" tabindex="0">
          <defs>
            <marker id="netArrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 Z" fill="#0e7c6c"/></marker>
            <marker id="netRedArrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 Z" fill="#e14432"/></marker>
          </defs>
          <g data-net-camera>
            <g data-net-background></g>
            <g data-net-hubs></g>
            <g data-net-route></g>
            <g data-net-vehicle hidden><circle class="vehicle-halo" r="13"/><circle class="vehicle-body" r="5.5"/></g>
          </g>
        </svg>
        <div class="network-tooltip" role="status" data-net-tooltip hidden></div>
        <div class="network-stage-bottom"><span>脱敏枢纽拓扑 · 滚轮缩放 · 拖动平移</span><span data-net-stage-count></span></div>
      </div>
      <div class="network-playback">
        <div class="playback-heading"><div><span class="playback-eyebrow">TIMETABLE REPLAY</span><strong data-net-title></strong></div><span class="playback-badge" data-net-badge>等待播放</span></div>
        <div class="playback-controls">
          <button type="button" class="btn btn-primary btn-compact" data-net-action="play" aria-pressed="false">播放路径</button>
          <button type="button" class="btn btn-secondary btn-compact" data-net-action="restart">重播</button>
          <button type="button" class="btn btn-secondary btn-compact" data-net-action="previous" aria-label="上一段">上一段</button>
          <button type="button" class="btn btn-secondary btn-compact" data-net-action="next" aria-label="下一段">下一段</button>
          <label class="playback-speed">速度<select data-net-speed aria-label="路径播放速度"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></label>
        </div>
        <label class="playback-progress"><span class="sr-only">运输时刻进度</span><input data-net-progress aria-label="运输时刻进度" type="range" min="0" max="1000" step="1" value="0"></label>
        <div class="playback-clock"><span data-net-start></span><strong data-net-clock></strong><span data-net-end></span></div>
        <div class="playback-detail"><strong data-net-segment></strong><span data-net-description></span></div>
        <p class="playback-note">位置按归档班次时刻插值，进度包含等班时间。播放速度为演示速度。</p>
      </div>`;
    const find = (selector) => host.querySelector(selector);
    const svg = find("svg");
    const camera = find("[data-net-camera]");
    const vehicle = find("[data-net-vehicle]");
    const tooltip = find("[data-net-tooltip]");
    const progress = find("[data-net-progress]");
    const playButton = find('[data-net-action="play"]');

    function applyTransform() {
      camera.setAttribute("transform", `translate(${currentTransform.x},${currentTransform.y}) scale(${currentTransform.k})`);
      find("[data-net-zoom]").textContent = `${Math.round(currentTransform.k * 100)}%`;
    }
    function setTransform(next) {
      currentTransform = { ...currentTransform, ...next, k: Math.max(0.55, Math.min(6, next.k ?? currentTransform.k)) };
      applyTransform();
    }
    svg.addEventListener("wheel", (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
      setTransform({ k: currentTransform.k * factor });
    }, { passive: false, signal });
    svg.addEventListener("pointerdown", (event) => {
      if (event.target.closest("[data-net-edge]")) return;
      pointerState = { x: event.clientX, y: event.clientY, tx: currentTransform.x, ty: currentTransform.y };
      svg.setPointerCapture(event.pointerId);
    }, { signal });
    svg.addEventListener("pointermove", (event) => {
      if (!pointerState) return;
      setTransform({ x: pointerState.tx + event.clientX - pointerState.x, y: pointerState.ty + event.clientY - pointerState.y });
    }, { signal });
    svg.addEventListener("pointerup", (event) => { pointerState = null; svg.releasePointerCapture?.(event.pointerId); }, { signal });
    applyTransform();

    function redrawBackground() {
      let html = "";
      if (currentLayers.flows) {
        instance.flows.forEach((item) => {
          const points = [item.path[0]?.from, ...item.path.map((edge) => edge.to)].filter(Boolean).map((id) => coordinates.get(id)).filter(Boolean);
          html += `<polyline class="base-route" points="${points.map((point) => `${point.x},${point.y}`).join(" ")}"/>`;
        });
      }
      if (currentLayers.compressed) {
        instance.compressedEdges.forEach((edge) => {
          const a = coordinates.get(edge.from), b = coordinates.get(edge.to);
          if (a && b) html += `<line class="compressed-base" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"><title>线路 ${escape(edge.eid)} · 压缩 ${edge.compression} 分钟</title></line>`;
        });
      }
      find("[data-net-background]").innerHTML = html;
      find("[data-net-background]").classList.toggle("is-muted", focusOnly);
      find("[data-net-hubs]").innerHTML = currentLayers.hubs ? hubs.map((id) => {
        const p = coordinates.get(id), saturated = Number(capacities.get(id)) >= 6;
        return `<circle class="node ${saturated ? "is-saturated" : ""}" data-hub="${escape(id)}" cx="${p.x}" cy="${p.y}" r="${saturated ? 5 : 3.5}"><title>${escape(id)} · 压缩到达线路 ${capacities.get(id) || 0}/6</title></circle>`;
      }).join("") : "";
      find("[data-net-stage-count]").textContent = `${hubs.length} 枢纽 · ${edges.size} 条展示线路`;
    }

    function redrawRoute() {
      if (!currentFlow?.path.length) {
        find("[data-net-route]").innerHTML = "";
        return;
      }
      const points = [currentFlow.path[0].from, ...currentFlow.path.map((edge) => edge.to)].map((id) => coordinates.get(id));
      const pointsText = points.map((point) => `${point.x},${point.y}`).join(" ");
      let html = `<polyline class="route-halo" points="${pointsText}"/><polyline class="route-main" points="${pointsText}"/>`;
      currentFlow.path.forEach((edge, index) => {
        const a = points[index], b = points[index + 1];
        const dx = b.x - a.x, dy = b.y - a.y;
        const length = Math.hypot(dx, dy) || 1;
        const cx = (a.x + b.x) / 2 - dy / length * 10;
        const cy = (a.y + b.y) / 2 + dx / length * 10;
        html += `<path class="net-route-segment ${edge.compression > 0 ? "is-compressed" : ""}" d="M ${a.x},${a.y} Q ${cx},${cy} ${b.x},${b.y}" data-net-edge="${index}" tabindex="0" role="button" aria-label="第 ${index + 1} 段，线路 ${escape(edge.eid)}，${escape(edge.from)} 至 ${escape(edge.to)}，压缩 ${edge.compression} 分钟" marker-end="url(#${edge.compression > 0 ? "netRedArrow" : "netArrow"})"><title>第 ${index + 1} 段 · 线路 ${escape(edge.eid)}</title></path>`;
      });
      const uniqueHubs = [...new Set([currentFlow.origin, ...currentFlow.path.map((edge) => edge.to)])];
      uniqueHubs.forEach((id) => {
        const p = coordinates.get(id);
        const kind = id === currentFlow.origin ? "node-origin" : id === currentFlow.dest ? "node-dest" : "node-route";
        html += `<circle class="${kind}" cx="${p.x}" cy="${p.y}" r="6" data-hub="${escape(id)}"/><text class="net-route-label" x="${p.x}" y="${p.y - 13}" text-anchor="middle">${escape(id)}</text>`;
      });
      find("[data-net-route]").innerHTML = html;
      drawnSegments = [...host.querySelectorAll("[data-net-edge]")];
      find("[data-net-title]").textContent = `流向 #${currentFlow.qid} · ${currentFlow.path.length} 段 · ${currentFlow.volume} 货量`;
      find("[data-net-start]").textContent = `释放 ${clock(currentFlow.release)}`;
      find("[data-net-end]").textContent = `到达 ${clock(currentFlow.arrival)}`;
      lastStep = -1;
      update();
    }

    function update() {
      if (!currentFlow?.path.length) return;
      const path = currentFlow.path;
      const complete = minute >= Number(currentFlow.arrival);
      let index = path.findIndex((edge) => minute < Number(edge.compressedArrival));
      if (index < 0) index = path.length - 1;
      const edge = path[index];
      const waiting = minute < Number(edge.cutoff);
      const from = coordinates.get(edge.from), to = coordinates.get(edge.to);
      const portion = Math.max(0, Math.min(1, (minute - edge.cutoff) / Math.max(1, edge.compressedArrival - edge.cutoff)));
      const segment = drawnSegments[index];
      const point = segment?.getPointAtLength(segment.getTotalLength() * portion);
      vehicle.hidden = false;
      vehicle.removeAttribute("hidden");
      vehicle.setAttribute("transform", `translate(${complete ? coordinates.get(currentFlow.dest).x : point?.x ?? from.x},${complete ? coordinates.get(currentFlow.dest).y : point?.y ?? from.y})`);
      vehicle.classList.toggle("is-waiting", waiting);
      progress.value = String(Math.round((minute - currentFlow.release) / Math.max(1, currentFlow.arrival - currentFlow.release) * 1000));
      progress.setAttribute("aria-valuetext", clock(minute));
      find("[data-net-clock]").textContent = clock(minute);
      const badge = find("[data-net-badge]");
      badge.textContent = complete ? "已到达 · 新达标" : playing ? waiting ? "枢纽等班" : "运输中" : "已暂停";
      badge.classList.toggle("is-complete", complete);
      find("[data-net-segment]").textContent = `第 ${index + 1}/${path.length} 段 · ${edge.from} → ${edge.to}`;
      const next = path[index + 1];
      const slack = next ? next.cutoff - edge.compressedArrival : currentFlow.target - edge.compressedArrival;
      find("[data-net-description]").textContent = complete ? `比目标提前 ${Math.round(currentFlow.target - currentFlow.arrival)} 分钟 · 较现状提前 ${currentFlow.saved} 分钟` : waiting ? `等待截单 ${clock(edge.cutoff)} · 还有 ${Math.ceil(edge.cutoff - minute)} 分钟` : `线路 #${edge.eid} · 压缩 ${edge.compression} 分钟 · ${next ? "衔接余量" : "目标余量"} ${Math.round(slack)} 分钟`;
      if (index !== lastStep) {
        drawnSegments.forEach((node, i) => {
          node.classList.toggle("is-active", i === index);
          node.classList.toggle("is-completed", i < index);
        });
        onStep(index);
        lastStep = index;
      }
    }

    function pause() {
      playing = false;
      cancelAnimationFrame(frame);
      frame = 0;
      lastTimestamp = 0;
      host.classList.remove("is-playing");
      playButton.textContent = "播放路径";
      playButton.setAttribute("aria-pressed", "false");
      update();
    }

    function tick(timestamp) {
      if (disposed || !playing) return;
      if (document.hidden || host.closest("[inert]")) { pause(); return; }
      const elapsed = lastTimestamp ? Math.min(timestamp - lastTimestamp, 100) : 0;
      lastTimestamp = timestamp;
      const duration = Math.max(1, currentFlow.arrival - currentFlow.release);
      minute = Math.min(Number(currentFlow.arrival), minute + elapsed / 20000 * duration * speed);
      update();
      if (minute >= Number(currentFlow.arrival)) pause();
      else frame = requestAnimationFrame(tick);
    }

    function play() {
      if (!currentFlow?.path.length || disposed) return;
      if (minute >= Number(currentFlow.arrival)) minute = Number(currentFlow.release);
      if (playing) return;
      playing = true;
      host.classList.add("is-playing");
      playButton.textContent = "暂停播放";
      playButton.setAttribute("aria-pressed", "true");
      lastTimestamp = 0;
      frame = requestAnimationFrame(tick);
    }

    function seekStep(index) {
      pause();
      const bounded = Math.max(0, Math.min(currentFlow.path.length - 1, Number(index)));
      minute = Number(currentFlow.path[bounded].cutoff);
      update();
    }

    function zoom(action) {
      if (action === "zoom-in" || action === "zoom-out") {
        setTransform({ k: currentTransform.k * (action === "zoom-in" ? 1.3 : 1 / 1.3) });
        return;
      }
      if (action === "fit" && currentFlow?.path.length) {
        const points = [currentFlow.path[0].from, ...currentFlow.path.map((edge) => edge.to)].map((id) => coordinates.get(id));
        const minX = Math.min(...points.map((p) => p.x)), maxX = Math.max(...points.map((p) => p.x));
        const minY = Math.min(...points.map((p) => p.y)), maxY = Math.max(...points.map((p) => p.y));
        const scale = Math.max(0.55, Math.min(3.5, 770 / Math.max(150, maxX - minX), 350 / Math.max(150, maxY - minY)));
        setTransform({ x: WIDTH / 2 - (minX + maxX) / 2 * scale, y: HEIGHT / 2 - (minY + maxY) / 2 * scale, k: scale });
      } else {
        setTransform({ x: 0, y: 0, k: 1 });
      }
    }

    host.addEventListener("click", (event) => {
      const action = event.target.closest("[data-net-action]")?.dataset.netAction;
      if (action === "play") playing ? pause() : play();
      else if (action === "restart") { minute = Number(currentFlow.release); pause(); play(); }
      else if (action === "previous") seekStep(lastStep - 1);
      else if (action === "next") seekStep(lastStep + 1);
      else if (action === "focus") {
        focusOnly = !focusOnly;
        event.target.closest("button").setAttribute("aria-pressed", String(focusOnly));
        redrawBackground();
      } else if (action) zoom(action);
      const edge = event.target.closest("[data-net-edge]");
      if (edge) seekStep(edge.dataset.netEdge);
    }, { signal });
    host.addEventListener("keydown", (event) => {
      const edge = event.target.closest("[data-net-edge]");
      if (edge && ["Enter", " "].includes(event.key)) { event.preventDefault(); seekStep(edge.dataset.netEdge); }
      if (event.target === svg && ["+", "-", "0"].includes(event.key)) {
        event.preventDefault(); zoom(event.key === "+" ? "zoom-in" : event.key === "-" ? "zoom-out" : "reset");
      }
    }, { signal });
    progress.addEventListener("input", () => {
      const value = Number(progress.value);
      pause();
      minute = Number(currentFlow.release) + value / 1000 * (currentFlow.arrival - currentFlow.release);
      update();
    }, { signal });
    find("[data-net-speed]").addEventListener("change", (event) => { speed = Number(event.target.value); }, { signal });
    host.addEventListener("pointerover", (event) => {
      const node = event.target.closest("[data-net-edge], [data-hub]");
      if (!node) return;
      if (node.dataset.hub) {
        tooltip.textContent = `${node.dataset.hub} · 压缩到达线路 ${capacities.get(node.dataset.hub) || 0}/6`;
      } else {
        const edge = currentFlow.path[Number(node.dataset.netEdge)];
        tooltip.textContent = `线路 #${edge.eid} · ${clock(edge.cutoff)} → ${clock(edge.compressedArrival)} · 压缩 ${edge.compression} 分钟`;
      }
      tooltip.hidden = false;
    }, { signal });
    host.addEventListener("pointerout", (event) => {
      if (event.target.closest("[data-net-edge], [data-hub]")) tooltip.hidden = true;
    }, { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); }, { signal });
    reducedMotion.addEventListener("change", () => { if (reducedMotion.matches) pause(); }, { signal });
    redrawBackground();
    redrawRoute();
    if (autoplay && !reducedMotion.matches) play();

    return {
      setFlow(nextFlow) { pause(); currentFlow = nextFlow; minute = Number(nextFlow.release); redrawRoute(); if (!reducedMotion.matches) play(); },
      setLayers(nextLayers) { currentLayers = { ...nextLayers }; redrawBackground(); },
      seekStep,
      getState() { return { playing, minute, speed, step: lastStep, pendingFrame: frame !== 0, disposed }; },
      destroy() {
        disposed = true;
        pause();
        controller.abort();
      },
    };
  };
})();
