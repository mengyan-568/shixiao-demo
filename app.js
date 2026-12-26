/* global window, document, setTimeout, clearInterval, setInterval, Blob, URL */
(function () {
  "use strict";

  const DATA = window.DEMO_DATA;
  if (!DATA) {
    document.body.innerHTML = "<p style='padding:24px'>data.js 未加载，请确认文件完整。</p>";
    return;
  }

  const fmt = (value, digits = 0) =>
    Number(value).toLocaleString("zh-CN", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });

  const esc = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const VIEW_META = {
    overview: ["DECISION COCKPIT", "总览驾驶舱"],
    workbench: ["OPTIMIZATION WORKBENCH", "方案工作台"],
    network: ["NETWORK EXPLORER", "网络与路径"],
    plan: ["EXECUTION PLAN", "压缩执行计划"],
    stress: ["ROBUSTNESS STRESS", "稳健性压力测试"],
    lab: ["PARAMETER LAB", "参数实验室"],
    compare: ["BENCHMARK", "方案对照"],
    model: ["MODEL & AUDIT", "模型与验收"],
  };

  const state = {
    view: "overview",
    instanceId: "1",
    flowId: null,
    sensitivityKey: "base",
    runProgress: 5,
    running: false,
    showAllCompressed: false,
    planHub: null,
    comboQid: null,
    comboOn: null,
    stress: { mode: "delay", value: 0, edgeId: null },
    layers: { flows: true, compressed: true, hubs: true },
    demo: { x1: 0, x2: 0 },
    timer: null,
    guide: { active: false, index: 0, restore: null },
    faq: {
      open: false,
      navigating: false,
      returnFocus: null,
      openedFromGuide: false,
    },
  };

  const els = {};
  let networkExplorer = null;

  function getInstance(id = state.instanceId) {
    return DATA.instances.find((item) => item.id === String(id)) || DATA.instances[0];
  }

  function getSelectedFlow(instance) {
    return (
      instance.flows.find((flow) => flow.qid === Number(state.flowId)) ||
      instance.flows[0] ||
      null
    );
  }

  function formatClock(seconds) {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  }

  function guideSteps() {
    const total = DATA.totals;
    const evidence = DATA.evidence;
    const base = DATA.sensitivity.find((row) => row.key === "base");
    const edgeSaving = total.baselineEdges - total.compressedEdges;
    const minuteSaving = total.baselineF2 - total.f2;
    const m6AboveM0Count = DATA.comparison.filter(
      (row) => Number(row.M6.f1) > Number(row.M0.f1),
    ).length;
    const f1 = evidence.formulaChecks.f1;
    const time = evidence.timeSummary;
    const durations = [45, 55, 50, 45, 45, 60];
    const definitions = [
      {
        view: "overview",
        label: "业务价值",
        title: "先回答“做了多少、值不值得”",
        talk: `四算例恢复 ${fmt(total.attained)} 条流向、${fmt(total.volume)} 单位货量，以 ${fmt(total.compressedEdges)} 条压缩线路取得 F₁=${fmt(total.f1)}；口径始终按 F₁ 优先、F₂ 次优。`,
      },
      {
        view: "workbench",
        label: "模型流程",
        title: "再看“为什么要这样做”",
        talk: "固定路径把时刻衔接转成逐边最小压缩阈值，共享线路支付一次成本；两阶段模型先最大化净收益，再最小化总压缩分钟。以下动画只重放归档流程，不在浏览器内重算。",
      },
      {
        view: "network",
        label: "路径解释",
        title: "把一条恢复流向还原到每一次衔接",
        talk: "算例 3 的路径展示每段截单、原到达与压缩后到达：中间线路为赶上下游截单而压缩，末段为目标时刻而压缩，同一条线路可服务多个流向。",
      },
      {
        view: "lab",
        label: "参数取舍",
        title: "用参数实验说明运营取舍",
        talk: `当前展示官方参数 K=${fmt(DATA.params.K)}、β=${fmt(DATA.params.beta)} 的基准方案：F₁=${fmt(base.f1)}、恢复货量 ${fmt(base.volume)}、压缩 ${fmt(base.compressedEdges)} 条线路、总压缩 ${fmt(base.f2)} 分钟。可点击 K=3、K=9、β=1、β=10 场景比较取舍；这里仅是算例 3 固定候选池实验。`,
      },
      {
        view: "compare",
        label: "消融对照",
        title: "解释增益究竟来自哪里",
        talk: `当前页对照 S、H、M0、M6：M6 合计 F₁=${fmt(total.f1)}，较 H 少 ${fmt(edgeSaving)} 条线路、少 ${fmt(minuteSaving)} 分钟，覆盖率 ${fmt(total.coverage, 2)}%。M6 F₁ 高于 M0 的算例为 ${m6AboveM0Count}/${DATA.comparison.length} 个，表中数值按官方路由模块重算。`,
      },
      {
        view: "model",
        label: "证据边界",
        title: "最后给出可核验证据和适用边界",
        talk: `页面展示 ${fmt(evidence.hashSummary.passed)}/${fmt(evidence.hashSummary.checked)} 份 CSV 哈希一致，F₁ 按 ${fmt(f1.volume)}−${fmt(f1.beta)}×${fmt(f1.compressedEdges)}=${fmt(f1.recomputed)} 独立复算；最慢 ${fmt(time.slowestSeconds, 2)} 秒，仅占 ${fmt(time.limitSeconds)} 秒时限的 ${fmt(time.slowestUtilization, 2)}%。边界是脱敏竞赛算例与归档结果，非顺丰生产实时数据。`,
      },
    ];
    let elapsed = 0;
    return definitions.map((definition, index) => {
      const duration = durations[index];
      const start = elapsed;
      elapsed += duration;
      return {
        ...definition,
        duration,
        start,
        end: elapsed,
      };
    });
  }

  function guideStepForView(view) {
    return guideSteps().findIndex((step) => step.view === view);
  }

  function prepareGuideStep(step) {
    if (["workbench", "network", "lab", "model"].includes(step.view)) {
      state.instanceId = "3";
    }
    if (step.view === "network") state.flowId = 3;
    if (step.view === "lab") state.sensitivityKey = "base";
  }

  function renderDefenseDock() {
    if (!state.guide.active) {
      els.defenseDock.hidden = true;
      els.defenseDock.innerHTML = "";
      return;
    }
    const steps = guideSteps();
    const index = state.guide.index;
    const step = steps[index];
    const progress = ((index + 1) / steps.length) * 100;
    els.defenseDock.hidden = false;
    els.defenseDock.innerHTML = `
      <div class="defense-dock-head">
        <div class="defense-dock-brand">
          <span class="defense-live-dot"></span>
          <div><small>DEFENSE MODE</small><strong>答辩模式 · 5 分钟导览</strong></div>
        </div>
        <div class="guide-progress" aria-label="导览进度 ${index + 1}/${steps.length}">
          <div class="guide-progress-track"><span style="width:${progress}%"></span></div>
          <strong>${index + 1} / ${steps.length}</strong>
        </div>
        <button class="guide-faq" data-guide-faq>问答速查</button>
        <button class="guide-exit" data-guide-exit>退出并恢复 <kbd>Esc</kbd></button>
      </div>
      <div class="guide-step-tabs" aria-label="导览步骤">
        ${steps
          .map(
            (item, stepIndex) => `<button class="guide-step-tab ${stepIndex === index ? "is-active" : ""} ${stepIndex < index ? "is-done" : ""}" data-guide-step="${stepIndex}" aria-current="${stepIndex === index ? "step" : "false"}">
              <span>${stepIndex < index ? "✓" : stepIndex + 1}</span><b>${esc(item.label)}</b>
            </button>`,
          )
          .join("")}
      </div>
      <div class="defense-dock-body">
        <div class="guide-talk">
          <div class="guide-stage-meta">STEP 0${index + 1} · ${esc(VIEW_META[step.view][1])} · 建议 ${formatClock(step.start)}–${formatClock(step.end)}</div>
            <h2 id="guideTalkTitle">${esc(step.title)}</h2>
            <p id="guideTalkText">${esc(step.talk)}</p>
        </div>
        <div class="guide-controls">
          <button class="btn guide-btn guide-btn-prev" data-guide-prev ${index === 0 ? "disabled" : ""}>← 上一步</button>
          <span class="guide-key-hint"><kbd>←</kbd><kbd>→</kbd> 切换</span>
          <button class="btn guide-btn guide-btn-next" data-guide-next>${index === steps.length - 1 ? "完成并退出" : "下一步 →"}</button>
        </div>
      </div>
    `;
    els.defenseDock.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      const strip = els.defenseDock.querySelector(".guide-step-tabs");
      const activeTab = strip && strip.querySelector(".guide-step-tab.is-active");
      if (strip && activeTab && strip.scrollWidth > strip.clientWidth) {
        strip.scrollLeft =
          activeTab.offsetLeft - strip.clientWidth / 2 + activeTab.offsetWidth / 2;
      }
      els.defenseDock.focus({ preventScroll: true });
      setTimeout(() => {
        if (!els.defenseDock.contains(document.activeElement)) {
          els.defenseDock.focus({ preventScroll: true });
        }
      }, 30);
    });
  }

  function goToGuideStep(index) {
    if (!state.guide.active) return;
    const steps = guideSteps();
    const bounded = Math.max(0, Math.min(steps.length - 1, Number(index)));
    state.guide.index = bounded;
    const step = steps[bounded];
    prepareGuideStep(step);
    state.view = step.view;
    window.scrollTo(0, 0);
    closeSidebar();
    renderView();
    renderDefenseDock();
    announce(`答辩导览第 ${bounded + 1} 步：${step.title}`);
  }

  function setGuideBackgroundInert(active) {
    [els.sidebar, document.querySelector(".main-area")].forEach((element) => {
      if (!element) return;
      element.inert = active;
      if (active) element.setAttribute("aria-hidden", "true");
      else element.removeAttribute("aria-hidden");
    });
  }

  function startDefenseMode() {
    if (state.guide.active) return;
    state.guide = {
      active: true,
      index: 0,
      restore: {
        view: state.view,
        instanceId: state.instanceId,
        flowId: state.flowId,
        sensitivityKey: state.sensitivityKey,
        layers: { ...state.layers },
        scrollY: window.scrollY,
      },
    };
    document.body.classList.add("is-guide-active");
    setGuideBackgroundInert(true);
    els.defenseStartBtn.setAttribute("aria-pressed", "true");
    els.defenseStartBtn.innerHTML =
      '<span class="defense-play" aria-hidden="true">■</span><span class="defense-btn-label">导览中</span>';
    goToGuideStep(0);
  }

  function exitDefenseMode({ restoreState = true, showToastMessage = true } = {}) {
    if (!state.guide.active) return;
    const restore = state.guide.restore;
    state.guide = { active: false, index: 0, restore: null };
    document.body.classList.remove("is-guide-active");
    setGuideBackgroundInert(false);
    els.defenseDock.inert = false;
    els.defenseStartBtn.setAttribute("aria-pressed", "false");
    els.defenseStartBtn.innerHTML =
      '<span class="defense-play" aria-hidden="true">▶</span><span class="defense-btn-label">5分钟导览</span>';
    renderDefenseDock();
    if (restore && restoreState) {
      state.view = restore.view;
      state.instanceId = restore.instanceId;
      state.flowId = restore.flowId;
      state.sensitivityKey = restore.sensitivityKey;
      state.layers = { ...restore.layers };
      renderView();
      requestAnimationFrame(() => {
        els.defenseStartBtn.focus({ preventScroll: true });
        window.scrollTo(0, restore.scrollY || 0);
      });
      setTimeout(() => {
        const active = document.activeElement;
        if (!state.guide.active && (!active || active === document.body)) {
          els.defenseStartBtn.focus({ preventScroll: true });
        }
      }, 140);
    }
    if (showToastMessage) {
      showToast("已退出答辩导览并恢复进入前的页面状态");
    }
    announce("已退出答辩导览");
  }

  function faqItems() {
    const total = DATA.totals;
    const evidence = DATA.evidence;
    const base = DATA.sensitivity.find((row) => row.key === "base");
    const k3 = DATA.sensitivity.find((row) => row.key === "K-3");
    const beta10 = DATA.sensitivity.find((row) => row.key === "beta-10");
    const comparisonTotals = {};
    for (const method of ["S", "H", "M0", "M6"]) {
      comparisonTotals[method] = DATA.comparison.reduce(
        (sum, row) => sum + Number(row[method].f1),
        0,
      );
    }
    const m6AboveM0 = DATA.comparison.filter(
      (row) => Number(row.M6.f1) > Number(row.M0.f1),
    ).length;
    const constraints = evidence.constraintSummary;
    const maxHubCount = Math.max(
      ...evidence.constraintChecks.map((row) => Number(row.maxHubCount)),
    );
    const maxPrimaryGap = Math.max(
      ...DATA.instances.map((item) => Number(item.solver.primaryGap)),
    );

    return [
      {
        id: "Q01",
        question: "优化目标和官方参数是什么？",
        answer: `先最大化 F₁=α×新达标货量−β×压缩线路数；F₁ 相同时再最小化 F₂。官方参数为 α=${fmt(DATA.params.alpha)}、β=${fmt(DATA.params.beta)}。`,
        targetView: "model",
        targetSelector: "#modelExplanation",
        targetLabel: "模型公式",
      },
      {
        id: "Q02",
        question: "K=6 约束到底限制什么？",
        answer: `每个到达枢纽被压缩的到达线路条数累计不超过 K=${fmt(DATA.params.K)}；当前四算例独立复核的最大枢纽计数为 ${fmt(maxHubCount)}/${fmt(DATA.params.K)}。`,
        targetView: "model",
        targetSelector: "#evidenceConstraints",
        targetLabel: "逐案约束表",
      },
      {
        id: "Q03",
        question: "压缩量如何保持时刻可行？",
        answer: `每条线路满足 0≤x_e≤max_compression_e，且压缩后到达 arrival_e−x_e≥cutoff_e；逐案复核 ${fmt(constraints.passedCases)}/${fmt(constraints.checkedCases)} 通过。`,
        targetView: "model",
        targetSelector: "#evidenceConstraints",
        targetLabel: "上限与截单证据",
      },
      {
        id: "Q04",
        question: "improved 应该填哪些流向？",
        answer: `只填现状未达标、且在方案下最早到达不晚于目标的新达标流向；四算例 ${fmt(constraints.checkedSegments)} 条路径段已完成连续性和到达复核。`,
        targetView: "model",
        targetSelector: "#evidenceConstraints",
        targetLabel: "新达标复核",
      },
      {
        id: "Q05",
        question: "四算例合计结果是多少？",
        answer: `恢复 ${fmt(total.attained)} 条流向、${fmt(total.volume)} 单位货量，压缩 ${fmt(total.compressedEdges)} 条线路，F₁=${fmt(total.f1)}、F₂=${fmt(total.f2)} 分钟。`,
        targetView: "overview",
        targetSelector: "#overviewMetrics",
        targetLabel: "总览指标",
      },
      {
        id: "Q06",
        question: "为什么 M6 对照 S、H、M0 有改进？",
        answer: `四组合计 F₁：S=${fmt(comparisonTotals.S)}、H=${fmt(comparisonTotals.H)}、M0=${fmt(comparisonTotals.M0)}、M6=${fmt(comparisonTotals.M6)}；M6 高于 M0 的算例为 ${fmt(m6AboveM0)}/${fmt(DATA.comparison.length)}，对照均按官方路由模块重算。`,
        targetView: "compare",
        targetSelector: "#compareSummary",
        targetLabel: "方案对照",
      },
      {
        id: "Q07",
        question: "K 和 β 变化有什么运营含义？",
        answer: `算例 3 中 K=3 时比基准少恢复 ${fmt(base.volume - k3.volume)} 货量；β=10 时比基准少用 ${fmt(base.compressedEdges - beta10.compressedEdges)} 条线路、少恢复 ${fmt(base.volume - beta10.volume)} 货量。`,
        targetView: "lab",
        targetSelector: "#labScenarioSwitch",
        targetLabel: "参数场景",
      },
      {
        id: "Q08",
        question: "如何证明材料不是页面手填？",
        answer: `证据由正式输入、归档输出和实验记录自动生成；当前 ${fmt(evidence.hashSummary.passed)}/${fmt(evidence.hashSummary.checked)} 份预期 CSV 的实际 SHA-256 与预期指标记录一致。`,
        targetView: "model",
        targetSelector: "#evidenceHashGrid",
        targetLabel: "哈希明细",
      },
      {
        id: "Q09",
        question: "是否证明完整网络全局最优？",
        answer: "不作这一表述。可验证的是有限候选池模型的求解状态与归档复算结果；完整网络最优性仍受候选覆盖、标签截断和静态时刻假设限制。",
        targetView: "model",
        targetSelector: "#evidenceBoundary",
        targetLabel: "边界声明",
      },
      {
        id: "Q10",
        question: "浏览器是否现场求解？运行时限如何？",
        answer: `浏览器只重放归档流程，不运行 SciPy/HiGHS；归档完整运行 ${fmt(evidence.timeSummary.fastestSeconds, 2)}—${fmt(evidence.timeSummary.slowestSeconds, 2)} 秒，最慢占 ${fmt(evidence.timeSummary.limitSeconds)} 秒限时的 ${fmt(evidence.timeSummary.slowestUtilization, 2)}%。`,
        targetView: "workbench",
        targetSelector: "#archiveBoundaryChip",
        targetLabel: "归档流程标识",
      },
      {
        id: "Q11",
        question: "为什么采用两阶段词典序求解？",
        answer: `赛题先比较 F₁、再比较 F₂；两阶段模型先固定净收益，再最小化压缩分钟。四算例第一阶段 MIP Gap 最大值为 ${fmt(maxPrimaryGap)}。`,
        targetView: "model",
        targetSelector: "#modelExplanation",
        targetLabel: "两阶段模型",
      },
      {
        id: "Q12",
        question: "为什么一段压缩可能单独无效，需要多段协同？",
        answer: "路径要逐段满足到达与下一班截单的衔接阈值，因此部分路径需要多段同时满足压缩要求；页面中的 A→B→C 交互用于演示这种互补机制。",
        targetView: "model",
        targetSelector: "#complementarityPanel",
        targetLabel: "互补性交互",
      },
    ];
  }

  function renderFaqList() {
    els.faqList.innerHTML = faqItems()
      .map(
        (item) => `<article class="faq-item" data-faq-item="${item.id}">
          <div class="faq-question"><span>${item.id}</span><h3>${esc(item.question)}</h3></div>
          <p class="faq-answer">${esc(item.answer)}</p>
          <button class="faq-evidence-btn" type="button" data-faq-evidence="${item.id}">查看证据 · ${esc(item.targetLabel)} <span aria-hidden="true">→</span></button>
        </article>`,
      )
      .join("");
  }

  function faqFocusableElements() {
    return Array.from(
      els.faqDrawer.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
  }

  function openFaq() {
    if (state.faq.open || state.faq.navigating) return;
    state.faq.open = true;
    state.faq.returnFocus = document.activeElement;
    state.faq.openedFromGuide = state.guide.active;
    document.body.classList.add("is-faq-open");
    if (state.guide.active) els.defenseDock.inert = true;
    else setGuideBackgroundInert(true);
    renderFaqList();
    els.faqBackdrop.hidden = false;
    els.faqDrawer.hidden = false;
    requestAnimationFrame(() => els.faqDrawer.focus({ preventScroll: true }));
    announce("评委问答速查已打开");
  }

  function closeFaq({ restoreFocus = true, quiet = false } = {}) {
    if (!state.faq.open) return;
    state.faq.open = false;
    els.faqBackdrop.hidden = true;
    els.faqDrawer.hidden = true;
    document.body.classList.remove("is-faq-open");
    if (state.guide.active) els.defenseDock.inert = false;
    else setGuideBackgroundInert(false);
    if (restoreFocus && state.faq.returnFocus?.isConnected) {
      state.faq.returnFocus.focus({ preventScroll: true });
    }
    const openedFromGuide = state.faq.openedFromGuide;
    state.faq.returnFocus = null;
    state.faq.openedFromGuide = false;
    if (!quiet) {
      announce(openedFromGuide ? "已关闭问答速查，答辩导览状态保持不变" : "已关闭问答速查并恢复原页面");
    }
  }

  function navigateToFaqEvidence(itemId) {
    if (state.faq.navigating) return;
    const item = faqItems().find((row) => row.id === itemId);
    if (!item) return;
    state.faq.navigating = true;
    const openedFromGuide = state.guide.active;
    closeFaq({ restoreFocus: false, quiet: true });
    if (openedFromGuide) {
      exitDefenseMode({ restoreState: false, showToastMessage: false });
    }
    if (state.running && item.targetView !== "workbench") stopRun(false);
    if (["workbench", "lab", "model"].includes(item.targetView)) {
      state.instanceId = "3";
    }
    if (item.targetView === "lab") state.sensitivityKey = "base";
    state.view = item.targetView;
    window.scrollTo(0, 0);
    renderView();
    renderDefenseDock();
    requestAnimationFrame(() => {
      const target = document.querySelector(item.targetSelector);
      if (target) {
        target.classList.remove("is-evidence-highlight");
        void target.offsetWidth;
        target.classList.add("is-evidence-highlight");
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({
          behavior: reduceMotion ? "auto" : "smooth",
          block: "center",
        });
        setTimeout(() => target.classList.remove("is-evidence-highlight"), 2000);
      }
      announce(`已定位到${item.targetLabel}`);
      setTimeout(() => {
        state.faq.navigating = false;
      }, 220);
    });
  }

  function setView(view) {
    if (!VIEW_META[view]) return;
    if (state.guide.active) {
      const stepIndex = guideStepForView(view);
      if (stepIndex >= 0) goToGuideStep(stepIndex);
      return;
    }
    if (state.running && view !== "workbench") stopRun(false);
    state.view = view;
    window.scrollTo(0, 0);
    closeSidebar();
    renderView();
    announce(`已切换到${VIEW_META[view][1]}视图`);
  }

  function openSidebar() {
    els.sidebar.classList.add("is-open");
    els.scrim.classList.add("is-open");
  }

  function closeSidebar() {
    els.sidebar.classList.remove("is-open");
    els.scrim.classList.remove("is-open");
  }

  function showToast(message, icon = "✓") {
    const node = document.createElement("div");
    node.className = "toast";
    node.innerHTML = `<span class="toast-icon">${esc(icon)}</span><span>${esc(message)}</span>`;
    els.toastRegion.appendChild(node);
    setTimeout(() => {
      node.classList.add("is-leaving");
      setTimeout(() => node.remove(), 220);
    }, 2800);
  }

  function announce(message) {
    if (!els.liveStatus) return;
    els.liveStatus.textContent = "";
    setTimeout(() => {
      els.liveStatus.textContent = message;
    }, 20);
  }

  function renderInstanceSwitch() {
    els.instanceSwitch.innerHTML = DATA.instances
      .map(
        (item) =>
          `<button class="instance-pill ${item.id === state.instanceId ? "is-active" : ""}" data-instance="${item.id}" aria-pressed="${item.id === state.instanceId}">算例 ${item.id}</button>`,
      )
      .join("");
  }

  function updateShell() {
    const [eyebrow, title] = VIEW_META[state.view];
    els.eyebrow.textContent = eyebrow;
    els.pageTitle.textContent = title;
    document.querySelectorAll(".nav-item").forEach((button) => {
      const active = button.dataset.view === state.view;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-current", active ? "page" : "false");
    });
    document.body.dataset.currentView = state.view;
    renderInstanceSwitch();
  }

  function decisionRibbonMarkup() {
    const item = getInstance();
    const metrics = item.metrics;
    const topEdge = item.compressedEdges[0];
    const affectedFlows = topEdge
      ? item.flows.filter((flow) => flow.path.some((edge) => String(edge.eid) === String(topEdge.eid)))
      : [];
    const affectedVolume = affectedFlows.reduce((sum, flow) => sum + Number(flow.volume), 0);
    const saturated = item.hubCapacity.filter((row) => Number(row.count) >= Number(DATA.params.K));
    const viewAction = {
      overview: ["workbench", "查看求解计划"],
      workbench: ["network", "查看路径回放"],
      network: ["plan", "查看执行计划"],
      plan: ["stress", "测试方案稳健性"],
      stress: ["lab", "测试参数取舍"],
      lab: ["compare", "查看方案增益"],
      compare: ["model", "核对证据边界"],
      model: ["overview", "回到总览"],
    }[state.view];
    const viewSignal = {
      overview: "四算例结果已具备执行口径",
      workbench: `${fmt(metrics.attained)} 条流向已形成可执行压缩计划`,
      network: `当前路径包含 ${getSelectedFlow(item)?.path.length || 0} 段班次衔接`,
      plan: "压缩方案已展开为枢纽工单与生效窗口",
      stress: "固定路径口径的压力估计，供稳健性参考",
      lab: "参数实验已转成容量与线路惩罚取舍",
      compare: "M6 的增益来自候选路径选择空间",
      model: "所有结论都绑定到可复核证据",
    }[state.view];
    return `
      <section class="decision-ribbon" aria-label="当前运营决策摘要">
        <div class="decision-ribbon-main">
          <div class="decision-ribbon-kicker"><span class="decision-pulse"></span>OPERATING DECISION LAYER</div>
          <strong>${esc(viewSignal)}</strong>
          <span>${esc(item.name)} · ${fmt(metrics.volume)} 单位货量 · F₁=${fmt(metrics.f1)}</span>
        </div>
        <div class="decision-ribbon-metrics">
          <div><span>优先压缩边</span><strong>${topEdge ? `#${esc(topEdge.eid)}` : "—"}</strong><small>${topEdge ? `${esc(topEdge.from)} → ${esc(topEdge.to)} · ${fmt(topEdge.compression)} 分钟` : "暂无"}</small></div>
          <div><span>直接受益货量</span><strong>${fmt(affectedVolume)}</strong><small>${fmt(affectedFlows.length)} 条恢复流向</small></div>
          <div><span>容量风险</span><strong>${fmt(saturated.length)}</strong><small>个枢纽达到 K=${fmt(DATA.params.K)}</small></div>
        </div>
        <button class="decision-ribbon-action btn btn-secondary btn-compact" data-ribbon-go="${viewAction[0]}">${viewAction[1]} →</button>
      </section>`;
  }

  function renderView() {
    if (networkExplorer) {
      networkExplorer.destroy();
      networkExplorer = null;
    }
    updateShell();
    const renderer = {
      overview: overviewMarkup,
      workbench: workbenchMarkup,
      network: networkMarkup,
      plan: planMarkup,
      stress: stressMarkup,
      lab: labMarkup,
      compare: compareMarkup,
      model: modelMarkup,
    }[state.view];
    els.root.innerHTML = `<div class="page-enter">${decisionRibbonMarkup()}${renderer()}</div>`;
    bindView();
  }

  function overviewMarkup() {
    const total = DATA.totals;
    const cases = DATA.instances;
    const reachableFlows = cases.reduce((sum, item) => sum + Number(item.metrics.reachableFlows), 0);
    const f1Gain = total.f1 - total.baselineF1;
    const f1Pct = (f1Gain / total.baselineF1) * 100;
    const edgeSaving = total.baselineEdges - total.compressedEdges;
    const edgePct = (edgeSaving / total.baselineEdges) * 100;
    const minuteSaving = total.baselineF2 - total.f2;
    const minutePct = (minuteSaving / total.baselineF2) * 100;
    const baselineFlows = cases.reduce(
      (sum, item) => sum + Number(item.baseline.attained),
      0,
    );
    const flowGain = total.attained - baselineFlows;
    const runTimes = cases.map((item) => Number(item.metrics.wallSeconds));
    const fastestRun = Math.min(...runTimes);
    const slowestRun = Math.max(...runTimes);
    const slowestUtilization =
      (slowestRun / DATA.evidence.timeLimitSeconds) * 100;

    const metricCards = [
      ["恢复流向", total.attained, "条", "全压满松弛可恢复流向的 " + fmt((total.attained / reachableFlows) * 100, 2) + "%", "↗", "var(--red)", "var(--red-soft)"],
      ["恢复货量", total.volume, "单位", "占松弛可恢复货量 " + fmt(total.coverage, 2) + "%", "▦", "var(--teal)", "var(--green-soft)"],
      ["第一目标 F₁", total.f1, "分", "较 H 方案 +" + fmt(f1Gain) + "（+" + fmt(f1Pct, 2) + "%）", "◎", "var(--orange)", "var(--orange-soft)"],
      ["压缩线路", total.compressedEdges, "条", "较 H 方案少 " + fmt(edgeSaving) + " 条（-" + fmt(edgePct, 2) + "%）", "⇄", "var(--blue)", "var(--blue-soft)"],
      ["总压缩分钟 F₂", total.f2, "分钟", "较 H 方案少 " + fmt(minuteSaving) + " 分钟（-" + fmt(minutePct, 2) + "%）", "◷", "var(--teal)", "var(--green-soft)"],
    ];

    return `
      <section class="hero">
        <div class="hero-copy">
          <div class="hero-kicker">顺丰杯 · 赛题 2.1 · 交互原型</div>
          <h2>把有限压缩，用在<br><em>能多恢复货量</em>的线路上</h2>
          <p>面向“时刻固定、到达可压、每枢纽最多 6 条到达边”的快递班次网络，把路径衔接转成逐边压缩阈值，再用共享线路与两阶段整数规划协调时效恢复和干预负担。</p>
          <div class="hero-actions">
            <button class="btn btn-primary" data-go="workbench">进入方案工作台 <span>→</span></button>
            <button class="btn btn-ghost" data-go="network">查看真实恢复路径</button>
          </div>
        </div>
        <div class="hero-visual" aria-label="松弛可恢复货量覆盖率 ${fmt(total.coverage, 2)}%">
          <div class="coverage-orbit" style="--coverage:${fmt(total.coverage, 2)}%">
            <div class="coverage-value">
              <strong>${fmt(total.coverage, 2)}%</strong>
              <span>松弛可恢复货量覆盖率</span>
            </div>
            <div class="orbit-chip orbit-chip-1">M6 · 候选多样路径</div>
            <div class="orbit-chip orbit-chip-2">${fmt(total.attained)} 条流向已恢复</div>
          </div>
        </div>
      </section>

      <section class="metrics-grid" id="overviewMetrics" aria-label="四个正式算例合计指标">
        ${metricCards
          .map(
            (item) => `
            <article class="metric-card" style="--metric-color:${item[5]};--metric-tint:${item[6]}">
              <div class="metric-label"><span class="metric-icon">${item[4]}</span>${item[0]}</div>
              <div class="metric-value">${fmt(item[1])}<small>${item[2]}</small></div>
              <div class="metric-foot"><b>↑</b> ${item[3]}</div>
            </article>`,
          )
          .join("")}
      </section>

      <section class="dashboard-grid">
        <article class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">FORMAL CASES</div>
              <h3>四个正式算例</h3>
              <p>点击任一算例，直接进入对应求解与线路计划。</p>
            </div>
            <span class="chip chip-green">8/8 结果文件复现一致</span>
          </div>
          <div class="case-grid">
            ${cases
              .map(
                (item) => `
                <article class="case-tile ${item.id === state.instanceId ? "is-active" : ""}" data-case-open="${item.id}" tabindex="0" role="button" aria-label="打开${esc(item.name)}">
                  <div class="case-tile-top"><span class="case-number">CASE 0${item.id}</span><span class="mini-pass">✓ 官方复算</span></div>
                  <h4>${item.data.hubs} 枢纽 · ${fmt(item.data.edges)} 班次</h4>
                  <div class="case-stats">
                    <div class="case-stat"><strong>${item.metrics.attained}</strong><span>恢复流向</span></div>
                    <div class="case-stat"><strong>${fmt(item.metrics.f1)}</strong><span>F₁</span></div>
                    <div class="case-stat"><strong>${fmt(item.metrics.compressedEdges)}</strong><span>压缩线路</span></div>
                  </div>
                </article>`,
              )
              .join("")}
          </div>
        </article>

        <aside class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">WHY IT WORKS</div>
              <h3>三条业务结论</h3>
              <p>从结果倒推模型真正带来的能力。</p>
            </div>
          </div>
          <div class="insight-stack">
            <div class="insight-card primary">
              <strong>+${fmt(f1Gain)}</strong>
              <span>M6 相对同种子 H 启发式增加的第一目标值；多恢复 ${fmt(flowGain)} 条流向，同时减少 ${fmt(edgeSaving)} 条压缩线路。</span>
            </div>
            <div class="insight-card">
              <strong>${fmt(total.f2)} 分钟</strong>
              <span>在固定第一目标后执行第二阶段，使每条线路只压到所有受益路径所需的最大值。</span>
            </div>
            <div class="insight-card">
              <strong>${fmt(fastestRun, 2)}–${fmt(slowestRun, 2)} 秒</strong>
              <span>四个算例单次完整运行区间；最慢观测仅占 ${fmt(DATA.evidence.timeLimitSeconds)} 秒时限的 ${fmt(slowestUtilization, 2)}%。</span>
            </div>
          </div>
          <div class="formula-strip" style="margin-top:12px">
            <b>F₁</b> = 货量 × α <span class="formula-dot">−</span> 激活线路数 × β
            <span class="formula-dot">·</span>
            <b>F₂</b> = Σ 压缩分钟
          </div>
        </aside>
      </section>

      <section class="card card-pad audit-strip" id="inputAudit">
        <div class="card-header">
          <div>
            <div class="section-label">INPUT AUDIT</div>
            <h3>正式输入规模与数据审计</h3>
            <p>四个正式算例的原始班次和流向在复现前完成字段、编号与时刻检查。</p>
          </div>
          <span class="chip chip-green">${DATA.audit.invalidTemporalEdges + DATA.audit.duplicateEdgeIds + DATA.audit.duplicateCommodityIds === 0 ? "审计通过" : "需要复核"}</span>
        </div>
        <div class="audit-grid">
          <div><strong>${fmt(DATA.audit.edges)}</strong><span>班次记录</span></div>
          <div><strong>${fmt(DATA.audit.commodities)}</strong><span>城市流向</span></div>
          <div><strong>${fmt(DATA.audit.unattained)}</strong><span>现状未达标流向</span></div>
          <div><strong>${fmt(DATA.audit.unattainedVolume)}</strong><span>未达标货量</span></div>
          <div><strong>${fmt(DATA.evidence.boundaryMetrics.recoveredRatio, 2)}%</strong><span>占未达标货量恢复比例</span></div>
          <div><strong>${fmt(DATA.evidence.boundaryMetrics.conservativeF1Gap, 2)}%</strong><span>保守 F₁ 差距界</span></div>
        </div>
        <div class="audit-checks">
          <span>重复线路编号 ${fmt(DATA.audit.duplicateEdgeIds)}</span>
          <span>重复流向编号 ${fmt(DATA.audit.duplicateCommodityIds)}</span>
          <span>非法时刻记录 ${fmt(DATA.audit.invalidTemporalEdges)}</span>
          <span>现状到达差异 ${fmt(DATA.audit.baselineArrivalMismatches)}</span>
        </div>
      </section>

      ${structureMarkup()}

      <section class="card card-pad materials-panel" id="materialsPanel">
        <div class="card-header">
          <div>
            <div class="section-label">MATERIALS</div>
            <h3>论文、模型与复现材料</h3>
            <p>打开同一材料包中的原始说明、源代码和独立核验文档。</p>
          </div>
        </div>
        <div class="material-links">
          <a class="btn btn-secondary" href="${esc(DATA.materials.paper)}" target="_blank" rel="noopener">论文 PDF</a>
          <a class="btn btn-secondary" href="${esc(DATA.materials.model)}" target="_blank" rel="noopener">数学模型说明</a>
          <a class="btn btn-secondary" href="${esc(DATA.materials.reproduction)}" target="_blank" rel="noopener">复现说明</a>
          <a class="btn btn-secondary" href="${esc(DATA.materials.sourceReadme)}" target="_blank" rel="noopener">源代码 README</a>
          <a class="btn btn-secondary" href="${esc(DATA.materials.sourceMain)}" target="_blank" rel="noopener">main.py</a>
          <a class="btn btn-secondary" href="${esc(DATA.materials.verification)}" target="_blank" rel="noopener">核验说明</a>
        </div>
      </section>
    `;
  }

  function workbenchMarkup() {
    const item = getInstance();
    const metrics = item.metrics;
    const baseline = item.baseline;
    const solver = item.solver;
    const pipelineSteps = [
      ["读入并复算", `${fmt(item.data.edges)} 班次`],
      ["全压满筛选", `${fmt(metrics.reachableFlows)} 条可恢复`],
      ["生成候选池", `${fmt(solver.paths)} 条路径`],
      ["两阶段优化", `MIP 间隙 ${solver.primaryGap}`],
      ["官方路由重放", "0 错误 · 0 警告"],
    ];
    const hubRows = item.hubCapacity.slice(0, 8);
    const f1Gain = Number(metrics.f1) - Number(baseline.f1);
    const edgeDelta = Number(metrics.compressedEdges) - Number(baseline.compressedEdges);
    const edgeDeltaText =
      edgeDelta === 0
        ? "与 H 持平"
        : `较 H ${edgeDelta < 0 ? "-" : "+"}${fmt(Math.abs(edgeDelta))} 条`;
    const topEdge = item.compressedEdges[0];
    const affectedFlows = topEdge
      ? item.flows.filter((flow) => flow.path.some((edge) => String(edge.eid) === String(topEdge.eid)))
      : [];
    const affectedVolume = affectedFlows.reduce((sum, flow) => sum + Number(flow.volume), 0);

    return `
      <div class="page-intro">
        <div>
          <h2>从一张时刻表，到一份可执行的压缩计划</h2>
          <p>每一步都保留输入、候选路径、求解状态和官方重放结果；页面数据固定来自已归档的真实算例，求解动画用于讲述过程。</p>
        </div>
        <div class="intro-chips">
          <span class="chip chip-red">当前：${esc(item.name)}</span>
          <span class="chip">随机种子 ${DATA.meta.seed}</span>
          <span class="chip chip-orange" id="archiveBoundaryChip">归档流程动画 · 不在浏览器内重算</span>
        </div>
      </div>

      <section class="workbench-top">
        <article class="card instance-hero">
          <span class="chip">${esc(item.name)} · 时空班次网络</span>
          <h3>${fmt(item.data.edges)} 条班次，其中 ${fmt(item.data.unattained)} 条流向待恢复</h3>
          <p>压缩只提前到达时刻，截单时刻保持不变；同一压缩线路对所有流向共享生效，且每个枢纽最多激活 ${DATA.params.K} 条压缩到达边。</p>
          <div class="instance-facts">
            <div class="instance-fact"><strong>${fmt(item.data.hubs)}</strong><span>枢纽数</span></div>
            <div class="instance-fact"><strong>${fmt(item.data.commodities)}</strong><span>城市流向</span></div>
            <div class="instance-fact"><strong>${fmt(item.data.unattainedVolume)}</strong><span>未达标货量</span></div>
            <div class="instance-fact"><strong>${fmt(item.data.compressibleEdges)}</strong><span>有效可压边</span></div>
          </div>
        </article>

        <article class="card run-card">
          <div>
            <div class="run-status">
              <span class="run-status-icon" data-run-icon>${state.running ? "…" : "✓"}</span>
              <span data-run-status>${state.running ? `正在执行第 ${Math.min(state.runProgress + 1, 5)} 步` : "当前算例已完成官方复算"}</span>
            </div>
            <p data-run-description>${state.running ? "正在演示路径筛选、两阶段优化与路由重放流程。" : `完整运行 ${fmt(metrics.wallSeconds, 2)} 秒，结果与论文归档一致。`}</p>
          </div>
          <button class="btn btn-primary" data-run-demo ${state.running ? "disabled" : ""}>
            <span class="btn-spark">✦</span><span data-run-button-label>${state.running ? "演示进行中" : "重新演示求解过程"}</span>
          </button>
          <div class="run-meta">
            <div><strong>${solver.paths}</strong><span>候选路径</span></div>
            <div><strong>${solver.candidateEdges}</strong><span>候选可压边</span></div>
            <div><strong>${solver.variables}</strong><span>模型变量</span></div>
            <div><strong>${solver.constraints}</strong><span>约束数量</span></div>
          </div>
        </article>
      </section>

      <section class="decision-brief-grid" aria-label="当前算例运营重点">
        <article class="card decision-brief-card accent-red">
          <span class="decision-brief-index">01 · 立即执行</span>
          <h3>优先处理 #${topEdge ? esc(topEdge.eid) : "—"}</h3>
          <p>${topEdge ? `${esc(topEdge.from)} → ${esc(topEdge.to)}，压缩 ${fmt(topEdge.compression)} 分钟。` : "当前算例暂无压缩线路。"}</p>
          <strong>${fmt(affectedVolume)} <small>单位货量直接受益</small></strong>
        </article>
        <article class="card decision-brief-card accent-teal">
          <span class="decision-brief-index">02 · 组织约束</span>
          <h3>${fmt(item.metrics.saturatedHubs)} 个枢纽处于满载</h3>
          <p>这些枢纽是新增恢复流向的主要瓶颈，扩容前应先看替代班次组合。</p>
          <strong>K=${fmt(DATA.params.K)} <small>到达线路上限</small></strong>
        </article>
        <article class="card decision-brief-card accent-orange">
          <span class="decision-brief-index">03 · 结果校验</span>
          <h3>官方重放已通过</h3>
          <p>路径、到达时刻、压缩上限和 improved 填报均与归档口径一致。</p>
          <strong>${fmt(metrics.attained)} <small>条新达标流向</small></strong>
        </article>
      </section>

      <section class="card pipeline-card">
        <div class="pipeline" aria-label="求解流程">
          ${pipelineSteps
            .map((step, index) => {
              const done = index < state.runProgress;
              const running = state.running && index === state.runProgress;
              return `<div class="pipeline-step ${done ? "is-done" : ""} ${running ? "is-running" : ""}">
                <div class="pipeline-index">${done ? "✓" : index + 1}</div>
                <strong>${step[0]}</strong><small>${step[1]}</small>
              </div>`;
            })
            .join("")}
        </div>
        <div class="result-grid" id="workbenchResultGrid">
          <div class="result-box"><span>第一目标 F₁</span><strong>${fmt(metrics.f1)}</strong><small>较 H +${fmt(f1Gain)}</small></div>
          <div class="result-box"><span>总压缩分钟 F₂</span><strong>${fmt(metrics.f2)}</strong><small>${fmt(baseline.f2 - metrics.f2)} 分钟节约</small></div>
          <div class="result-box"><span>新达标流向 / 货量</span><strong>${fmt(metrics.attained)} / ${fmt(metrics.volume)}</strong><small>覆盖可恢复货量 ${fmt(metrics.coverage, 2)}%</small></div>
          <div class="result-box"><span>压缩线路</span><strong>${fmt(metrics.compressedEdges)}</strong><small>${edgeDeltaText}</small></div>
        </div>
      </section>

      <section class="workbench-bottom">
        <article class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">TWO-STAGE MODEL</div>
              <h3>两阶段目标与官方复算</h3>
              <p>先最大化净收益，再固定第一目标压缩分钟；有限候选池模型求解状态与网络级重放分开报告。</p>
            </div>
            <span class="chip chip-green">两阶段均为 Optimal</span>
          </div>
          <div class="stage-grid">
            <div class="stage-card" style="--stage-color:var(--red)">
              <span class="stage-tag">STAGE 01</span>
              <h4>最大化显式净收益 W</h4>
              <p>在候选路径中共享压缩线路，按“恢复货量 − β × 激活线路”选择组合。</p>
              <div class="stage-metric">W* = ${fmt(metrics.f1)} · Gap ${fmt(solver.primaryGap)}</div>
            </div>
            <div class="stage-card" style="--stage-color:var(--teal)">
              <span class="stage-tag">STAGE 02</span>
              <h4>最小化压缩分钟 F₂</h4>
              <p>保持 W ≥ W*，逐边取被选路径需求的最大值，删除冗余压缩。</p>
              <div class="stage-metric">F₂ = ${fmt(metrics.f2)} 分钟</div>
            </div>
            <div class="stage-card" style="--stage-color:var(--orange)">
              <span class="stage-tag">OFFICIAL REPLAY</span>
              <h4>官方最早到达网络重放</h4>
              <p>重算全部流向、路径与到达时刻，自动复核容量、上限和填报完整性。</p>
              <div class="stage-metric">${fmt(metrics.attained)} 条 · 0 错误 · 0 警告</div>
            </div>
          </div>
          <div class="formula-strip" style="margin-top:14px">
            <b>${fmt(metrics.volume)}</b> − ${DATA.params.beta} × <b>${fmt(metrics.compressedEdges)}</b> = <b>${fmt(metrics.f1)}</b>
            <span class="formula-dot">·</span>
            F₁ 可独立核算为 α 加权恢复货量减线路成本
          </div>
          <details class="method-details" id="methodDetails" style="margin-top:14px">
            <summary>查看候选池与求解参数</summary>
            <div class="method-detail-grid">
              <div><span>随机种子</span><strong>${fmt(solver.seed)}</strong></div>
              <div><span>反向标签权重组</span><strong>${fmt(solver.variants)} 组</strong></div>
              <div><span>每枢纽标签上限</span><strong>${fmt(solver.labelCap)}</strong></div>
              <div><span>候选池显式 F₁</span><strong>${fmt(solver.poolF1)}</strong></div>
              <div><span>候选池上界 F₁</span><strong>${fmt(solver.poolUpperF1)}</strong></div>
              <div><span>第一阶段状态</span><strong>${esc(solver.primaryMessage || "Optimal")}</strong></div>
            </div>
            <p class="method-detail-note">候选池由现状路径、全压满路径、初解 H 和反向时间可行标签合并去重生成。页面只重放归档状态，浏览器不执行求解。</p>
          </details>
        </article>

        <article class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">HUB CAPACITY</div>
              <h3>压缩任务枢纽分布</h3>
              <p>按到达枢纽统计，上限 K = ${DATA.params.K}，当前 ${metrics.saturatedHubs} 个枢纽满载。</p>
            </div>
          </div>
          <div class="hub-list">
            ${hubRows
              .map(
                (row) => `
                <div class="hub-row ${row.count >= DATA.params.K ? "is-saturated" : ""}">
                  <span class="hub-name">${esc(row.hub)}</span>
                  <span class="hub-bar"><span style="width:${(row.count / DATA.params.K) * 100}%"></span></span>
                  <span class="hub-count">${row.count}/${DATA.params.K}</span>
                </div>`,
              )
              .join("")}
          </div>
          <div class="capacity-note"><b>运营提示：</b>满载枢纽可能限制其他可恢复流向。新增组织名额时，应优先评估这些枢纽替代班次的边际收益。</div>
        </article>
      </section>
    `;
  }

  function networkMarkup() {
    const item = getInstance();
    const flow = getSelectedFlow(item);
    if (flow) state.flowId = flow.qid;
    return `
      <div class="page-intro">
        <div>
          <h2>沿着真实班次，看货物如何重新赶上时效</h2>
          <p>选择流向后自动回放运输过程。拖动时间轴查看等班与衔接，点击线路或右侧路径段可定位到对应班次。</p>
        </div>
        <div class="intro-chips">
          <span class="chip chip-red">${esc(item.name)}</span>
          <span class="chip">${item.flows.length} 条恢复流向</span>
          <span class="chip">${item.compressedEdges.length} 条压缩边</span>
        </div>
      </div>

      <section class="network-grid">
        <div>
          <article class="card map-card">
            <div class="map-toolbar">
              <div class="layer-switches" aria-label="网络图层">
                <label class="layer-toggle"><input type="checkbox" data-layer="flows" ${state.layers.flows ? "checked" : ""}>恢复路径</label>
                <label class="layer-toggle"><input type="checkbox" data-layer="compressed" ${state.layers.compressed ? "checked" : ""}>压缩线路</label>
                <label class="layer-toggle"><input type="checkbox" data-layer="hubs" ${state.layers.hubs ? "checked" : ""}>枢纽节点</label>
              </div>
              <div class="map-legend">
                <span class="legend-item"><i class="legend-line"></i>选中路径</span>
                <span class="legend-item"><i class="legend-line red"></i>压缩段</span>
                <span class="legend-item"><i class="legend-dot"></i>起终点</span>
              </div>
            </div>
            <div class="network-map-wrap">
              <div id="networkMap"></div>
              
            </div>
          </article>

          <article class="card card-pad flow-browser">
            <div class="card-header">
              <div>
                <div class="section-label">RECOVERED FLOWS</div>
                <h3>恢复流向清单</h3>
                <p>按货量排序，可搜索流向、线路或沿途枢纽。</p>
              </div>
              <div class="flow-filter">
                <input class="text-input" data-flow-search type="search" placeholder="搜索流向 / 线路 / 枢纽" aria-label="搜索流向或枢纽">
              </div>
            </div>
            <div class="flow-list" id="flowList">
              ${flowRowsMarkup(item)}
            </div>
          </article>
        </div>

        <aside class="card card-pad path-inspector" id="pathInspector">
          ${pathInspectorMarkup(flow, item)}
        </aside>
      </section>

      <section class="card card-pad" style="margin-top:16px">
        <div class="card-header">
          <div>
            <div class="section-label">COMPRESSION COMMANDS</div>
            <h3>线路压缩指令明细</h3>
            <p>${state.showAllCompressed ? `正在展示全部 ${item.compressedEdges.length} 条记录` : `按压缩分钟从高到低展示前 12 条，共 ${item.compressedEdges.length} 条记录`}</p>
          </div>
          <div class="card-header-actions">
            <button class="btn btn-secondary btn-compact" type="button" data-toggle-compressed>${state.showAllCompressed ? "收起列表" : "查看全部线路"}</button>
            <span class="chip chip-green">全部满足上限与 K=${DATA.params.K} 容量</span>
          </div>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>线路 ID</th><th>运输区间</th><th>截单</th><th>原到达</th><th>压缩分钟</th><th>压缩后到达</th><th>到达枢纽</th></tr></thead>
            <tbody>
              ${item.compressedEdges
                .slice(0, state.showAllCompressed ? item.compressedEdges.length : 12)
                .map(
                  (edge) => `<tr>
                    <td><b>#${esc(edge.eid)}</b></td>
                    <td>${esc(edge.from)} → ${esc(edge.to)}</td>
                    <td>${fmt(edge.cutoff)}</td>
                    <td>${fmt(edge.arrival)}</td>
                    <td style="color:var(--red);font-weight:800">−${fmt(edge.compression)}</td>
                    <td>${fmt(edge.compressedArrival)}</td>
                    <td>${esc(edge.to)}</td>
                  </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function flowRowsMarkup(item) {
    const selected = getSelectedFlow(item);
    return item.flows
      .map((flow) => {
        const search = `${flow.qid} ${flow.origin} ${flow.dest} ${flow.pathIds.join(" ")} ${flow.path.map((edge) => `${edge.from} ${edge.to}`).join(" ")}`.toLowerCase();
        return `<button class="flow-row ${selected && flow.qid === selected.qid ? "is-active" : ""}" data-flow-id="${flow.qid}" data-search="${esc(search)}">
          <span class="flow-id">#${flow.qid}</span>
          <span class="flow-route"><strong>${esc(flow.origin)} → ${esc(flow.dest)}</strong><span>到达 ${fmt(flow.arrival)} / 目标 ${fmt(flow.target)} · ${flow.path.length} 段</span></span>
          <span class="flow-volume"><strong>${fmt(flow.volume)}</strong><span>提前 ${fmt(flow.saved)} 分</span></span>
        </button>`;
      })
      .join("");
  }

  function pathInspectorMarkup(flow, item) {
    if (!flow) {
      return `<div class="path-empty">当前算例没有可展示的恢复流向。</div>`;
    }
    return `
      <div class="path-hero">
        <div class="path-kicker">FLOW #${flow.qid} · ${esc(item.name)}</div>
        <h3>流向 ${flow.qid} 已恢复</h3>
        <div class="path-od">${esc(flow.origin)} → ${esc(flow.dest)}</div>
        <div class="path-kpis">
          <div class="path-kpi"><strong>${fmt(flow.volume)}</strong><span>受益货量</span></div>
          <div class="path-kpi"><strong>${fmt(flow.arrival)}</strong><span>最早到达</span></div>
          <div class="path-kpi"><strong>−${fmt(flow.saved)}</strong><span>较现状提前</span></div>
        </div>
      </div>
      <div class="path-timeline">
        <div class="section-label">EDGE-BY-EDGE TRACE</div>
        ${flow.path
          .map(
            (edge, index) => `
            <div class="timeline-item ${edge.compression > 0 ? "is-compressed" : ""}" data-path-step="${index}" role="button" tabindex="0" aria-label="定位第 ${index + 1} 段线路 ${esc(edge.eid)}">
              <div class="timeline-marker">${index + 1}</div>
              <div class="timeline-content">
                <div class="timeline-title">
                  <span class="timeline-edge">${esc(edge.from)} → ${esc(edge.to)}</span>
                  <span>#${esc(edge.eid)}</span>
                </div>
                <div class="timeline-time">截单 ${fmt(edge.cutoff)} · 原到达 ${fmt(edge.arrival)}${edge.compression > 0 ? ` → 压缩后 ${fmt(edge.compressedArrival)}` : " · 无需压缩"}</div>
                ${edge.compression > 0 ? `<div class="timeline-saving">压缩 ${fmt(edge.compression)} 分钟 · 上限 ${fmt(edge.maxCompression)}</div>` : ""}
                <div class="timeline-connection">${index < flow.path.length - 1 ? `下一班截单 ${fmt(flow.path[index + 1].cutoff)} · 衔接余量 ${fmt(flow.path[index + 1].cutoff - edge.compressedArrival)} 分钟` : `目标到达 ${fmt(flow.target)} · 提前 ${fmt(flow.target - edge.compressedArrival)} 分钟`}</div>
              </div>
            </div>`,
          )
          .join("")}
      </div>
      <div class="formula-strip">
        现状到达 ${fmt(flow.current)} <span class="formula-dot">→</span> 目标 ${fmt(flow.target)} <span class="formula-dot">→</span> <b>新到达 ${fmt(flow.arrival)}</b>
      </div>
    `;
  }

  function drawNetworkMap() {
    const host = document.getElementById("networkMap");
    if (!host) return;
    if (networkExplorer) networkExplorer.destroy();
    const instance = getInstance();
    networkExplorer = window.createNetworkExplorer({
      host,
      instance,
      flow: getSelectedFlow(instance),
      layers: state.layers,
      autoplay: true,
      onStep(index) {
        document.querySelectorAll("[data-path-step]").forEach((node) => {
          const active = Number(node.dataset.pathStep) === index;
          node.classList.toggle("is-active-step", active);
          node.setAttribute("aria-current", active ? "step" : "false");
        });
      },
    });
  }

  function minuteClock(minutes) {
    const value = Math.round(Number(minutes));
    const day = Math.floor(value / 1440);
    const hour = Math.floor((value % 1440) / 60);
    const minute = value % 60;
    return `D${day} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }

  function computeStressModel(item) {
    const flows = item.flows.map((flow) => {
      const segments = flow.path.map((edge, index) => {
        const limit = index < flow.path.length - 1 ? flow.path[index + 1].cutoff : flow.target;
        const slack = Number(limit) - Number(edge.compressedArrival);
        const headroom =
          Number(edge.compression) > 0 ? Math.max(0, Number(edge.maxCompression) - Number(edge.compression)) : 0;
        return { edge, slack, headroom, reserve: slack + headroom, reserveAny: slack + Math.max(0, Number(edge.maxCompression)) };
      });
      let reserve = Number.POSITIVE_INFINITY;
      let reserveAny = Number.POSITIVE_INFINITY;
      let fragile = segments[0];
      segments.forEach((seg) => {
        if (seg.reserve < reserve) {
          reserve = seg.reserve;
          fragile = seg;
        }
        reserveAny = Math.min(reserveAny, seg.reserveAny);
      });
      return { flow, segments, reserve, reserveAny, fragile };
    });
    const edges = item.compressedEdges.map((edge) => {
      let impactFlows = 0;
      let impactVolume = 0;
      let edgeReserve = Number.POSITIVE_INFINITY;
      flows.forEach((row) => {
        row.segments.forEach((seg) => {
          if (String(seg.edge.eid) !== String(edge.eid)) return;
          edgeReserve = Math.min(edgeReserve, seg.reserve);
          if (Number(seg.edge.compression) > seg.slack) {
            impactFlows += 1;
            impactVolume += Number(row.flow.volume);
          }
        });
      });
      return { ...edge, edgeReserve, impactFlows, impactVolume };
    });
    return { flows, edges };
  }

  let stressModel = null;

  function stressBrokenRows(model, mode, value, edgeId) {
    return model.flows.map((row) => {
      if (mode === "delay") {
        const broken = value > row.reserve;
        return {
          ...row,
          broken,
          reason: broken
            ? `最弱段 #${row.fragile.edge.eid} 储备吸收 ${fmt(row.fragile.reserve)} 分钟，小于压力 ${fmt(value)} 分钟`
            : `储备吸收 ${fmt(row.reserve)} 分钟，可覆盖当前压力`,
        };
      }
      const seg = row.segments.find((item) => String(item.edge.eid) === String(edgeId));
      const broken = Boolean(seg) && Number(seg.edge.compression) > seg.slack;
      return {
        ...row,
        broken,
        reason: broken
          ? `依赖 #${edgeId} 压缩 ${fmt(seg.edge.compression)} 分钟，衔接余量仅 ${fmt(seg.slack)} 分钟`
          : "不依赖该线路的压缩量",
      };
    });
  }

  function stressMarkup() {
    const item = getInstance();
    stressModel = computeStressModel(item);
    const buckets = [
      { label: "0—5 分钟", test: (reserve) => reserve < 5 },
      { label: "5—15 分钟", test: (reserve) => reserve >= 5 && reserve < 15 },
      { label: "15—30 分钟", test: (reserve) => reserve >= 15 && reserve < 30 },
      { label: "30—60 分钟", test: (reserve) => reserve >= 30 && reserve < 60 },
      { label: "60 分钟以上", test: (reserve) => reserve >= 60 },
    ];
    const bucketCounts = buckets.map((bucket) => stressModel.flows.filter((row) => bucket.test(row.reserve)).length);
    const maxBucket = Math.max(1, ...bucketCounts);
    const criticalEdges = stressModel.edges.slice().sort((a, b) => b.impactVolume - a.impactVolume || a.edgeReserve - b.edgeReserve);
    if (!state.stress.edgeId && criticalEdges.length) state.stress.edgeId = String(criticalEdges[0].eid);
    const fragileEdges = criticalEdges.slice(0, 8);
    const mode = state.stress.mode;
    return `
      <div class="page-intro">
        <div>
          <h2>如果当天出现延误或某条线路压缩失效，方案还站得住吗？</h2>
          <p>储备吸收 = 衔接余量 + 同一线路就地再加压的空间，不新增激活线路，因此不占用枢纽名额。官方最早到达重路由仍可能救回部分流向，这里是保守下界。</p>
        </div>
        <div class="intro-chips">
          <span class="chip chip-red">${esc(item.name)}</span>
          <span class="chip">${fmt(item.flows.length)} 条恢复流向</span>
          <span class="chip chip-orange">固定路径口径 · 保守估计</span>
        </div>
      </div>

      <section class="card card-pad stress-console">
        <div class="stress-console-head">
          <div>
            <div class="section-label">STRESS CONSOLE</div>
            <h3>选择压力模式并调整强度</h3>
            <p>均匀延误考察全网班次一起晚点时，储备压缩还能吸收多少分钟；单线失效考察某条压缩线路完全失去压缩量时的影响面。</p>
          </div>
          <div class="stress-mode-switch" role="group" aria-label="压力模式">
            <button class="btn btn-compact ${mode === "delay" ? "btn-primary" : "btn-secondary"}" data-stress-mode="delay">均匀延误</button>
            <button class="btn btn-compact ${mode === "edge" ? "btn-primary" : "btn-secondary"}" data-stress-mode="edge">单线失效</button>
          </div>
        </div>
        ${
          mode === "delay"
            ? `<label class="stress-slider">
          <span>全网均匀延误</span>
          <input data-stress-range type="range" min="0" max="60" step="1" value="${state.stress.value}" aria-label="均匀延误分钟">
          <output data-stress-readout></output>
        </label>`
            : `<label class="stress-slider">
          <span>失效线路</span>
          <select class="select-input" data-stress-edge aria-label="选择失效线路">
            ${criticalEdges
              .slice(0, 12)
              .map(
                (edge) => `<option value="${esc(edge.eid)}" ${String(edge.eid) === String(state.stress.edgeId) ? "selected" : ""}>#${esc(edge.eid)} · ${esc(edge.from)} → ${esc(edge.to)} · 影响 ${fmt(edge.impactVolume)} 货量</option>`,
              )
              .join("")}
          </select>
          <output data-stress-readout></output>
        </label>`
        }
        <div class="stress-outputs" id="stressOutputs"></div>
        <div class="stress-hist" aria-label="恢复流向储备吸收分钟分布">
          ${buckets
            .map(
              (bucket, index) => `
            <div class="stress-hist-col">
              <i style="height:${(bucketCounts[index] / maxBucket) * 100}%"></i>
              <strong>${bucketCounts[index]}</strong>
              <span>${bucket.label}</span>
            </div>`,
            )
            .join("")}
        </div>
        <p class="stress-note">柱状图为恢复流向的就地储备吸收分钟分布。压力超过某流向的储备时，该流向在固定路径口径下断链；“允许新激活吸收”口径假设可以为未压缩线路新增压缩，会占用枢纽名额并增加线路成本。</p>
      </section>

      <section class="stress-grid">
        <article class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">BROKEN FLOWS</div>
              <h3>当前压力下断链流向</h3>
              <p>按受益货量排序，展示最脆弱的恢复流向。</p>
            </div>
          </div>
          <div class="stress-broken-list" data-stress-broken></div>
        </article>
        <article class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">CRITICAL EDGES</div>
              <h3>关键压缩线路</h3>
              <p>按单线失效影响货量排序，储备吸收为该线路各衔接位置的最小值。</p>
            </div>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>线路</th><th>区间</th><th>压缩</th><th>储备吸收</th><th>失效影响</th></tr></thead>
              <tbody>
                ${fragileEdges
                  .map(
                    (edge) => `<tr>
                    <td><b>#${esc(edge.eid)}</b></td>
                    <td>${esc(edge.from)} → ${esc(edge.to)}</td>
                    <td>${fmt(edge.compression)} 分钟</td>
                    <td style="color:${edge.edgeReserve < 15 ? "var(--red)" : "var(--teal)"};font-weight:800">${fmt(edge.edgeReserve)} 分钟</td>
                    <td>${fmt(edge.impactFlows)} 条 · ${fmt(edge.impactVolume)} 货量</td>
                  </tr>`,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </article>
      </section>
    `;
  }

  function updateStressOutputs() {
    const holder = document.getElementById("stressOutputs");
    if (!holder || !stressModel) return;
    const item = getInstance();
    const mode = state.stress.mode;
    const rows = stressBrokenRows(stressModel, mode, state.stress.value, state.stress.edgeId);
    const broken = rows.filter((row) => row.broken);
    const survivedVolume = rows.filter((row) => !row.broken).reduce((sum, row) => sum + Number(row.flow.volume), 0);
    const estimatedF1 =
      Number(DATA.params.alpha) * survivedVolume - Number(DATA.params.beta) * item.compressedEdges.length;
    const readout = document.querySelector("[data-stress-readout]");
    if (readout) {
      readout.textContent = mode === "delay" ? `${fmt(state.stress.value)} 分钟` : `#${state.stress.edgeId}`;
    }
    holder.innerHTML = `
      <div class="stress-metric"><span>断链流向</span><strong>${fmt(broken.length)} / ${fmt(rows.length)}</strong><small>固定路径口径</small></div>
      <div class="stress-metric"><span>存活货量</span><strong>${fmt(survivedVolume)}</strong><small>原恢复货量 ${fmt(item.metrics.volume)}</small></div>
      <div class="stress-metric"><span>压力后 F₁ 估计</span><strong>${fmt(estimatedF1)}</strong><small>原 F₁ ${fmt(item.metrics.f1)}</small></div>
      <div class="stress-metric"><span>${mode === "delay" ? "允许新激活吸收" : "货量保持率"}</span><strong>${mode === "delay" ? fmt(rows.filter((row) => state.stress.value <= row.reserveAny).reduce((sum, row) => sum + Number(row.flow.volume), 0)) : fmt((survivedVolume / Math.max(1, Number(item.metrics.volume))) * 100, 2) + "%"}</strong><small>${mode === "delay" ? "需占用枢纽名额与线路成本" : "压缩线路数不变"}</small></div>
    `;
    const list = document.querySelector("[data-stress-broken]");
    if (!list) return;
    list.innerHTML = broken.length
      ? broken
          .sort((a, b) => Number(b.flow.volume) - Number(a.flow.volume))
          .slice(0, 6)
          .map(
            (row) => `
            <div class="stress-broken-row">
              <span>#${row.flow.qid} · ${esc(row.flow.origin)} → ${esc(row.flow.dest)}</span>
              <strong>${fmt(row.flow.volume)} 货量</strong>
              <small>${esc(row.reason)}</small>
            </div>`,
          )
          .join("")
      : `<div class="stress-broken-empty">当前压力下没有断链流向。</div>`;
  }

  function bindStress() {
    updateStressOutputs();
    const range = document.querySelector("[data-stress-range]");
    if (range) {
      range.addEventListener("input", () => {
        state.stress.value = Number(range.value);
        updateStressOutputs();
      });
    }
    const select = document.querySelector("[data-stress-edge]");
    if (select) {
      select.addEventListener("change", () => {
        state.stress.edgeId = select.value;
        updateStressOutputs();
      });
    }
  }

  function planMarkup() {
    const item = getInstance();
    const hubMap = new Map();
    item.compressedEdges.forEach((edge) => {
      const row = hubMap.get(edge.to) || { hub: edge.to, edges: [], minutes: 0, flowVolumes: new Map() };
      row.edges.push(edge);
      row.minutes += Number(edge.compression);
      item.flows.forEach((flow) => {
        if (flow.path.some((seg) => String(seg.eid) === String(edge.eid))) row.flowVolumes.set(flow.qid, Number(flow.volume));
      });
      hubMap.set(edge.to, row);
    });
    const hubs = Array.from(hubMap.values())
      .map((row) => ({ ...row, flowCount: row.flowVolumes.size, volume: Array.from(row.flowVolumes.values()).reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.edges.length - a.edges.length || a.hub.localeCompare(b.hub));
    const laneHubs = state.planHub ? hubs.filter((row) => row.hub === state.planHub) : hubs.slice(0, 12);
    const visible = laneHubs;
    const times = item.compressedEdges.flatMap((edge) => [Number(edge.compressedArrival), Number(edge.arrival)]);
    const t0 = Math.min(...times);
    const t1 = Math.max(...times);
    const W = 960;
    const left = 86;
    const right = 18;
    const laneHeight = 30;
    const top = 26;
    const height = top + visible.length * laneHeight + 34;
    const xs = (t) => left + ((Number(t) - t0) / Math.max(1, t1 - t0)) * (W - left - right);
    const maxCompression = Math.max(...item.compressedEdges.map((edge) => Number(edge.compression)));
    let svg = `<svg class="plan-gantt-svg" viewBox="0 0 ${W} ${height}" role="img" aria-label="${esc(item.name)}压缩执行计划甘特图">`;
    [0, 0.25, 0.5, 0.75, 1].forEach((ratio) => {
      const t = t0 + (t1 - t0) * ratio;
      const x = xs(t);
      svg += `<line class="plan-grid" x1="${x}" y1="${top - 8}" x2="${x}" y2="${height - 30}"/><text class="plan-tick" x="${x}" y="${height - 12}" text-anchor="middle">${minuteClock(t)}</text>`;
    });
    visible.forEach((row, lane) => {
      const y = top + lane * laneHeight;
      svg += `<text class="plan-lane-label" x="8" y="${y + 15}">${esc(row.hub)}</text><line class="plan-lane-line" x1="${left}" y1="${y + 12}" x2="${W - right}" y2="${y + 12}"/>`;
      row.edges.forEach((edge) => {
        const ratio = Number(edge.compression) / maxCompression;
        const fill = ratio > 0.66 ? "var(--red)" : ratio > 0.33 ? "var(--orange)" : "var(--teal)";
        svg += `<rect class="plan-bar" data-plan-edge="${esc(edge.eid)}" x="${xs(edge.compressedArrival)}" y="${y + 5}" width="${Math.max(3, xs(edge.arrival) - xs(edge.compressedArrival))}" height="13" rx="3" fill="${fill}" tabindex="0" role="button" aria-label="线路 ${esc(edge.eid)} 压缩 ${fmt(edge.compression)} 分钟，点击查看路径"><title>#${esc(edge.eid)} ${esc(edge.from)} → ${esc(edge.to)} · 截单 ${fmt(edge.cutoff)} · ${minuteClock(edge.arrival)} 提前到 ${minuteClock(edge.compressedArrival)}</title></rect>`;
      });
    });
    svg += "</svg>";
    const totalMinutes = item.compressedEdges.reduce((sum, edge) => sum + Number(edge.compression), 0);
    const peak = hubs[0];
    return `
      <div class="page-intro">
        <div>
          <h2>把压缩方案变成可按枢纽排班的执行工单</h2>
          <p>每条色棒代表一条压缩线路，棒的位置是压缩后生效到达时刻，棒的长度是提前分钟数。点击色棒可跳到对应恢复路径。</p>
        </div>
        <div class="intro-chips">
          <span class="chip chip-red">${esc(item.name)}</span>
          <span class="chip">${fmt(item.compressedEdges.length)} 条压缩线路</span>
          <span class="chip">${fmt(hubs.length)} 个到达枢纽</span>
        </div>
      </div>

      <section class="plan-summary" aria-label="执行计划摘要">
        <div><span>总压缩分钟</span><strong>${fmt(totalMinutes)}</strong></div>
        <div><span>涉及枢纽</span><strong>${fmt(hubs.length)}</strong></div>
        <div><span>峰值枢纽</span><strong>${peak ? esc(peak.hub) : "—"}</strong><small>${peak ? `${peak.edges.length} 条 · ${fmt(peak.minutes)} 分钟` : ""}</small></div>
        <div><span>生效窗口</span><strong>${minuteClock(t0)} — ${minuteClock(t1)}</strong></div>
        <button class="btn btn-secondary btn-compact" data-plan-hub="" ${state.planHub ? "" : "hidden"}>清除枢纽筛选</button>
      </section>

      <section class="card plan-gantt-card">
        <div class="plan-gantt-scroll">${svg}</div>
        ${state.planHub ? "" : `<div class="plan-lane-note">甘特图默认展示线路数最多的前 12 个枢纽，共 ${fmt(hubs.length)} 个枢纽，点击下方工单可筛选其余枢纽。</div>`}
        <div class="plan-legend">
          <span><i style="background:var(--teal)"></i>低压缩</span>
          <span><i style="background:var(--orange)"></i>中压缩</span>
          <span><i style="background:var(--red)"></i>高压缩</span>
          <span>棒长 = 提前分钟 · 棒位置 = 压缩后生效到达时刻</span>
        </div>
      </section>

      <section class="card card-pad plan-table-card" style="margin-top:16px">
        <div class="card-header">
          <div>
            <div class="section-label">HUB WORK ORDERS</div>
            <h3>枢纽工单清单</h3>
            <p>点击任一枢纽行，可把甘特图筛选到该枢纽的线路。</p>
          </div>
          <span class="chip chip-green">全部满足 K=${DATA.params.K} 容量</span>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>到达枢纽</th><th>压缩线路</th><th>合计分钟</th><th>受益流向</th><th>受益货量</th><th></th></tr></thead>
            <tbody>
              ${hubs
                .map(
                  (row) => `<tr class="plan-hub-row ${state.planHub === row.hub ? "is-active" : ""}" data-plan-hub="${esc(row.hub)}" tabindex="0" role="button" aria-label="筛选 ${esc(row.hub)}">
                <td><b>${esc(row.hub)}</b></td>
                <td>${row.edges.length} 条</td>
                <td>${fmt(row.minutes)} 分钟</td>
                <td>${fmt(row.flowCount)} 条</td>
                <td>${fmt(row.volume)}</td>
                <td><span class="plan-share"><i style="width:${(row.edges.length / Math.max(1, peak.edges.length)) * 100}%"></i></span></td>
              </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function bindPlan() {
    const gantt = document.querySelector(".plan-gantt-scroll");
    if (!gantt) return;
    const openEdge = (eid) => {
      const item = getInstance();
      const flow = item.flows.find((row) => row.path.some((seg) => String(seg.eid) === String(eid)));
      if (!flow) {
        showToast("该线路未出现在当前恢复路径中", "!");
        return;
      }
      const index = flow.path.findIndex((seg) => String(seg.eid) === String(eid));
      setView("network");
      selectFlow(flow.qid);
      networkExplorer?.seekStep(index);
    };
    gantt.addEventListener("click", (event) => {
      const bar = event.target.closest("[data-plan-edge]");
      if (bar) openEdge(bar.dataset.planEdge);
    });
    gantt.addEventListener("keydown", (event) => {
      const bar = event.target.closest("[data-plan-edge]");
      if (bar && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        openEdge(bar.dataset.planEdge);
      }
    });
  }

  function labMarkup() {
    const base = DATA.sensitivity.find((row) => row.key === "base");
    const selected =
      DATA.sensitivity.find((row) => row.key === state.sensitivityKey) || base;
    const maxF1 = Math.max(...DATA.sensitivity.map((row) => Number(row.f1)));
    const gain = Number(selected.volume) - Number(base.volume);
    const edgeDelta = Number(selected.compressedEdges) - Number(base.compressedEdges);
    const f1Delta = Number(selected.f1) - Number(base.f1);
    const f2Delta = Number(selected.f2) - Number(base.f2);

    return `
      <div class="page-intro">
        <div>
          <h2>当组织名额或线路惩罚变化，方案会怎样取舍？</h2>
          <p>以算例 3 的固定候选池进行参数实验。可比较容量是否卡住恢复货量，以及更高线路惩罚如何用少量货量换取更少干预。</p>
        </div>
        <div class="intro-chips">
          <span class="chip chip-red">固定候选池：${getInstance("3").solver.candidateEdges} 条候选边</span>
          <span class="chip">仅列举已归档参数实验</span>
        </div>
      </div>

      <section class="card card-pad">
        <div class="card-header">
          <div>
            <div class="section-label">SCENARIO PRESETS</div>
            <h3>选择实验场景</h3>
            <p>基准官方参数为 K=6、β=5；每个场景只改变一个参数。</p>
          </div>
        </div>
        <div class="lab-scenario-switch" id="labScenarioSwitch">
          ${DATA.sensitivity
            .map(
              (row) => `<button class="scenario-btn ${row.key === selected.key ? "is-active" : ""}" data-sensitivity="${esc(row.key)}">
                <strong>${esc(row.label)}</strong><span>${row.key === "base" ? "K=6 · β=5" : row.parameter === "K" ? "容量边界" : "线路成本权重"}</span>
              </button>`,
            )
            .join("")}
        </div>
        <div class="lab-metrics">
          <div class="lab-metric"><span>${selected.parameter === "beta" ? "对应权重下 F₁" : "第一目标 F₁"}</span><strong>${fmt(selected.f1)}</strong></div>
          <div class="lab-metric"><span>恢复货量</span><strong>${fmt(selected.volume)}</strong></div>
          <div class="lab-metric"><span>压缩线路</span><strong>${fmt(selected.compressedEdges)} 条</strong></div>
          <div class="lab-metric"><span>总压缩分钟</span><strong>${fmt(selected.f2)}</strong></div>
        </div>
      </section>

      <section class="card action-card" aria-label="参数实验运营动作">
        <div class="action-card-mark">ACTION</div>
        <div><h3>${selected.key === "base" ? "官方参数下优先守住恢复货量" : `在 ${esc(selected.label)} 场景下重新分配资源`}</h3><p>${selected.key === "base" ? `当前 K=${fmt(DATA.params.K)}、β=${fmt(DATA.params.beta)} 已恢复 ${fmt(selected.volume)} 单位货量。继续扩容前，先检查满载枢纽的替代路径。` : `该场景的 F₁=${fmt(selected.f1)}、压缩线路 ${fmt(selected.compressedEdges)} 条。建议将它作为容量或线路组织策略的对照基线。`}</p></div>
        <button class="btn btn-dark btn-compact" data-go="network">看路径证据 →</button>
      </section>

      <section class="lab-grid" style="margin-top:16px">
        <article class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">TRADEOFF LANDSCAPE</div>
              <h3>固定候选池参数敏感性</h3>
              <p>柱高表示对应场景的第一目标值；红色为当前选择。</p>
            </div>
          </div>
          <div class="chart-wrap">${sensitivityChart(selected.key)}</div>
          <div class="lab-note">
            <b>口径提醒：</b>改变 β 会改变目标函数的线路惩罚权重，因此不同 β 的 F₁ 不应直接按“越高越好”横向比较；应结合恢复货量、线路条数、压缩分钟与对应权重判断。
          </div>
        </article>

        <aside class="card card-pad">
          <div class="card-header">
            <div>
              <div class="section-label">OPERATING INSIGHT</div>
              <h3>${selected.key === "base" ? "官方基准方案" : `${esc(selected.label)} 方案解读`}</h3>
              <p>相对基准 K=6、β=5 的变化。</p>
            </div>
          </div>
          <div class="lab-insight-list">
            ${insightTakeaways(selected, base, { gain, edgeDelta, f1Delta, f2Delta, maxF1 })}
          </div>
        </aside>
      </section>
    `;
  }

  function sensitivityChart(selectedKey) {
    const rows = DATA.sensitivity;
    const W = 640;
    const H = 285;
    const left = 50;
    const right = 20;
    const top = 25;
    const bottom = 54;
    const plotW = W - left - right;
    const plotH = H - top - bottom;
    const maxValue = Math.ceil(Math.max(...rows.map((row) => Number(row.f1))) / 1000) * 1000;
    const gap = 15;
    const barW = (plotW - gap * (rows.length - 1)) / rows.length;
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="参数场景第一目标值柱状图">`;
    [0, 0.25, 0.5, 0.75, 1].forEach((ratio) => {
      const y = top + plotH - ratio * plotH;
      svg += `<line class="chart-grid" x1="${left}" y1="${y}" x2="${W - right}" y2="${y}"/>`;
      svg += `<text class="chart-label" x="${left - 9}" y="${y + 3}" text-anchor="end">${fmt(Math.round(maxValue * ratio))}</text>`;
    });
    rows.forEach((row, index) => {
      const x = left + index * (barW + gap);
      const h = (Number(row.f1) / maxValue) * plotH;
      const y = top + plotH - h;
      const active = row.key === selectedKey;
      const shortLabel = row.key === "base" ? "基准" : row.parameter === "K" ? `K=${row.value}` : `β=${row.value}`;
      svg += `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="7" class="${active ? "bar-selected" : "bar-base"}"><title>${esc(row.label)}：F₁ ${fmt(row.f1)}</title></rect>`;
      svg += `<text class="chart-value" x="${x + barW / 2}" y="${y - 7}" text-anchor="middle">${fmt(row.f1)}</text>`;
      svg += `<text class="chart-label" x="${x + barW / 2}" y="${H - 29}" text-anchor="middle">${shortLabel}</text>`;
      svg += `<text class="chart-label" x="${x + barW / 2}" y="${H - 14}" text-anchor="middle">${fmt(row.volume)} 货量</text>`;
    });
    svg += `<line class="chart-axis" x1="${left}" y1="${top + plotH}" x2="${W - right}" y2="${top + plotH}"/></svg>`;
    return svg;
  }

  function insightTakeaways(selected, base, delta) {
    if (selected.key === "base") {
      return `
        <div class="takeaway"><span class="takeaway-number">${fmt(base.attained)} / ${fmt(base.attained)}</span><h4>达到算例 3 全压满可恢复流向上限</h4><p>官方参数下恢复算例 3 的全部可恢复流向，当前基准方案已达到该算例的可恢复流向上限。</p></div>
        <div class="takeaway"><span class="takeaway-number">50 条</span><h4>2 个枢纽达到容量上限</h4><p>容量继续扩大时货量保持稳定，但仍可能通过替代路径优化第二目标。</p></div>
        <div class="takeaway"><span class="takeaway-number">${fmt(selected.f2)}</span><h4>基准压缩分钟</h4><p>第一目标确定后，第二阶段把每条线路压到必要阈值的最小值。</p></div>
      `;
    }
    if (selected.parameter === "K") {
      const signed = (value, digits = 0) => {
        if (Number(value) === 0) return "0";
        return `${Number(value) > 0 ? "+" : "−"}${fmt(Math.abs(Number(value)), digits)}`;
      };
      if (Number(selected.value) === 3) {
        return `
          <div class="takeaway"><span class="takeaway-number">${signed(delta.gain)} 货量</span><h4>容量收紧明显限制恢复</h4><p>K 从 ${fmt(DATA.params.K)} 降到 ${selected.value} 后，恢复货量由 ${fmt(base.volume)} 降至 ${fmt(selected.volume)}，第一目标减少 ${fmt(Math.abs(delta.f1Delta))}。</p></div>
          <div class="takeaway"><span class="takeaway-number">${signed(delta.edgeDelta)} 条线路</span><h4>投入同步下降</h4><p>压缩线路由 ${fmt(base.compressedEdges)} 条减至 ${fmt(selected.compressedEdges)} 条，说明容量名额在高价值流向上更受约束。</p></div>
          <div class="takeaway"><span class="takeaway-number">${fmt(selected.f1)}</span><h4>K=3 的第一目标</h4><p>容量是此区间内影响可恢复货量的关键资源。</p></div>
        `;
      }
      return `
        <div class="takeaway"><span class="takeaway-number">${Number(delta.gain) === 0 ? "0 增量" : `${signed(delta.gain)} 货量`}</span><h4>货量与第一目标不再增加</h4><p>K 从 ${fmt(DATA.params.K)} 提高到 ${selected.value} 时，恢复货量仍为 ${fmt(selected.volume)}，流向仍为 ${fmt(selected.attained)} 条。</p></div>
        <div class="takeaway"><span class="takeaway-number">${signed(delta.f2Delta)} 分钟</span><h4>仍可改善第二目标</h4><p>更多替代路径进入组合，总压缩分钟由 ${fmt(base.f2)} 降至 ${fmt(selected.f2)}。</p></div>
        <div class="takeaway"><span class="takeaway-number">K=9</span><h4>按第二目标决定是否扩容</h4><p>容量扩张已不再提升货量，后续投入应聚焦运输分钟与执行成本。</p></div>
      `;
    }
    const signed = (value, digits = 0) => {
      if (Number(value) === 0) return "0";
      return `${Number(value) > 0 ? "+" : "−"}${fmt(Math.abs(Number(value)), digits)}`;
    };
    if (Number(selected.value) === 1) {
      return `
        <div class="takeaway"><span class="takeaway-number">${delta.gain === 0 && delta.edgeDelta === 0 ? "0 变化" : `${signed(delta.gain)} 货量`}</span><h4>恢复组合不变</h4><p>β 从 ${DATA.params.beta} 降到 ${selected.value} 后，仍恢复 ${fmt(selected.attained)} 条流向、${fmt(selected.volume)} 货量并使用 ${fmt(selected.compressedEdges)} 条线路。</p></div>
        <div class="takeaway"><span class="takeaway-number">${fmt(selected.f1)}</span><h4>F₁ 上升来自权重变化</h4><p>同一物理方案按 β=1 评分，线路惩罚减少，因此不能直接解读为方案更强。</p></div>
        <div class="takeaway"><span class="takeaway-number">${fmt(selected.f2)}</span><h4>压缩分钟不变</h4><p>说明在当前区段内，降低线路惩罚没有诱使模型进一步增加线路。</p></div>
      `;
    }
    const baseRescored = Number(base.volume) - Number(selected.value) * Number(base.compressedEdges);
    const selectedRescored = Number(selected.volume) - Number(selected.value) * Number(selected.compressedEdges);
    const rescoreGain = selectedRescored - baseRescored;
    const f2SavingPct = Math.abs(Number(delta.f2Delta)) / Number(base.f2) * 100;
    return `
      <div class="takeaway"><span class="takeaway-number">${signed(delta.edgeDelta)} 条线路</span><h4>高惩罚促使减少干预</h4><p>β 从 ${DATA.params.beta} 增至 ${selected.value} 后，压缩线路由 ${fmt(base.compressedEdges)} 条降至 ${fmt(selected.compressedEdges)} 条，少恢复 ${fmt(Math.abs(delta.gain))} 单位货量。</p></div>
      <div class="takeaway"><span class="takeaway-number">${signed(delta.f2Delta)} 分钟</span><h4>执行负担同步下降</h4><p>总压缩分钟由 ${fmt(base.f2)} 降至 ${fmt(selected.f2)}，节约 ${fmt(f2SavingPct, 2)}%。</p></div>
      <div class="takeaway"><span class="takeaway-number">${signed(rescoreGain)}</span><h4>按 β=${selected.value} 重评分恰好略优</h4><p>原方案 ${fmt(baseRescored)}，新方案 ${fmt(selectedRescored)}，量化了“少干预一点、少恢复一点”的边界取舍。</p></div>
    `;
  }

  function compareMarkup() {
    const total = DATA.totals;
    const totals = {
      S: sumComparison("S", "f1"),
      H: sumComparison("H", "f1"),
      M0: sumComparison("M0", "f1"),
      M6: sumComparison("M6", "f1"),
    };
    const rows = DATA.comparison;
    const f1Gain = total.f1 - total.baselineF1;
    const f1GainPct = (f1Gain / total.baselineF1) * 100;
    const edgeSaving = total.baselineEdges - total.compressedEdges;
    const edgeSavingPct = (edgeSaving / total.baselineEdges) * 100;
    const minuteSaving = total.baselineF2 - total.f2;
    const minuteSavingPct = (minuteSaving / total.baselineF2) * 100;
    const baselineCoverage =
      (Number(total.baselineVolume) / Number(total.reachableVolume)) * 100;
    const coverageGain = Number(total.coverage) - baselineCoverage;
    const runTimes = DATA.instances.map((item) => Number(item.metrics.wallSeconds));
    const slowestRun = Math.max(...runTimes);
    const slowestUtilization =
      (slowestRun / DATA.evidence.timeLimitSeconds) * 100;
    const recoveredVolumeGain = Number(total.volume) - Number(total.baselineVolume);
    const lineCostGain = edgeSaving * Number(DATA.params.beta);
    const totalItems = [
      ["M6 第一目标", fmt(total.f1), `比 H 高 ${fmt(f1Gain)}（+${fmt(f1GainPct, 2)}%）`, ""],
      ["压缩线路", fmt(total.compressedEdges), `比 H 少 ${fmt(edgeSaving)} 条（-${fmt(edgeSavingPct, 2)}%）`, ""],
      ["总压缩分钟", fmt(total.f2), `比 H 少 ${fmt(minuteSaving)} 分钟（-${fmt(minuteSavingPct, 2)}%）`, ""],
      ["松弛货量覆盖率", `${fmt(total.coverage, 2)}%`, `比 H 高 ${fmt(coverageGain, 2)} 个百分点`, ""],
    ];
    return `
      <div class="page-intro">
        <div>
          <h2>对照结果显示：扩展候选路径释放了更多选择空间</h2>
          <p>依次比较 S 单边候选、H 原启发式、M0 初始路径池与 M6 反向标签扩展路径池；全部方案使用同一官方路由模块重算。</p>
        </div>
        <div class="intro-chips">
          <span class="chip chip-red">种子 ${DATA.meta.seed}</span>
          <span class="chip">按官方路由模块统一重算</span>
        </div>
      </div>

      <section class="compare-hero" id="compareSummary">
        ${totalItems
          .map(
            (item) => `<article class="compare-metric"><span>${item[0]}</span><strong>${item[1]}</strong><small>${item[2]}</small></article>`,
          )
          .join("")}
      </section>

      <section class="card decision-decomposition" aria-label="M6 相对 H 的增益分解">
        <div class="decomposition-head"><div><span class="section-label">VALUE DECOMPOSITION</span><h3>M6 的增益来自两种贡献</h3><p>把第一目标的提升拆成货量恢复和线路成本节约，方便评委快速判断改进来源。</p></div><span class="decomposition-total">+${fmt(f1Gain)} F₁</span></div>
        <div class="decomposition-bars">
          <div class="decomposition-row"><span>新增恢复货量</span><div><i style="width:${Math.min(100, (recoveredVolumeGain / Math.max(1, f1Gain)) * 100)}%"></i></div><strong>+${fmt(recoveredVolumeGain)}</strong></div>
          <div class="decomposition-row"><span>线路成本节约</span><div><i class="is-teal" style="width:${Math.min(100, (edgeSaving * DATA.params.beta / Math.max(1, f1Gain)) * 100)}%"></i></div><strong>+${fmt(edgeSaving * DATA.params.beta)}</strong></div>
        </div>
        <div class="decomposition-foot"><span>货量贡献 ${fmt(recoveredVolumeGain)}</span><span>线路贡献 ${fmt(edgeSaving * DATA.params.beta)}</span><span>总增益 ${fmt(f1Gain)}</span></div>
      </section>

      ${scatterSectionMarkup()}

      <section class="compare-grid">
        <div class="stack">
          <article class="card card-pad">
            <div class="card-header">
              <div>
                <div class="section-label">ABLATION</div>
                <h3>四组方案的第一目标 F₁</h3>
                <p>从单边候选到多路径、再到多代理权重的反向标签候选，选择空间逐步扩展。</p>
              </div>
              <div class="map-legend">
                <span class="legend-item"><i class="legend-line" style="background:#c8ccc5"></i>S</span>
                <span class="legend-item"><i class="legend-line" style="background:#7d8b84"></i>H</span>
                <span class="legend-item"><i class="legend-line" style="background:var(--teal)"></i>M0</span>
                <span class="legend-item"><i class="legend-line red"></i>M6</span>
              </div>
            </div>
            <div class="chart-wrap">${comparisonChart()}</div>
          </article>

          <article class="card card-pad">
            <div class="card-header">
              <div>
                <div class="section-label">RESULT TABLE</div>
                <h3>算例级对照明细</h3>
                <p>表中均为官方路由复算后的第一目标值。</p>
              </div>
            </div>
            <div class="table-scroll">
              <table class="comparison-table">
                <thead><tr><th>算例</th><th>S 单边</th><th>H 启发式</th><th>M0 初始池</th><th>M6 扩展池</th><th>M6 − H</th></tr></thead>
                <tbody>
                  ${rows
                    .map(
                      (row) => `<tr>
                        <td>算例 ${row.id}</td>
                        <td>${fmt(row.S.f1)}</td>
                        <td>${fmt(row.H.f1)}</td>
                        <td>${fmt(row.M0.f1)}</td>
                        <td><b>${fmt(row.M6.f1)}</b></td>
                        <td style="color:var(--green);font-weight:800">+${fmt(row.M6.f1 - row.H.f1)}</td>
                      </tr>`,
                    )
                    .join("")}
                  <tr class="is-main"><td>合计</td><td>${fmt(totals.S)}</td><td>${fmt(totals.H)}</td><td>${fmt(totals.M0)}</td><td>${fmt(totals.M6)}</td><td>+${fmt(totals.M6 - totals.H)}</td></tr>
                </tbody>
              </table>
            </div>
          </article>
        </div>

        <div class="stack">
          <article class="card card-pad">
            <div class="card-header">
              <div>
                <div class="section-label">COVERAGE</div>
                <h3>可恢复货量覆盖</h3>
                <p>橙色刻度表示全压满松弛上界 100%。</p>
              </div>
            </div>
            <div class="coverage-list">
              ${DATA.instances
                .map(
                  (item) => `<div>
                    <div class="coverage-row-head"><strong>${esc(item.name)}</strong><span>${fmt(item.metrics.volume)} / ${fmt(item.metrics.reachableVolume)} · ${fmt(item.metrics.coverage, 2)}%</span></div>
                    <div class="coverage-track"><span style="width:${item.metrics.coverage}%"></span><i class="coverage-upper"></i></div>
                  </div>`,
                )
                .join("")}
            </div>
            <div class="formula-strip" style="margin-top:15px">
              四算例合计恢复 <b>${fmt(total.volume)} / ${fmt(total.reachableVolume)}</b> 可恢复货量，覆盖率 <b>${fmt(total.coverage, 2)}%</b>
            </div>
          </article>

          <article class="card card-pad" id="runtimeCard">
            <div class="card-header">
              <div>
                <div class="section-label">RUNTIME</div>
                <h3>完整运行时间</h3>
                <p>读取输入至官方输出写出的本机单次观测。</p>
              </div>
            </div>
            ${DATA.instances
              .map(
                (item) => `<div class="runtime-row">
                  <span>算例 ${item.id}</span>
                  <span class="runtime-track"><span style="width:${(item.metrics.wallSeconds / 60) * 100}%"></span></span>
                  <strong>${fmt(item.metrics.wallSeconds, 2)} 秒</strong>
                </div>`,
              )
              .join("")}
            <div class="capacity-note">最慢观测为 ${fmt(slowestRun, 2)} 秒，相当于单算例 ${fmt(DATA.evidence.timeLimitSeconds)} 秒时限的 ${fmt(slowestUtilization, 2)}%；耗时随硬件、负载及求解器版本变化。</div>
          </article>
        </div>
      </section>
    `;
  }

  function sumComparison(method, field) {
    return DATA.comparison.reduce((sum, row) => sum + Number(row[method][field]), 0);
  }

  function comparisonChart() {
    const methods = ["S", "H", "M0", "M6"];
    const rows = DATA.comparison;
    const W = 760;
    const H = 330;
    const left = 54;
    const right = 18;
    const top = 24;
    const bottom = 55;
    const plotW = W - left - right;
    const plotH = H - top - bottom;
    const maxValue = 15000;
    const groupW = plotW / rows.length;
    const barW = 22;
    const innerGap = 5;
    const groupBarsW = methods.length * barW + (methods.length - 1) * innerGap;
    const classMap = { S: "bar-s", H: "bar-h", M0: "bar-m0", M6: "bar-m6" };
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="S、H、M0、M6 方案第一目标值对照图">`;
    [0, 3000, 6000, 9000, 12000, 15000].forEach((tick) => {
      const y = top + plotH - (tick / maxValue) * plotH;
      svg += `<line class="chart-grid" x1="${left}" y1="${y}" x2="${W - right}" y2="${y}"/>`;
      svg += `<text class="chart-label" x="${left - 8}" y="${y + 3}" text-anchor="end">${fmt(tick)}</text>`;
    });
    rows.forEach((row, rowIndex) => {
      const groupStart = left + rowIndex * groupW + (groupW - groupBarsW) / 2;
      methods.forEach((method, methodIndex) => {
        const value = Number(row[method].f1);
        const h = (value / maxValue) * plotH;
        const x = groupStart + methodIndex * (barW + innerGap);
        const y = top + plotH - h;
        svg += `<rect class="${classMap[method]}" x="${x}" y="${y}" width="${barW}" height="${h}" rx="5"><title>算例 ${row.id} · ${method}：${fmt(value)}</title></rect>`;
        if (method === "M6") {
          svg += `<text class="chart-value" x="${x + barW / 2}" y="${y - 6}" text-anchor="middle">${fmt(value)}</text>`;
        }
      });
      svg += `<text class="chart-label" x="${left + rowIndex * groupW + groupW / 2}" y="${H - 22}" text-anchor="middle">算例 ${row.id}</text>`;
    });
    svg += `<line class="chart-axis" x1="${left}" y1="${top + plotH}" x2="${W - right}" y2="${top + plotH}"/></svg>`;
    return svg;
  }

  function evidenceMarkup() {
    const evidence = DATA.evidence;
    const f1 = evidence.formulaChecks.f1;
    const f2 = evidence.formulaChecks.f2;
    const time = evidence.timeSummary;
    const shortHash = (hash) => `${hash.slice(0, 12)}…${hash.slice(-8)}`;
    const tick = (ok) =>
      `<span class="evidence-status ${ok ? "is-pass" : "is-fail"}">${ok ? "✓ 通过" : "× 未通过"}</span>`;

    return `
      <section class="card evidence-panel" id="evidencePanel">
        <div class="evidence-panel-head">
          <div>
            <div class="section-label">DATA LINEAGE & PROOF</div>
            <h3>数据血缘与复核证据</h3>
            <p>证据由构建脚本从正式输入、归档输出、预期指标与实验记录自动生成，页面只读取 data.js 并动态核算。</p>
          </div>
          <div class="evidence-seal ${evidence.hashSummary.allOk && evidence.constraintSummary.allOk ? "is-pass" : "is-fail"}">
            <strong>${fmt(evidence.hashSummary.passed)}/${fmt(evidence.hashSummary.checked)}</strong>
            <span>预期 CSV 哈希一致</span>
          </div>
        </div>

        <div class="evidence-lineage" aria-label="数据血缘链路">
          ${evidence.lineage
            .map(
              (stage, index) => `
                <div class="lineage-stage">
                  <span>${String(index + 1).padStart(2, "0")}</span>
                  <strong>${esc(stage.label)}</strong>
                  <small>${esc(stage.detail)}</small>
                </div>
                ${index < evidence.lineage.length - 1 ? '<i class="lineage-arrow" aria-hidden="true">→</i>' : ""}
              `,
            )
            .join("")}
        </div>

        <div class="evidence-metric-grid" id="evidenceFormulas">
          <article class="evidence-metric evidence-formula" data-evidence-formula="f1">
            <div class="evidence-metric-top"><span>F₁ 恒等式独立复算</span>${tick(f1.match)}</div>
            <strong>${fmt(f1.volume)} − ${fmt(f1.beta)} × ${fmt(f1.compressedEdges)} = ${fmt(f1.recomputed)}</strong>
            <small>α=${fmt(f1.alpha)} 为货量权重，β=${fmt(f1.beta)} 为线路惩罚；报告值 ${fmt(f1.reported)}</small>
          </article>
          <article class="evidence-metric" data-evidence-formula="f2">
            <div class="evidence-metric-top"><span>总压缩分钟 F₂</span>${tick(f2.match)}</div>
            <strong>${fmt(f2.sumInstances)} <i>分钟</i></strong>
            <small>四算例 F₂ 逐项求和，与归档指标 ${fmt(f2.reported)} 一致</small>
          </article>
          <article class="evidence-metric">
            <div class="evidence-metric-top"><span>官方约束复核</span>${tick(evidence.constraintSummary.allOk)}</div>
            <strong>${evidence.constraintSummary.passedCases} / ${evidence.constraintSummary.checkedCases} <i>算例通过</i></strong>
            <small>另核验 ${fmt(evidence.constraintSummary.checkedSegments)} 条路径段；压缩上限、截单、K=${DATA.params.K}、路径连续与新达标填报</small>
          </article>
          <article class="evidence-metric">
            <div class="evidence-metric-top"><span>最慢算例时限利用率</span>${tick(time.allWithinLimit)}</div>
            <strong>${fmt(time.slowestUtilization, 2)}% <i>${fmt(time.slowestSeconds, 2)} 秒</i></strong>
            <small>算例 ${time.slowestId} 最慢；单算例官方限时 ${fmt(time.limitSeconds)} 秒</small>
          </article>
        </div>

        <div class="evidence-two-col">
          <article class="evidence-block" id="evidenceHashGrid">
            <div class="evidence-block-head">
              <div><h4>8 份预期输出 CSV 的 SHA-256</h4><p>与预期结果指标.json 逐文件比对；悬浮可查看完整哈希。</p></div>
              <span class="chip ${evidence.hashSummary.allOk ? "chip-green" : "chip-red"}">${evidence.hashSummary.passed}/${evidence.hashSummary.checked} 一致</span>
            </div>
            <div class="evidence-hash-grid">
              ${evidence.hashChecks
                .map(
                  (row) => `<div class="evidence-hash-card ${row.match ? "is-pass" : "is-fail"}" data-evidence-hash="${esc(row.fileName)}" title="${esc(row.actualHash)}">
                    <div class="hash-card-top"><strong>${esc(row.fileName)}</strong><span>${row.match ? "✓ 一致" : "× 不一致"}</span></div>
                    <code>${esc(shortHash(row.actualHash))}</code>
                    <small>${esc(row.sourcePath)}</small>
                  </div>`,
                )
                .join("")}
            </div>
          </article>

          <article class="evidence-block" id="evidenceConstraints">
            <div class="evidence-block-head">
              <div><h4>官方约束与逐案复核</h4><p>每行均来自 data.js 中的路径、压缩命令和流向摘录。</p></div>
              <span class="chip ${evidence.constraintSummary.allOk ? "chip-green" : "chip-red"}">${evidence.constraintSummary.passedCases}/${evidence.constraintSummary.checkedCases} 通过</span>
            </div>
            <div class="table-scroll">
              <table class="evidence-table">
                <thead><tr><th>算例</th><th>上限/截单</th><th>K=${DATA.params.K} 容量</th><th>路径连续</th><th>仅新达标</th><th>结果</th></tr></thead>
                <tbody>
                  ${evidence.constraintChecks
                    .map(
                      (row) => `<tr data-evidence-constraint="${row.id}">
                        <td><b>算例 ${row.id}</b><small>${row.recoveredFlows} 流向</small></td>
                        <td>${row.withinMaxCompression && row.cutoffFeasible ? "✓" : "×"}</td>
                        <td>${row.maxHubCount}/${row.kLimit} ${row.hubCapacityOk ? "✓" : "×"}</td>
                        <td>${row.pathContinuous && row.releaseFeasible ? "✓" : "×"}</td>
                        <td>${row.improvedOnlyNew && row.arrivalMatch ? "✓" : "×"}</td>
                        <td>${row.allOk ? '<span class="constraint-pass">PASS</span>' : '<span class="constraint-fail">FAIL</span>'}</td>
                      </tr>`,
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </article>
        </div>

        <article class="evidence-block evidence-time-block" id="evidenceTime">
          <div class="evidence-block-head">
            <div><h4>运行时与单算例 ${fmt(time.limitSeconds)} 秒限时</h4><p>运行时间为论文归档环境中的完整求解观测，随设备、负载和求解器版本变化。</p></div>
            <span class="chip chip-green">${fmt(time.fastestSeconds, 2)}—${fmt(time.slowestSeconds, 2)} 秒</span>
          </div>
          <div class="evidence-time-grid">
            ${evidence.timeChecks
              .map(
                (row) => `<div class="evidence-time-row" data-evidence-time="${row.id}">
                  <strong>算例 ${row.id}</strong>
                  <div class="evidence-time-track"><span style="width:${Math.min(100, row.utilization)}%"></span></div>
                  <span>${fmt(row.seconds, 2)} 秒 / ${fmt(row.utilization, 2)}%</span>
                </div>`,
              )
              .join("")}
          </div>
        </article>

        <div class="evidence-boundary" id="evidenceBoundary" data-evidence-boundary>
          <div class="boundary-mark">!</div>
          <div>
            <strong>边界声明</strong>
            <p>${evidence.boundary.map((item) => esc(item)).join(" ")}</p>
          </div>
        </div>
      </section>
    `;
  }

  function simulateFlowCombo(flow, on) {
    const legs = flow.path.map((edge, index) => {
      const effective = on[index] ? Number(edge.compression) : 0;
      const arrival = Number(edge.arrival) - effective;
      const limit = index < flow.path.length - 1 ? Number(flow.path[index + 1].cutoff) : Number(flow.target);
      return { edge, arrival, limit, ok: arrival <= limit };
    });
    return { legs, achieved: legs.every((leg) => leg.ok) };
  }

  function complementCases(item) {
    const multi = item.flows
      .map((flow) => {
        const compressedIndexes = flow.path
          .map((edge, index) => (Number(edge.compression) > 0 ? index : -1))
          .filter((index) => index >= 0);
        const full = simulateFlowCombo(flow, flow.path.map(() => true));
        const singleResults = compressedIndexes.map((index) => ({
          index,
          achieved: simulateFlowCombo(flow, flow.path.map((_, i) => i === index)).achieved,
        }));
        const strict = full.achieved && singleResults.every((row) => !row.achieved);
        return { flow, compressedIndexes, strict, singleResults };
      })
      .filter((row) => row.compressedIndexes.length >= 2);
    return multi.sort((a, b) => Number(b.strict) - Number(a.strict) || Number(b.flow.volume) - Number(a.flow.volume)).slice(0, 8);
  }

  function comboCardInner(item) {
    const cases = complementCases(item);
    if (!cases.length) {
      return `<div class="card-header"><div><div class="section-label">REAL COMPLEMENTARITY</div><h3>真实互补案例库</h3><p>当前算例没有含两段及以上压缩段的恢复流向。</p></div></div>`;
    }
    if (!state.comboQid || !cases.some((row) => row.flow.qid === state.comboQid)) state.comboQid = cases[0].flow.qid;
    const current = cases.find((row) => row.flow.qid === state.comboQid) || cases[0];
    const flow = current.flow;
    if (!state.comboOn || state.comboOn.length !== flow.path.length) state.comboOn = flow.path.map(() => true);
    const result = simulateFlowCombo(flow, state.comboOn);
    const archiveResult = simulateFlowCombo(flow, flow.path.map(() => true));
    return `
      <div class="card-header">
        <div>
          <div class="section-label">REAL COMPLEMENTARITY</div>
          <h3>真实互补案例库</h3>
          <p>用当前算例的真实恢复流向验证互补机制，勾选任意压缩段组合查看是否达标。</p>
        </div>
        <span class="chip ${current.strict ? "chip-green" : "chip-orange"}">${current.strict ? "严格互补案例" : "部分互补案例"}</span>
      </div>
      <div class="combo-cases" role="group" aria-label="互补案例选择">
        ${cases
          .map(
            (row) => `<button class="combo-case-chip ${row.flow.qid === state.comboQid ? "is-active" : ""}" data-combo-case="${row.flow.qid}">#${row.flow.qid} · ${fmt(row.flow.volume)} 货量 · ${row.compressedIndexes.length} 段压缩</button>`,
          )
          .join("")}
      </div>
      <div class="combo-path">
        ${flow.path
          .map((edge, index) => {
            const compressed = Number(edge.compression) > 0;
            const leg = result.legs[index];
            const limitLabel = index < flow.path.length - 1 ? `下一班截单 ${fmt(leg.limit)}` : `目标到达 ${fmt(leg.limit)}`;
            return `<div class="combo-leg ${compressed ? "is-compressed" : ""} ${leg.ok ? "is-ok" : "is-bad"}">
              <span class="combo-leg-index">${index + 1}</span>
              <div class="combo-leg-body">
                <strong>${esc(edge.from)} → ${esc(edge.to)} <small>#${esc(edge.eid)}</small></strong>
                <span>原到达 ${fmt(edge.arrival)} · ${compressed ? `压缩 ${fmt(edge.compression)} 分钟` : "无需压缩"} · 组合后到达 ${fmt(leg.arrival)} · ${limitLabel}</span>
              </div>
              ${
                compressed
                  ? `<label class="combo-toggle"><input type="checkbox" data-combo-toggle="${index}" ${state.comboOn[index] ? "checked" : ""}>压缩该段</label>`
                  : `<span class="combo-toggle is-static">随方案</span>`
              }
            </div>`;
          })
          .join("")}
      </div>
      <div class="combo-result ${result.achieved ? "is-success" : ""}" data-combo-result>
        ${result.achieved ? "<strong>✓ 当前组合达标</strong>" : "<strong>× 当前组合未达标</strong>"}
        <span>归档方案为全段压缩，结论${archiveResult.achieved ? "达标" : "未达标"}；单段压缩结论为 ${current.singleResults
          .map((row) => `第 ${row.index + 1} 段${row.achieved ? "达标" : "不达标"}`)
          .join("、")}。</span>
      </div>
    `;
  }

  function renderComboCard() {
    const holder = document.getElementById("comboCaseCard");
    if (holder) holder.innerHTML = comboCardInner(getInstance());
  }

  function scatterSectionMarkup() {
    const colors = { 1: "var(--red)", 2: "var(--teal)", 3: "var(--orange)", 4: "var(--blue)" };
    const points = DATA.instances.flatMap((inst) =>
      inst.flows.map((flow) => ({
        instanceId: inst.id,
        flow,
        segments: flow.path.filter((edge) => Number(edge.compression) > 0).length,
      })),
    );
    const maxX = Math.max(...points.map((row) => Number(row.flow.saved)));
    const maxY = Math.max(...points.map((row) => Number(row.flow.volume)));
    const W = 760;
    const H = 340;
    const left = 54;
    const right = 16;
    const top = 14;
    const bottom = 42;
    const px = (value) => left + (Number(value) / maxX) * (W - left - right);
    const py = (value) => H - bottom - (Number(value) / maxY) * (H - top - bottom);
    let svg = `<svg class="scatter-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="恢复流向提前分钟与受益货量散点图">`;
    [0, 0.25, 0.5, 0.75, 1].forEach((ratio) => {
      const x = left + ratio * (W - left - right);
      const y = H - bottom - ratio * (H - top - bottom);
      svg += `<line class="chart-grid" x1="${x}" y1="${top}" x2="${x}" y2="${H - bottom}"/><line class="chart-grid" x1="${left}" y1="${y}" x2="${W - right}" y2="${y}"/>`;
      svg += `<text class="chart-label" x="${x}" y="${H - bottom + 16}" text-anchor="middle">${fmt(maxX * ratio)}</text>`;
      svg += `<text class="chart-label" x="${left - 8}" y="${y + 3}" text-anchor="end">${fmt(maxY * ratio)}</text>`;
    });
    points.forEach((row) => {
      svg += `<circle class="scatter-point" data-scatter-point="${row.flow.qid}" data-scatter-instance="${row.instanceId}" cx="${px(row.flow.saved).toFixed(1)}" cy="${py(row.flow.volume).toFixed(1)}" r="${2.6 + row.segments * 1.1}" fill="${colors[row.instanceId]}"><title>算例 ${row.instanceId} 流向 #${row.flow.qid} · 提前 ${fmt(row.flow.saved)} 分钟 · 货量 ${fmt(row.flow.volume)} · ${row.segments} 段压缩</title></circle>`;
    });
    svg += `<text class="chart-label" x="${W - right}" y="${H - 8}" text-anchor="end">提前分钟 →</text><text class="chart-label" x="${left - 40}" y="${top + 4}">货量 ↑</text></svg>`;
    const multi = points.filter((row) => row.segments >= 2);
    const multiVolume = multi.reduce((sum, row) => sum + Number(row.flow.volume), 0);
    const totalVolume = points.reduce((sum, row) => sum + Number(row.flow.volume), 0);
    const savedSorted = points.map((row) => Number(row.flow.saved)).sort((a, b) => a - b);
    const medianSaved = savedSorted[Math.floor(savedSorted.length / 2)];
    const topFlow = points.slice().sort((a, b) => Number(b.flow.volume) - Number(a.flow.volume))[0];
    return `
      <section class="card card-pad scatter-card">
        <div class="scatter-grid">
          <div>
            <div class="section-label">RECOVERY EFFICIENCY</div>
            <h3>恢复效率分布</h3>
            <p>横轴为较现状提前的分钟数，纵轴为受益货量，点大小为该流向路径上的压缩段数。点击任一散点跳到对应恢复路径。</p>
            <div class="chart-wrap">${svg}</div>
            <div class="scatter-legend">
              ${DATA.instances.map((inst) => `<span><i style="background:${colors[inst.id]}"></i>算例 ${inst.id}</span>`).join("")}
              <span><i class="is-ring"></i>点越大，多段协同越深</span>
            </div>
          </div>
          <div class="scatter-stats">
            <div><span>多段协同流向</span><strong>${fmt(multi.length)} / ${fmt(points.length)}</strong><small>货量占比 ${fmt((multiVolume / Math.max(1, totalVolume)) * 100, 2)}%</small></div>
            <div><span>中位提前分钟</span><strong>${fmt(medianSaved)}</strong><small>全部恢复流向</small></div>
            <div><span>最大货量流向</span><strong>#${topFlow.flow.qid}</strong><small>算例 ${topFlow.instanceId} · ${fmt(topFlow.flow.volume)} 货量</small></div>
            <div><span>单段恢复流向</span><strong>${fmt(points.length - multi.length)}</strong><small>货量占比 ${fmt(((totalVolume - multiVolume) / Math.max(1, totalVolume)) * 100, 2)}%</small></div>
          </div>
        </div>
      </section>
    `;
  }

  function structureMarkup() {
    const item = getInstance();
    const structure = DATA.inputStructure.find((row) => row.id === item.id) || DATA.inputStructure[0];
    const groups = [
      ["可压缩上限分布", structure.compression, "分钟"],
      ["衔接松弛分布", structure.gap, "分钟"],
      ["枢纽到达度数分布", structure.degree, "条"],
      ["未达标缺口分布", structure.shortfall, "分钟"],
    ];
    return `
      <section class="card card-pad structure-card" id="inputStructure">
        <div class="card-header">
          <div>
            <div class="section-label">INPUT STRUCTURE</div>
            <h3>输入结构探索器</h3>
            <p>构建时从正式输入 CSV 预聚合，解释为什么先做可达性筛选再建紧凑模型，切换算例与顶栏同步。</p>
          </div>
          <span class="chip chip-red">${esc(item.name)}</span>
        </div>
        <div class="structure-scalars">
          <div><span>可压线路占比</span><strong>${fmt(structure.scalars.compressibleRatio, 2)}%</strong></div>
          <div><span>中位衔接松弛</span><strong>${fmt(structure.scalars.medianGap)} 分钟</strong></div>
          <div><span>中位可压上限</span><strong>${fmt(structure.scalars.medianCompression)} 分钟</strong></div>
          <div><span>中位未达标缺口</span><strong>${fmt(structure.scalars.medianShortfall)} 分钟</strong></div>
          <div><span>到达枢纽</span><strong>${fmt(structure.scalars.hubCount)}</strong></div>
        </div>
        <div class="structure-grid">
          ${groups
            .map((group) => {
              const max = Math.max(1, ...group[1].map((row) => row.count));
              return `
            <div class="structure-block">
              <span class="structure-title">${group[0]}</span>
              <div class="struct-hist">
                ${group[1]
                  .map(
                    (row) => `
                  <div class="struct-hist-col">
                    <i style="height:${(row.count / max) * 100}%"></i>
                    <strong>${fmt(row.count)}</strong>
                    <span>${row.label}</span>
                  </div>`,
                  )
                  .join("")}
              </div>
              <small>单位 ${group[2]}</small>
            </div>`;
            })
            .join("")}
        </div>
      </section>
    `;
  }

  function traceEntries() {
    const item = getInstance();
    const evidence = DATA.evidence;
    const boundary = evidence.boundaryMetrics;
    return [
      {
        label: "合计第一目标 F₁",
        value: fmt(DATA.totals.f1),
        go: "overview|overviewMetrics",
        chain: [
          ["页面展示", "总览驾驶舱指标卡与证据面板 F₁ 恒等式"],
          ["data.js 字段", "totals.f1"],
          ["实验记录", "模型算法与代码复现/源代码/实验记录/study.json 的 instances[].f1 求和"],
          ["预期指标", "模型算法与代码复现/预期结果指标.json 的逐算例 f1"],
          ["源输出", "预期输出/solution_*.csv 与 improved_*.csv 经官方模块独立重算"],
          ["哈希证据", `evidence.hashChecks ${evidence.hashSummary.passed}/${evidence.hashSummary.checked} 一致`],
        ],
      },
      {
        label: "合计总压缩分钟 F₂",
        value: fmt(DATA.totals.f2),
        go: "compare|compareSummary",
        chain: [
          ["页面展示", "方案对照英雄卡与证据面板 F₂ 求和"],
          ["data.js 字段", "totals.f2"],
          ["实验记录", "study.json 的 instances[].f2 求和"],
          ["预期指标", "预期结果指标.json 的 f2 字段"],
          ["源输出", "solution_*.csv 压缩列求和"],
        ],
      },
      {
        label: "合计恢复流向",
        value: fmt(DATA.totals.attained),
        go: "overview|overviewMetrics",
        chain: [
          ["页面展示", "总览指标卡与导览第 1 步"],
          ["data.js 字段", "totals.attained"],
          ["实验记录", "study.json 的 instances[].attained 求和"],
          ["预期指标", "预期结果指标.json 的 attained 字段"],
          ["源输出", "improved_*.csv 行数"],
        ],
      },
      {
        label: "合计恢复货量",
        value: fmt(DATA.totals.volume),
        go: "overview|overviewMetrics",
        chain: [
          ["页面展示", "总览指标卡与证据面板恒等式"],
          ["data.js 字段", "totals.volume"],
          ["实验记录", "study.json 的 instances[].volume 求和"],
          ["预期指标", "预期结果指标.json 的 volume 字段"],
          ["源输出", "improved_*.csv 的 volume 列求和"],
        ],
      },
      {
        label: "合计压缩线路",
        value: fmt(DATA.totals.compressedEdges),
        go: "overview|overviewMetrics",
        chain: [
          ["页面展示", "总览指标卡与压缩指令明细"],
          ["data.js 字段", "totals.compressedEdges"],
          ["实验记录", "study.json 的 instances[].compressed_edges 求和"],
          ["源输出", "solution_*.csv 行数"],
        ],
      },
      {
        label: "松弛货量覆盖率",
        value: `${fmt(DATA.totals.coverage, 2)}%`,
        go: "compare|compareSummary",
        chain: [
          ["页面展示", "方案对照覆盖率卡与总览"],
          ["data.js 字段", "totals.coverage 与 totals.reachableVolume"],
          ["实验记录", "study.json 的 reachable_volume 派生"],
          ["论文口径", "论文表 6 覆盖率列"],
        ],
      },
      {
        label: "未达标货量恢复比例",
        value: `${fmt(boundary.recoveredRatio, 2)}%`,
        go: "overview|inputAudit",
        chain: [
          ["页面展示", "总览输入审计卡"],
          ["data.js 字段", "evidence.boundaryMetrics.recoveredRatio"],
          ["派生公式", "totals.volume ÷ 四算例未达标货量合计"],
          ["论文口径", "论文 5.4 节 70.30%"],
        ],
      },
      {
        label: "保守 F₁ 差距界",
        value: `${fmt(boundary.conservativeF1Gap, 2)}%`,
        go: "overview|inputAudit",
        chain: [
          ["页面展示", "总览输入审计卡与边界指标"],
          ["data.js 字段", "evidence.boundaryMetrics.conservativeF1Gap"],
          ["派生公式", "(α × 松弛可恢复货量 − F₁) ÷ (α × 松弛可恢复货量)"],
          ["论文口径", "论文 5.4 节 7.28%"],
        ],
      },
      {
        label: `算例 ${item.id} 第一目标`,
        value: fmt(item.metrics.f1),
        go: "workbench|workbenchResultGrid",
        chain: [
          ["页面展示", "方案工作台结果格与两阶段卡"],
          ["data.js 字段", `instances[${item.id}].metrics.f1`],
          ["实验记录", `study.json instances 中 id=${item.id} 的 f1`],
          ["预期指标", `预期结果指标.json 的 ${item.id}.f1`],
          ["源输出", `预期输出/solution_${item.id}.csv 与 improved_${item.id}.csv 官方重算`],
        ],
      },
      {
        label: `算例 ${item.id} 完整运行时间`,
        value: `${fmt(item.metrics.wallSeconds, 2)} 秒`,
        go: "compare|runtimeCard",
        chain: [
          ["页面展示", "方案对照运行时间卡与证据面板时限利用率"],
          ["data.js 字段", `instances[${item.id}].metrics.wallSeconds`],
          ["实验记录", `study.json 中 id=${item.id} 的 wall_seconds`],
          ["口径说明", "读取输入至官方输出写出的本机单次观测"],
        ],
      },
      {
        label: `算例 ${item.id} 第一阶段 MIP Gap`,
        value: fmt(item.solver.primaryGap),
        go: "workbench|methodDetails",
        chain: [
          ["页面展示", "方案工作台两阶段卡与候选池参数展开"],
          ["data.js 字段", `instances[${item.id}].solver.primaryGap`],
          ["实验记录", `study.json 中 id=${item.id} 的 primary_gap 与 primary_message`],
        ],
      },
      {
        label: "预期 CSV 哈希一致",
        value: `${evidence.hashSummary.passed}/${evidence.hashSummary.checked}`,
        go: "model|evidenceHashGrid",
        chain: [
          ["页面展示", "模型与验收证据面板哈希格"],
          ["data.js 字段", "evidence.hashChecks 逐文件 actualHash 与 expectedHash"],
          ["预期指标", "预期结果指标.json 的 sha256 字段"],
          ["源文件", "预期输出 8 份 CSV 的实际 SHA-256"],
        ],
      },
    ];
  }

  function traceMarkup() {
    const entries = traceEntries();
    return `
      <section class="card card-pad trace-card" id="traceCard" style="margin-top:16px">
        <div class="card-header">
          <div>
            <div class="section-label">NUMBER LINEAGE</div>
            <h3>数字溯源浏览器</h3>
            <p>展开任一关键数字，查看从页面展示到 data.js、实验记录、预期指标与源 CSV 哈希的推导链，并可一键定位页面展示位置。</p>
          </div>
          <span class="chip chip-green">${fmt(entries.length)} 个可溯源数字</span>
        </div>
        <div class="trace-list">
          ${entries
            .map(
              (entry) => `
            <details class="trace-item" data-trace-item>
              <summary><span>${esc(entry.label)}</span><strong>${entry.value}</strong></summary>
              <ol class="trace-chain">
                ${entry.chain.map((step) => `<li><b>${esc(step[0])}</b><span>${esc(step[1])}</span></li>`).join("")}
              </ol>
              <button class="btn btn-secondary btn-compact" data-trace-go="${entry.go}">定位到页面</button>
            </details>`,
            )
            .join("")}
        </div>
      </section>
    `;
  }

  function modelMarkup() {
    const checks = DATA.validationChecks;
    return `
      <div class="page-intro">
        <div>
          <h2>模型解释的是“为什么压缩这几条线路”，而不只是输出一个分数</h2>
          <p>固定路径给出逐边必要阈值，路径池处理共享线路，词典序两阶段模型对齐赛题排名规则；官方模块负责最终网络级重放。</p>
        </div>
        <div class="intro-chips">
          <span class="chip chip-red">路径阈值等价</span>
          <span class="chip chip-green">第一阶段 MIP Gap = 0</span>
          <span class="chip">0 错误 · 0 警告</span>
        </div>
      </div>

      ${evidenceMarkup()}

      <section class="model-grid" id="modelExplanation">
        <article class="card model-card" data-number="01">
          <div class="section-label">FIXED-PATH THRESHOLD</div>
          <h3>把时刻衔接变成最小压缩需求</h3>
          <p>对固定班次序列，中间线路只为赶上下一班截单而压缩，末段线路只为达到目标时刻而压缩。因此单条路径的达标条件是明确的逐边阈值。</p>
          <div class="formula">m̄ₑ = min{mₑ, aₑ − cₑ}<br>dₑ = max{0, aₑ − c<sub>next</sub>}<br>路径达标 ⇔ xₑ ≥ dₑ（∀e ∈ p）</div>
        </article>
        <article class="card model-card" data-number="02">
          <div class="section-label">SHARED-LINE MIP</div>
          <h3>让不同流向共享一次线路激活</h3>
          <p>每条流向至多选择一条候选证明路径；所有路径共同引用全局压缩量。共享线路只支付一次 β，压缩量取被选路径需求的最大值。</p>
          <div class="formula">max W = α Σᵩ vᵩ Σₚ wᵩₚ − β Σₑ zₑ<br>Σₚ wᵩₚ ≤ 1<br>xₑ ≥ dᵩₚₑ wᵩₚ · Σ zₑ ≤ K</div>
        </article>
        <article class="card model-card" data-number="03">
          <div class="section-label">LEXICOGRAPHIC TWO-STAGE</div>
          <h3>先多恢复货量，再把压缩做到最少</h3>
          <p>第一阶段最大化显式净收益 W*=F₁；第二阶段固定 W≥W*，最小化总压缩分钟 F₂。最后再由官方最早到达网络补齐实际新达标流向并复算。</p>
          <div class="formula">Stage 1：max W → W*<br>Stage 2：min Σₑ xₑ，s.t. W ≥ W*<br>Official：逐流向重放最早到达与路径</div>
        </article>
      </section>

      <section class="model-bottom">
        <article class="card interactive-model" id="complementarityPanel">
          <div class="card-header">
            <div>
              <div class="section-label">INTERACTIVE MECHANISM</div>
              <h3>为什么一段压缩可能“单做无效”，两段同时做才恢复？</h3>
              <p>A→B 原到达 20、B→C 截单 15；B→C 原到达 40、目标 35。两段上限均为 5 分钟。</p>
            </div>
          </div>
          <div class="network-demo" aria-label="两段压缩互补性示例">
            <div class="demo-node"><div><strong>A</strong><span>释放 0</span></div></div>
            <div class="demo-edge">
              <div class="demo-edge-bar"><i class="demo-edge-fill" id="demoFill1" style="width:${(state.demo.x1 / 5) * 100}%"></i></div>
              <span>A→B 压缩 <b id="demoText1">${state.demo.x1}</b> 分钟</span>
            </div>
            <div class="demo-node"><div><strong>B</strong><span>截单 15</span></div></div>
            <div class="demo-edge">
              <div class="demo-edge-bar"><i class="demo-edge-fill" id="demoFill2" style="width:${(state.demo.x2 / 5) * 100}%"></i></div>
              <span>B→C 压缩 <b id="demoText2">${state.demo.x2}</b> 分钟</span>
            </div>
            <div class="demo-node"><div><strong>C</strong><span>目标 35</span></div></div>
          </div>
          <div class="slider-grid">
            <div class="slider-control">
              <label for="demoRange1"><span>第一段压缩量</span><output id="demoOutput1">${state.demo.x1} 分钟</output></label>
              <input id="demoRange1" type="range" min="0" max="5" step="1" value="${state.demo.x1}">
            </div>
            <div class="slider-control">
              <label for="demoRange2"><span>第二段压缩量</span><output id="demoOutput2">${state.demo.x2} 分钟</output></label>
              <input id="demoRange2" type="range" min="0" max="5" step="1" value="${state.demo.x2}">
            </div>
          </div>
          <div class="demo-result ${state.demo.x1 === 5 && state.demo.x2 === 5 ? "is-success" : ""}" id="demoResult">
            ${demoResultMarkup()}
          </div>
        </article>

        <div class="stack">
          <article class="card card-pad">
            <div class="card-header">
              <div>
                <div class="section-label">AUDIT CHECKLIST</div>
                <h3>独立复核器检查项</h3>
                <p>四个正式算例全部通过，输出文件为 0 错误、0 警告。</p>
              </div>
              <span class="chip chip-green">PASS</span>
            </div>
            <div class="validation-list">
              ${checks.map((check) => `<div class="validation-item"><span class="validation-check">✓</span><span>${esc(check)}</span></div>`).join("")}
            </div>
          </article>

          <article class="card card-pad">
            <div class="card-header">
              <div>
                <div class="section-label">BOUNDARIES</div>
                <h3>结论适用边界</h3>
                <p>让结果可信，也明确下一步需要什么数据。</p>
              </div>
            </div>
            <ul class="limitation-list">
              ${DATA.limitations.map((item) => `<li>${esc(item)}</li>`).join("")}
            </ul>
          </article>
        </div>
      </section>

      ${traceMarkup()}

      <section class="card card-pad combo-card" id="comboCaseCard" style="margin-top:16px"></section>

      <section class="card export-panel">
        <div>
          <h3>把当前算例的决策证据带走</h3>
          <p>生成一份 Markdown 演示摘要，包含指标、候选规模、容量分布和复核结论。</p>
        </div>
        <button class="btn btn-primary" data-export>导出演示摘要</button>
      </section>
    `;
  }

  function demoResultMarkup() {
    const success = state.demo.x1 === 5 && state.demo.x2 === 5;
    const arrival = 40 - state.demo.x2;
    const connection = state.demo.x1 === 5;
    return success
      ? `<strong>✓ B→C 成功衔接并达标</strong><span>第一段到达 B 为 15，≤ 截单 15；末段到达 C 为 35，≤ 目标 35。</span>`
      : `<strong>× 流向尚未达标</strong><span>第一段到达 B 为 ${20 - state.demo.x1}${connection ? "（可衔接）" : "（晚于截单）"}；末段到达 C 为 ${arrival}（目标 35）。</span>`;
  }

  function bindView() {
    if (state.view === "network") {
      drawNetworkMap();
      bindNetwork();
    }
    if (state.view === "model") {
      bindModelDemo();
      renderComboCard();
      const comboCard = document.getElementById("comboCaseCard");
      if (comboCard) {
        comboCard.addEventListener("change", (event) => {
          const toggle = event.target.closest("[data-combo-toggle]");
          if (!toggle) return;
          state.comboOn[Number(toggle.dataset.comboToggle)] = toggle.checked;
          renderComboCard();
        });
      }
    }
    if (state.view === "stress") bindStress();
    if (state.view === "plan") bindPlan();
  }

  function bindNetwork() {
    const search = document.querySelector("[data-flow-search]");
    if (search) {
      search.addEventListener("input", () => {
        const term = search.value.trim().toLowerCase();
        document.querySelectorAll(".flow-row").forEach((row) => {
          row.hidden = term !== "" && !row.dataset.search.includes(term);
        });
      });
    }
    document.querySelectorAll("[data-layer]").forEach((input) => {
      input.addEventListener("change", () => {
        state.layers[input.dataset.layer] = input.checked;
        networkExplorer?.setLayers(state.layers);
      });
    });
  }

  function selectFlow(flowId) {
    state.flowId = Number(flowId);
    const item = getInstance();
    const flow = getSelectedFlow(item);
    document.querySelectorAll(".flow-row").forEach((row) => {
      row.classList.toggle("is-active", Number(row.dataset.flowId) === Number(flowId));
    });
    const activeRow = document.querySelector(
      `.flow-row[data-flow-id="${Number(flowId)}"]`,
    );
    const list = document.getElementById("flowList");
    if (activeRow && list) {
      const rowRect = activeRow.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      if (rowRect.top < listRect.top) list.scrollTop -= listRect.top - rowRect.top;
      if (rowRect.bottom > listRect.bottom) list.scrollTop += rowRect.bottom - listRect.bottom;
    }
    const inspector = document.getElementById("pathInspector");
    if (inspector) inspector.innerHTML = pathInspectorMarkup(flow, item);
    networkExplorer?.setFlow(flow);
    const mapCard = document.querySelector(".map-card");
    if (mapCard) {
      const top = mapCard.getBoundingClientRect().top + window.scrollY - 88;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }

  function bindModelDemo() {
    const inputs = [
      [document.getElementById("demoRange1"), document.getElementById("demoRange2")],
      [document.getElementById("demoOutput1"), document.getElementById("demoOutput2")],
    ];
    if (!inputs[0][0]) return;
    const update = () => {
      state.demo.x1 = Number(inputs[0][0].value);
      state.demo.x2 = Number(inputs[0][1].value);
      inputs[1][0].textContent = `${state.demo.x1} 分钟`;
      inputs[1][1].textContent = `${state.demo.x2} 分钟`;
      document.getElementById("demoFill1").style.width = `${(state.demo.x1 / 5) * 100}%`;
      document.getElementById("demoFill2").style.width = `${(state.demo.x2 / 5) * 100}%`;
      document.getElementById("demoText1").textContent = state.demo.x1;
      document.getElementById("demoText2").textContent = state.demo.x2;
      const result = document.getElementById("demoResult");
      const success = state.demo.x1 === 5 && state.demo.x2 === 5;
      result.classList.toggle("is-success", success);
      result.innerHTML = demoResultMarkup();
    };
    inputs[0].forEach((input) => input.addEventListener("input", update));
  }

  function startRun() {
    if (state.running) return;
    if (state.view !== "workbench") {
      setView("workbench");
      setTimeout(() => {
        if (state.view === "workbench" && !state.running) startRun();
      }, 320);
      return;
    }
    state.running = true;
    state.runProgress = 0;
    updateRunUI();
    state.timer = setInterval(() => {
      state.runProgress += 1;
      if (state.runProgress >= 5) {
        stopRun(true);
      } else {
        updateRunUI();
      }
    }, 560);
  }

  function updateRunUI() {
    const button = document.querySelector("[data-run-demo]");
    if (!button) return;
    const item = getInstance();
    const metrics = item.metrics;
    const icon = document.querySelector("[data-run-icon]");
    const status = document.querySelector("[data-run-status]");
    const description = document.querySelector("[data-run-description]");
    const runCard = button.closest(".run-card");

    if (runCard) runCard.setAttribute("aria-busy", state.running ? "true" : "false");
    if (icon) icon.textContent = state.running ? "…" : "✓";
    if (status) {
      status.textContent = state.running
        ? `正在执行第 ${Math.min(state.runProgress + 1, 5)} 步`
        : "当前算例已完成官方复算";
    }
    if (description) {
      description.textContent = state.running
        ? "正在演示路径筛选、两阶段优化与路由重放流程。"
        : `完整运行 ${fmt(metrics.wallSeconds, 2)} 秒，结果与论文归档一致。`;
    }
    button.disabled = state.running;
    const buttonLabel = button.querySelector("[data-run-button-label]");
    if (buttonLabel) {
      buttonLabel.textContent = state.running ? "演示进行中" : "重新演示求解过程";
    }

    document.querySelectorAll(".pipeline-step").forEach((step, index) => {
      const done = index < state.runProgress;
      const running = state.running && index === state.runProgress;
      step.classList.toggle("is-done", done);
      step.classList.toggle("is-running", running);
      const marker = step.querySelector(".pipeline-index");
      if (marker) marker.textContent = done ? "✓" : String(index + 1);
    });
  }

  function stopRun(completed) {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    state.running = false;
    state.runProgress = 5;
    if (state.view === "workbench") updateRunUI();
    if (completed) {
      showToast("流程重放完成：归档两阶段状态为 Optimal，官方路由复算 0 错误、0 警告");
    }
  }

  function setInstance(id, targetView) {
    if (state.running) stopRun(false);
    state.instanceId = String(id);
    state.flowId = null;
    state.showAllCompressed = false;
    state.planHub = null;
    state.comboQid = null;
    state.comboOn = null;
    renderInstanceSwitch();
    if (targetView) state.view = targetView;
    renderView();
    announce(`已切换到正式算例 ${state.instanceId}${targetView ? `，${VIEW_META[targetView][1]}` : ""}`);
  }

  function buildReport() {
    const item = getInstance();
    const m = item.metrics;
    const d = item.data;
    const s = item.solver;
    const evidence = DATA.evidence;
    const formula = evidence.formulaChecks.f1;
    const timeCheck = evidence.timeChecks.find((row) => row.id === item.id);
    const topHubs = item.hubCapacity
      .slice(0, 5)
      .map((row) => `${row.hub}（${row.count}/${DATA.params.K}）`)
      .join("、");
    return `# ${DATA.meta.title} · 算例 ${item.id} 演示摘要

> ${DATA.meta.team}｜报名序号 ${DATA.meta.teamNo}｜赛题 2.1

## 数据规模
- 枢纽：${d.hubs}
- 班次：${fmt(d.edges)}
- 流向：${d.commodities}，其中现状未达标 ${d.unattained} 条
- 有效可压边：${fmt(d.compressibleEdges)}

## 最终方案
- 新达标流向：${m.attained} 条
- 恢复货量：${fmt(m.volume)} 单位
- 压缩线路：${m.compressedEdges} 条
- 第一目标 F₁：${fmt(m.f1)}
- 总压缩分钟 F₂：${fmt(m.f2)} 分钟
- 松弛可恢复货量覆盖率：${fmt(m.coverage, 2)}%
- 满载枢纽：${m.saturatedHubs} 个

## 候选池与求解
- 候选路径：${s.paths} 条
- 候选可压边：${s.candidateEdges} 条
- 模型变量 / 约束：${s.variables} / ${s.constraints}
- 第一阶段 MIP Gap：${s.primaryGap}
- 两阶段状态：均为 Optimal

## 压缩集中枢纽
${topHubs}

## 官方复算
- 独立复核错误：0
- 独立复核警告：0
- 原始结果与本机复现 8 份 CSV 逐字节一致
- 单位：货量为脱敏题面单位；时刻与压缩量为分钟

## 数据血缘与当前算例证据
- 四算例预期 CSV 哈希：${evidence.hashSummary.passed}/${evidence.hashSummary.checked} 一致
- 合计 F₁ 恒等式：${fmt(formula.volume)} − ${fmt(formula.beta)} × ${fmt(formula.compressedEdges)} = ${fmt(formula.recomputed)}
- 当前算例运行时间：${fmt(timeCheck.seconds, 2)} 秒，占 ${fmt(timeCheck.limitSeconds)} 秒限时的 ${fmt(timeCheck.utilization, 2)}%
- 边界声明：${evidence.boundary.join(" ")}

## 复现入口
\`python 模型算法与代码复现/源代码/main.py --id ${item.id} --input 模型算法与代码复现/复核输入 --out 输出目录\`
`;
  }

  function csvCell(value) {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }

  function downloadBlob(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function buildSolutionCsv(item) {
    const rows = item.compressedEdges.slice().sort((a, b) => String(a.eid).localeCompare(String(b.eid), undefined, { numeric: true })).map((edge) => [edge.eid, edge.compression].map(csvCell).join(","));
    return ["edge_id,compression", ...rows].join("\r\n") + "\r\n";
  }

  function buildImprovedCsv(item) {
    const rows = item.flows.slice().sort((a, b) => Number(a.qid) - Number(b.qid)).map((flow) => [flow.qid, flow.volume, flow.arrival, flow.pathIds.join(";")].map(csvCell).join(","));
    return ["commodity_id,volume,arrival_time,path_edges", ...rows].join("\r\n") + "\r\n";
  }

  function buildEvidenceJson(item) {
    return JSON.stringify({ meta: DATA.meta, parameters: DATA.params, instance: item, audit: DATA.audit, evidence: DATA.evidence, exportedAt: new Date().toISOString() }, null, 2);
  }

  function openReport() {
    const markdown = buildReport();
    const item = getInstance();
    els.reportPreview.textContent = markdown;
    els.reportLead.textContent = `当前交付包对应正式算例 ${state.instanceId}，数字来自归档输入与预期输出。可下载方案 CSV、恢复流向 CSV 和复核证据 JSON。`;
    els.reportModal.hidden = false;
    els.reportDownload.onclick = () => {
      downloadBlob(`算例${state.instanceId}_Demo演示摘要.md`, markdown, "text/markdown;charset=utf-8");
      showToast(`已生成算例 ${state.instanceId} 的 Markdown 摘要`);
    };
    els.reportSolutionDownload.onclick = () => {
      downloadBlob(`solution_${state.instanceId}.csv`, buildSolutionCsv(item), "text/csv;charset=utf-8");
      showToast(`已导出算例 ${state.instanceId} 的压缩线路 CSV`);
    };
    els.reportImprovedDownload.onclick = () => {
      downloadBlob(`improved_${state.instanceId}.csv`, buildImprovedCsv(item), "text/csv;charset=utf-8");
      showToast(`已导出算例 ${state.instanceId} 的恢复流向 CSV`);
    };
    els.reportEvidenceDownload.onclick = () => {
      downloadBlob(`算例${state.instanceId}_复核证据.json`, buildEvidenceJson(item), "application/json;charset=utf-8");
      showToast(`已导出算例 ${state.instanceId} 的复核证据 JSON`);
    };
    els.reportModalClose.focus();
  }

  function closeReport() {
    els.reportModal.hidden = true;
  }

  function isEditableTarget(target) {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest("input, textarea, select, [contenteditable='true']"),
    );
  }

  function guideFocusableElements() {
    return Array.from(
      els.defenseDock.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
  }

  function bindGlobal() {
    document.querySelectorAll(".nav-item").forEach((button) => {
      button.addEventListener("click", () => setView(button.dataset.view));
    });
    els.instanceSwitch.addEventListener("click", (event) => {
      const button = event.target.closest("[data-instance]");
      if (!button) return;
      if (state.guide.active) {
        showToast("答辩导览固定使用代表算例；退出导览后可自由切换算例", "!");
        return;
      }
      setInstance(button.dataset.instance);
      showToast(`已切换到正式算例 ${button.dataset.instance}`);
    });
    els.root.addEventListener("click", (event) => {
      const pathStep = event.target.closest("[data-path-step]");
      if (pathStep) {
        networkExplorer?.seekStep(pathStep.dataset.pathStep);
        return;
      }
      const ribbonGo = event.target.closest("[data-ribbon-go]");
      if (ribbonGo) {
        setView(ribbonGo.dataset.ribbonGo);
        return;
      }
      const go = event.target.closest("[data-go]");
      if (go) {
        setView(go.dataset.go);
        return;
      }
      const caseOpen = event.target.closest("[data-case-open]");
      if (caseOpen) {
        if (state.guide.active) {
          goToGuideStep(guideStepForView("workbench"));
        } else {
          setInstance(caseOpen.dataset.caseOpen, "workbench");
        }
        return;
      }
      const run = event.target.closest("[data-run-demo]");
      if (run) {
        startRun();
        return;
      }
      const flow = event.target.closest("[data-flow-id]");
      if (flow) {
        selectFlow(flow.dataset.flowId);
        return;
      }
      const scenario = event.target.closest("[data-sensitivity]");
      if (scenario) {
        state.sensitivityKey = scenario.dataset.sensitivity;
        renderView();
        showToast(`已载入 ${DATA.sensitivity.find((row) => row.key === state.sensitivityKey).label} 实验`);
        return;
      }
      const stressMode = event.target.closest("[data-stress-mode]");
      if (stressMode) {
        state.stress.mode = stressMode.dataset.stressMode;
        state.stress.value = 0;
        state.stress.edgeId = null;
        renderView();
        return;
      }
      const planHub = event.target.closest("[data-plan-hub]");
      if (planHub) {
        const hub = planHub.dataset.planHub || null;
        state.planHub = state.planHub === hub ? null : hub;
        renderView();
        return;
      }
      const traceGo = event.target.closest("[data-trace-go]");
      if (traceGo) {
        const [view, target] = traceGo.dataset.traceGo.split("|");
        setView(view);
        requestAnimationFrame(() => {
          const node = document.getElementById(target);
          if (!node) return;
          node.classList.remove("is-evidence-highlight");
          void node.offsetWidth;
          node.classList.add("is-evidence-highlight");
          node.scrollIntoView({ block: "center", behavior: "smooth" });
        });
        return;
      }
      const comboCase = event.target.closest("[data-combo-case]");
      if (comboCase) {
        state.comboQid = Number(comboCase.dataset.comboCase);
        state.comboOn = null;
        renderComboCard();
        return;
      }
      const scatterPoint = event.target.closest("[data-scatter-point]");
      if (scatterPoint) {
        setInstance(scatterPoint.dataset.scatterInstance, "network");
        selectFlow(scatterPoint.dataset.scatterPoint);
        return;
      }
      const toggleCompressed = event.target.closest("[data-toggle-compressed]");
      if (toggleCompressed) {
        state.showAllCompressed = !state.showAllCompressed;
        renderView();
        announce(state.showAllCompressed ? "已展开全部压缩线路" : "已收起压缩线路列表");
        return;
      }
      if (event.target.closest("[data-export]")) openReport();
    });
    els.root.addEventListener("keydown", (event) => {
      const step = event.target.closest("[data-path-step]");
      if (step && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        networkExplorer?.seekStep(step.dataset.pathStep);
        return;
      }
      if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-case-open]")) {
        event.preventDefault();
        setInstance(event.target.dataset.caseOpen, "workbench");
      }
    });
    els.mobileMenu.addEventListener("click", openSidebar);
    els.sidebarClose.addEventListener("click", closeSidebar);
    els.scrim.addEventListener("click", closeSidebar);
    els.faqSideBtn.addEventListener("click", openFaq);
    els.faqMobileBtn.addEventListener("click", openFaq);
    els.faqClose.addEventListener("click", () => closeFaq());
    els.faqBackdrop.addEventListener("click", () => closeFaq());
    els.faqList.addEventListener("click", (event) => {
      const evidenceButton = event.target.closest("[data-faq-evidence]");
      if (evidenceButton && !state.faq.navigating) {
        navigateToFaqEvidence(evidenceButton.dataset.faqEvidence);
      }
    });
    els.defenseStartBtn.addEventListener("click", () => {
      if (state.guide.active) exitDefenseMode();
      else startDefenseMode();
    });
    els.defenseDock.addEventListener("click", (event) => {
      if (!state.guide.active) return;
      if (event.target.closest("[data-guide-faq]")) {
        openFaq();
        return;
      }
      if (event.target.closest("[data-guide-exit]")) {
        exitDefenseMode();
        return;
      }
      if (event.target.closest("[data-guide-prev]")) {
        goToGuideStep(state.guide.index - 1);
        return;
      }
      if (event.target.closest("[data-guide-next]")) {
        const steps = guideSteps();
        if (state.guide.index === steps.length - 1) exitDefenseMode();
        else goToGuideStep(state.guide.index + 1);
        return;
      }
      const stepButton = event.target.closest("[data-guide-step]");
      if (stepButton) goToGuideStep(Number(stepButton.dataset.guideStep));
    });
    els.quickRunBtn.addEventListener("click", startRun);
    els.reportModalClose.addEventListener("click", closeReport);
    els.reportCancel.addEventListener("click", closeReport);
    els.reportModal.addEventListener("click", (event) => {
      if (event.target === els.reportModal) closeReport();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (state.faq.open) {
          closeFaq();
          return;
        }
        if (!els.reportModal.hidden) {
          closeReport();
          return;
        }
        if (els.sidebar.classList.contains("is-open")) {
          closeSidebar();
          return;
        }
        if (state.guide.active) exitDefenseMode();
        return;
      }
      if (state.faq.open && event.key === "Tab") {
        const focusable = faqFocusableElements();
        if (!focusable.length) {
          event.preventDefault();
          els.faqDrawer.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const activeIndex = focusable.indexOf(active);
        if (activeIndex === -1) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (
        state.guide.active &&
        els.reportModal.hidden &&
        !state.faq.open &&
        event.key === "Tab"
      ) {
        const focusable = guideFocusableElements();
        if (!focusable.length) {
          event.preventDefault();
          els.defenseDock.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const activeIndex = focusable.indexOf(active);
        if (activeIndex === -1) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (
        !state.guide.active ||
        state.faq.open ||
        !els.reportModal.hidden ||
        isEditableTarget(event.target)
      ) {
        return;
      }
      if (event.key === "ArrowLeft" && !event.repeat) {
        event.preventDefault();
        if (state.guide.index > 0) goToGuideStep(state.guide.index - 1);
      } else if (event.key === "ArrowRight" && !event.repeat) {
        event.preventDefault();
        const steps = guideSteps();
        if (state.guide.index === steps.length - 1) exitDefenseMode();
        else goToGuideStep(state.guide.index + 1);
      }
    });
  }

  function init() {
    els.sidebar = document.getElementById("sidebar");
    els.scrim = document.getElementById("sidebarScrim");
    els.mobileMenu = document.getElementById("mobileMenu");
    els.sidebarClose = document.getElementById("sidebarClose");
    els.root = document.getElementById("viewRoot");
    els.toastRegion = document.getElementById("toastRegion");
    els.liveStatus = document.getElementById("liveStatus");
    els.instanceSwitch = document.getElementById("instanceSwitch");
    els.eyebrow = document.getElementById("pageEyebrow");
    els.pageTitle = document.getElementById("pageTitle");
    els.quickRunBtn = document.getElementById("quickRunBtn");
    els.defenseStartBtn = document.getElementById("defenseStartBtn");
    els.defenseDock = document.getElementById("defenseDock");
    els.faqSideBtn = document.getElementById("faqSideBtn");
    els.faqMobileBtn = document.getElementById("faqMobileBtn");
    els.faqBackdrop = document.getElementById("faqBackdrop");
    els.faqDrawer = document.getElementById("faqDrawer");
    els.faqClose = document.getElementById("faqClose");
    els.faqList = document.getElementById("faqList");
    els.reportModal = document.getElementById("reportModal");
    els.reportModalClose = document.getElementById("reportModalClose");
    els.reportCancel = document.getElementById("reportCancel");
    els.reportDownload = document.getElementById("reportDownload");
    els.reportSolutionDownload = document.getElementById("reportSolutionDownload");
    els.reportImprovedDownload = document.getElementById("reportImprovedDownload");
    els.reportEvidenceDownload = document.getElementById("reportEvidenceDownload");
    els.reportPreview = document.getElementById("reportPreview");
    els.reportLead = document.getElementById("reportModalLead");
    bindGlobal();
    renderView();
    window.__DEMO_INTERACTIVE_MS = performance.now();
    performance.mark("demo-interactive");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();


