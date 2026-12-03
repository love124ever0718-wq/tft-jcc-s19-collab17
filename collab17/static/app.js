/**
 * Life OS · Auto Chess — 合奏十七 · 演武堂 (S19 棱彩音乐盛典)
 * 前端交互主控制器：
 * 1. 两键速锁 S19 全部 40 组【合奏】组合（支持所见弈子交集收敛与外号检索）
 * 2. 动态展示「Lv6 3合奏过渡 -> Lv9 满9羁绊秒锁史密奇 -> Lv10 娑娜+史密奇+3合奏三向Flex」
 * 3. 实时配阵验算沙盘（自由上下阵、转职纹章开关、娑娜客串乐队切换、差1羁绊智能提示）
 * 4. 与「枰间留痕」双向实时互通（共享 chronicle.json、段位胜点、弈事手札_S19.md、小北专栏与主题设置）
 */

(function () {
  "use strict";

  const Engine = window.Collab17Engine;
  const DB = Engine.DB;

  // 与「枰间留痕」共享同一浏览器主题键与本地兜底键
  const LS_THEME_KEY = "life_os_autochess_theme";
  const LS_CHRONICLE_FALLBACK = "life_os_autochess_s19_state_v1";
  const LS_PRACTICE_FALLBACK = "life_os_collab17_practice_v1";
  const LS_HUD_MODE_KEY = "life_os_collab17_hud_mode_v1";
  const LS_CUSTOM_CODES_KEY = "life_os_collab17_custom_codes_v1";

  const MOODS = [
    { id: "clear", short: "澄明", desc: "思路清楚，顺势而为，进退有据" },
    { id: "flow", short: "尽兴", desc: "听曲赏局，享受混音与变阵之趣" },
    { id: "explore", short: "求索", desc: "练习合奏十七过渡与解锁节奏，不计一时名次" },
    { id: "wavering", short: "微澜", desc: "搜牌略急或变阵犹疑，节奏偶有凌乱" },
    { id: "fatigued", short: "倦怠", desc: "神思疲乏仍惯性开局，宜阖枰小憩" },
  ];

  const DURATION_BY_PLACE = {
    1: 38,
    2: 36,
    3: 34,
    4: 32,
    5: 29,
    6: 27,
    7: 24,
    8: 21,
  };

  const MAJOR_TIERS = [
    "未定级",
    "黑铁",
    "黄铜",
    "白银",
    "黄金",
    "铂金",
    "翡翠",
    "钻石",
    "超凡大师",
    "傲世宗师",
    "最强王者",
  ];
  const NO_SUB_MAJORS = ["未定级", "超凡大师", "傲世宗师", "最强王者"];
  const SUB_TIERS = [
    { value: "IV", label: "IV (4)" },
    { value: "III", label: "III (3)" },
    { value: "II", label: "II (2)" },
    { value: "I", label: "I (1)" },
  ];

  const EMBLEM_OPTIONS = [
    { id: "DA_Jazz19", label: "爵士转" },
    { id: "DA_Juggernaut19", label: "主宰转" },
    { id: "DA_Swiftstriker19", label: "迅击转" },
    { id: "DA_Mosher19", label: "舞者转" },
    { id: "DA_Bodyguard19", label: "护卫转" },
    { id: "DA_Heartsteel19", label: "心之钢转" },
    { id: "DA_Choreographer19", label: "编舞转" },
    { id: "DA_KDA19", label: "K/DA转" },
    { id: "DA_Hitmaker19", label: "制作人转" },
    { id: "DA_Collab19", label: "合奏转" },
  ];

  // 应用全局状态
  let serverOnline = false;
  let chronicleState = {
    profile: { defaultMode: "排位", currentTier: "白银 I", currentLp: 0, customLineups: [] },
    entries: [],
    insights: [],
  };
  let practiceMeta = {
    activeSession: {
      lockedGroupId: 36,
      equipBias: "balanced",
      selectedVariantId: "standard_jazz17",
      emblems: [],
      inspirationCount: 0,
    },
    recordsByEntryId: {},
    bookmarks: [],
  };
  let tacticsLive = {
    syncedAt: null,
    totalEntries: DB.totalMatchesSampled || 0,
    collabStatsByGroup: {},
    unitStats: {},
  };
  let lindoS19Articles = [];

  // 界面态
  let activeTab = "blueprint";
  const planCache = new Map();
  let currentPlan = null;

  // 单屏实战模式（Mobile HUD）态
  let hudMode = false;
  let hudStage = "lv9";
  let selectedLv9RouteId = "standard_lv9";
  let teamCodeStage = "lv9";
  let hudDrawerOpen = false;
  let hudSearchQuery = "";
  const hudCheckedUnits = new Set();
  let latestSheetDataUrl = "";

  // 速锁器筛选态
  let seenUnits = new Set();
  let unitSearchQuery = "";
  let groupTierFilter = "all";
  let groupSortBy = "tier";

  // 沙盘态
  let sandboxBoard = [];
  let sandboxEmblems = [];
  let sandboxSonaBand = "auto";
  let sandboxAssume2Star = true;
  let sandboxPoolTab = "recommended";
  let sandboxPoolQuery = "";

  // 落笔表单态
  let logDraft = {
    placement: 1,
    mood: "clear",
    historyScope: "collab",
    customTierMode: false,
    lpManuallyEdited: false,
  };

  function parseTierString(tierStr) {
    const raw = (tierStr || "黄金 IV").trim();
    for (const m of NO_SUB_MAJORS) {
      if (raw === m || raw.startsWith(m + " ")) {
        return { major: m, sub: "IV", isCustom: false, raw };
      }
    }
    const parts = raw.split(/\s+/);
    const arabToRoman = { "4": "IV", "3": "III", "2": "II", "1": "I" };
    const subNorm = arabToRoman[parts[1]] || parts[1];
    if (
      MAJOR_TIERS.includes(parts[0]) &&
      SUB_TIERS.some((s) => s.value === subNorm)
    ) {
      return { major: parts[0], sub: subNorm, isCustom: false, raw };
    }
    if (MAJOR_TIERS.includes(parts[0]) && parts.length === 1) {
      return { major: parts[0], sub: "IV", isCustom: false, raw };
    }
    return { major: "黄金", sub: "IV", isCustom: Boolean(raw), raw };
  }

  function syncSubTierVisibility() {
    const major = $("logMajorTierSelect")?.value || "黄金";
    const hideSub = NO_SUB_MAJORS.includes(major);
    $("logSubTierSelect")?.classList.toggle("hidden", hideSub);
    $("tierSelectRow")?.classList.toggle("single-col", hideSub);
  }

  function applyTierModeUI(customMode) {
    logDraft.customTierMode = customMode;
    $("tierSelectRow")?.classList.toggle("hidden", customMode);
    $("logCustomTierInput")?.classList.toggle("hidden", !customMode);
    const btn = $("btnToggleCustomTier");
    if (btn) {
      btn.textContent = customMode ? "切回下拉选择 ▴" : "手写自定义 ▾";
    }
  }

  function syncTierControlsFromProfile() {
    const curTier = chronicleState.profile?.currentTier || "黄金 IV";
    const curLp = Number(chronicleState.profile?.currentLp ?? 0);
    const parsed = parseTierString(curTier);
    if ($("logMajorTierSelect")) {
      $("logMajorTierSelect").value = parsed.major;
    }
    if ($("logSubTierSelect")) {
      $("logSubTierSelect").value = parsed.sub;
    }
    if ($("logCustomTierInput")) {
      $("logCustomTierInput").value = curTier;
    }
    syncSubTierVisibility();
    applyTierModeUI(parsed.isCustom);

    if ($("logCurrentLpInput") && !logDraft.lpManuallyEdited) {
      $("logCurrentLpInput").value = isNaN(curLp) ? 0 : curLp;
    }
  }

  function composeSelectedTier() {
    if (logDraft.customTierMode) {
      return ($("logCustomTierInput")?.value || "").trim() || "黄金 IV";
    }
    const major = $("logMajorTierSelect")?.value || "黄金";
    if (NO_SUB_MAJORS.includes(major)) return major;
    const sub = $("logSubTierSelect")?.value || "IV";
    return `${major} ${sub}`;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function formatLocalInputTime(d = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  }

  // ==================== 数据同步与持久化 ====================

  async function bootstrapData(silent = false) {
    try {
      const resp = await fetch("/api/bootstrap", { cache: "no-store" });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const data = await resp.json();
      serverOnline = true;
      if (data.chronicle) {
        chronicleState = data.chronicle;
        localStorage.setItem(LS_CHRONICLE_FALLBACK, JSON.stringify(chronicleState));
      }
      if (data.practice) {
        practiceMeta = {
          ...practiceMeta,
          ...data.practice,
          activeSession: {
            ...practiceMeta.activeSession,
            ...(data.practice.activeSession || {}),
          },
        };
        localStorage.setItem(LS_PRACTICE_FALLBACK, JSON.stringify(practiceMeta));
      }
      if (data.tactics) {
        tacticsLive = data.tactics;
      }
      if (Array.isArray(data.lindoS19)) {
        lindoS19Articles = data.lindoS19;
      }
      if (data.chronicleUrl) {
        $("linkChronicleApp").href = data.chronicleUrl;
      }
      updateSyncUI(true, data.chronicleAppRunning);
    } catch (_) {
      serverOnline = false;
      try {
        const cRaw = localStorage.getItem(LS_CHRONICLE_FALLBACK);
        if (cRaw) chronicleState = JSON.parse(cRaw);
        const pRaw = localStorage.getItem(LS_PRACTICE_FALLBACK);
        if (pRaw) practiceMeta = { ...practiceMeta, ...JSON.parse(pRaw) };
      } catch (e) {
        // ignore
      }
      updateSyncUI(false, false);
      if (window.location.hostname.endsWith("github.io")) {
        $("linkChronicleApp").href = "../chronicle/";
      }
    }

    if (!silent) {
      syncTierControlsFromProfile();
      recomputeAndRenderAll(true);
    } else {
      syncTierControlsFromProfile();
      renderChronicleTab();
    }
  }

  function updateSyncUI(online, chroniclePeerRunning) {
    const badge = $("syncBadge");
    const txt = $("syncText");
    if (online) {
      badge.classList.remove("offline");
      txt.textContent = chroniclePeerRunning
        ? "已与枰间留痕双端实时互通"
        : "已连结共享卷宗 (chronicle.json)";
    } else {
      badge.classList.add("offline");
      txt.textContent = "浏览器本地演武模式";
    }

    const totalMatches = tacticsLive.totalEntries || DB.totalMatchesSampled || 0;
    $("tacticsSyncMeta").textContent = totalMatches
      ? `Tactics.tools S19 样本：${Number(totalMatches).toLocaleString()} 局`
      : "Tactics.tools S19 静态图谱已载入";
  }

  async function persistSession() {
    localStorage.setItem(LS_PRACTICE_FALLBACK, JSON.stringify(practiceMeta));
    if (!serverOnline) return;
    try {
      await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activeSession: practiceMeta.activeSession }),
      });
    } catch (_) {
      // ignore transient network error
    }
  }

  function getGroupLiveStats(groupId) {
    const fromLive =
      tacticsLive.collabStatsByGroup?.[String(groupId)] ||
      tacticsLive.collabStatsByGroup?.[groupId];
    if (fromLive && fromLive.tier3) return fromLive;
    const grp = DB.collabGroups.find((g) => g.id === Number(groupId));
    return grp?.stats || {};
  }

  // ==================== 主题切换 ====================

  function initTheme() {
    const saved = localStorage.getItem(LS_THEME_KEY) || "paper";
    applyTheme(saved);
    $("btnTheme").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      applyTheme(cur === "night" ? "paper" : "night");
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(LS_THEME_KEY, theme);
    $("themeLabel").textContent = theme === "night" ? "宣纸 · 昼" : "夜阑 · 暮";
    const hudThemeBtn = $("hudBtnTheme");
    if (hudThemeBtn) {
      hudThemeBtn.textContent = theme === "night" ? "宣纸" : "夜阑";
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "night" ? "#161513" : "#f5f2ea");
    }
  }

  // ==================== 通用 UI 构件（棋子卡 / 羁绊芯片 / 解锁说明） ====================

  function renderUnitTileHtml(uid, groupSet, options = {}) {
    const u = DB.units[uid];
    if (!u) return "";
    const isCollab = uid === "DA_Sona19" || (groupSet && groupSet.has(uid));
    const shortName = Engine.getShortName(uid);
    const traitNames = u.traits
      .filter((t) => t !== "DA_Collab19")
      .map((t) => DB.traits[t]?.name || t)
      .join(" · ");
    const unlockMark = u.unlock ? "*" : "";
    const clickableCls = options.clickable ? "clickable" : "";
    const unlockTip = u.unlock
      ? `\n解锁条件${u.unlock.minLevel ? `(${u.unlock.minLevel}级)` : ""}：${u.unlock.conditions.join("；")}`
      : "";
    const itemsTip =
      u.stats?.topItems?.length > 0
        ? `\nTactics热门出装：${u.stats.topItems.slice(0, 3).join("、")}`
        : "";

    return `
      <div class="unit-tile cost-${u.cost} ${isCollab ? "is-collab" : ""} ${clickableCls}"
           data-uid="${escapeHtml(uid)}"
           title="${escapeHtml(`${u.name} (${u.cost}费 · ${u.role})\n羁绊：${traitNames}${isCollab ? " · 合奏" : ""}${unlockTip}${itemsTip}`)}">
        ${isCollab ? `<span class="unit-collab-ribbon">合奏</span>` : ""}
        <span class="unit-cost-tag mono">${u.cost}${unlockMark}</span>
        <div class="unit-avatar-wrap">
          <img src="${escapeHtml(u.face)}" alt="${escapeHtml(u.name)}" loading="lazy"
               onerror="this.style.display='none';this.parentElement.textContent='${escapeHtml(shortName.slice(0, 2))}';" />
        </div>
        <span class="unit-name">${escapeHtml(shortName)}</span>
        <span class="unit-subtraits">${escapeHtml(traitNames)}</span>
      </div>
    `;
  }

  function renderTraitsHtml(evalRes) {
    return evalRes.activeTraits
      .map((t) => {
        const isCollab = t.id === "DA_Collab19";
        const suffix = t.isUnique
          ? ""
          : t.isStarBased
          ? ` ${t.count}★/${t.activeTier}★`
          : ` ${t.count}/${t.activeTier}`;
        return `<span class="trait-pill style-${t.style} ${t.isUnique ? "unique" : ""} ${
          isCollab ? "pin-collab" : ""
        }" title="${escapeHtml(DB.traits[t.id]?.desc || "")}">${escapeHtml(
          t.name
        )}${escapeHtml(suffix)}</span>`;
      })
      .join("");
  }

  function renderUnlocksHtml(evalRes) {
    if (!evalRes.unlockTasks || evalRes.unlockTasks.length === 0) return "";
    return evalRes.unlockTasks
      .map((tk) => {
        const lvl = tk.minLevel ? `${tk.minLevel}级起 · ` : "";
        return `<div class="unlock-note-item"><strong>🔓 解锁【${escapeHtml(
          tk.name
        )}】(${tk.cost}费)：</strong>${escapeHtml(lvl + tk.conditions.join(" ＋ "))}</div>`;
      })
      .join("");
  }

  function renderMetricsHtml(evalRes, stageType) {
    const chips = [];
    if (evalRes.isCollab3Active) {
      chips.push(`<span class="metric-chip good">✓ ${evalRes.collabCount} 合奏已点亮</span>`);
    } else {
      chips.push(`<span class="metric-chip warn">合奏 ${evalRes.collabCount}/3</span>`);
    }

    const smeechCls =
      stageType === "early"
        ? ""
        : evalRes.nonUniqueActiveCount >= 9
        ? "good"
        : "warn";
    const smeechSuffix =
      stageType === "lv9" && evalRes.nonUniqueActiveCount >= 9
        ? " · 必出史密奇"
        : "";
    chips.push(
      `<span class="metric-chip ${smeechCls}">非单人羁绊：${evalRes.nonUniqueActiveCount} 项${smeechSuffix}</span>`
    );

    if (evalRes.jazzBonus.activeTier > 0) {
      chips.push(
        `<span class="metric-chip gold">${evalRes.jazzBonus.activeTier}爵士增益：+${evalRes.jazzBonus.hpPct}%生命 / +${evalRes.jazzBonus.daPct}%增伤</span>`
      );
    }
    return chips.join("");
  }

  // ==================== 常驻锁定合奏条 ====================

  function renderPinnedLockBar() {
    const gid = Number(practiceMeta.activeSession.lockedGroupId) || 36;
    const grp = Engine.GROUP_INDEX.find((g) => g.id === gid) || Engine.GROUP_INDEX[0];

    $("pinnedGroupCode").textContent = grp.code;
    const tierEl = $("pinnedGroupTier");
    tierEl.textContent = grp.meta.tierLabel;
    tierEl.className = `tier-pill ${grp.meta.badgeTone}`;

    const pills = grp.unitIds.map((uid) => {
      const u = DB.units[uid];
      return `
        <span class="mini-unit-pill cost-${u.cost}" title="${escapeHtml(u.name)} (${u.cost}费)">
          <img src="${escapeHtml(u.face)}" alt="${escapeHtml(u.name)}" loading="lazy" onerror="this.style.display='none'" />
          <span>${escapeHtml(Engine.getShortName(uid))}${u.unlock ? "*" : ""}</span>
        </span>
      `;
    });
    const sona = DB.units.DA_Sona19;
    pills.push(`
      <span class="mini-unit-pill cost-7" title="7费娑娜固定拥有【合奏】羁绊">
        <img src="${escapeHtml(sona.face)}" alt="娑娜" loading="lazy" onerror="this.style.display='none'" />
        <span>+ 娑娜(7费)</span>
      </span>
    `);
    $("pinnedGroupUnits").innerHTML = pills.join("");

    renderInspirationTracker();
  }

  function renderInspirationTracker() {
    const cnt = Math.max(0, Math.min(30, Number(practiceMeta.activeSession.inspirationCount) || 0));
    const pct = Math.min(100, Math.round((cnt / 20) * 100));
    const done = cnt >= 20;
    $("inspCounterText").textContent = done ? `${cnt} / 20 (已就绪✓)` : `${cnt} / 20`;
    $("inspCounterText").classList.toggle("done", done);
    $("inspBarFill").style.width = `${pct}%`;
    $("inspBarFill").classList.toggle("done", done);
    const hudInsp = $("hudInspCount");
    if (hudInsp) {
      hudInsp.textContent = done ? `${cnt}/20✓` : `${cnt}/20`;
    }
  }

  // ==================== 视图1：本局推演 · 过渡与十七 Flex ====================

  function getCachedPlan(groupId, equipBias) {
    const key = `${groupId}_${equipBias}`;
    if (!planCache.has(key)) {
      planCache.set(key, Engine.generateFullPlan(groupId, { equipBias }));
    }
    return planCache.get(key);
  }

  function renderBlueprintTab() {
    const gid = Number(practiceMeta.activeSession.lockedGroupId) || 36;
    const bias = practiceMeta.activeSession.equipBias || "balanced";
    currentPlan = getCachedPlan(gid, bias);

    const grp = currentPlan.group;
    const gSet = new Set(grp.unitIds);
    const liveSt = getGroupLiveStats(gid);

    $("bpGroupTitle").textContent = `第 ${grp.code} 组合奏 · 演武路线总纲`;
    if (liveSt?.tier3?.place) {
      $("bpTacticsStat").textContent = `Tactics 3合奏：均顺 ${liveSt.tier3.place.toFixed(
        2
      )} · 前四 ${liveSt.tier3.top4.toFixed(1)}% · 登顶 ${liveSt.tier3.won.toFixed(1)}%`;
    } else {
      $("bpTacticsStat").textContent = `${currentPlan.meta.tierLabel}`;
    }
    $("bpSummaryHeadline").textContent = currentPlan.summaryHeadline;

    document.querySelectorAll("#equipBiasGroup .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.bias === bias);
    });

    // 代持人提示
    $("holderApBadge").textContent = `前期法装代持：${
      DB.units[currentPlan.holders.ap]?.name || "法师卡"
    }`;
    $("holderAdBadge").textContent = `前期物理代持：${
      DB.units[currentPlan.holders.ad]?.name || "射手/战士"
    }`;
    $("holderTankBadge").textContent = `前期肉装代持：${
      DB.units[currentPlan.holders.tank]?.name || "前排主坦"
    }`;

    const midBridges = currentPlan.holders.midBridges.map((u) => DB.units[u].name);
    $("midBridgeHint").textContent =
      midBridges.length > 0
        ? `本组合奏自带 4 费桥梁：【${midBridges.join(" / ")}】，4 阶段搜到可直接稳血锁节奏！`
        : "中期 4 阶段推荐桥梁：蕾欧娜 + 梅尔 / 盖伦 / 金克丝，稳血上 9 解锁史密奇。";

    // Stage 1: Lv6
    const sEarly = currentPlan.stages.earlyLv6;
    $("earlyStageTitle").textContent = sEarly.title;
    $("earlyStageSubtitle").textContent = sEarly.subtitle;
    $("earlyMetricsRow").innerHTML = renderMetricsHtml(sEarly.eval, "early");
    $("earlyBoardGrid").innerHTML = sEarly.eval.unitIds
      .map((u) => renderUnitTileHtml(u, gSet))
      .join("");
    $("earlyTraitsWrap").innerHTML = renderTraitsHtml(sEarly.eval);
    $("earlyUnlocksWrap").innerHTML = renderUnlocksHtml(sEarly.eval);

    // Stage 2: Lv9（支持双路线：方案A 高费稳血 / 方案B 零5费保底解锁）
    renderLv9RouteSection();

    // Stage 3: Lv10 3 Variants
    renderEndgameVariantSection();
  }

  function getActiveLv9Route() {
    if (!currentPlan) return null;
    const routes = currentPlan.stages.midLv9.routes || [];
    return (
      routes.find((r) => r.id === selectedLv9RouteId) ||
      routes[0] || {
        id: "standard_lv9",
        tag: "方案A · 高费稳血",
        title: currentPlan.stages.midLv9.title,
        desc: currentPlan.stages.midLv9.subtitle,
        eval: currentPlan.stages.midLv9.eval,
      }
    );
  }

  function renderLv9RouteSection() {
    if (!currentPlan) return;
    const gSet = new Set(currentPlan.group.unitIds);
    const routes = currentPlan.stages.midLv9.routes || [];
    const activeRoute = getActiveLv9Route();

    const tabsWrap = $("lv9RouteTabs");
    if (tabsWrap && routes.length > 0) {
      tabsWrap.innerHTML = routes
        .map(
          (r) => `
          <button type="button" class="lv9-route-btn ${
            r.id === activeRoute.id ? "active" : ""
          }" data-lv9-route="${escapeHtml(r.id)}">
            <span class="route-kicker">${escapeHtml(r.tag)}</span>
            <span class="route-title">${escapeHtml(r.title)}</span>
          </button>
        `
        )
        .join("");
      tabsWrap.querySelectorAll("[data-lv9-route]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedLv9RouteId = btn.dataset.lv9Route;
          renderLv9RouteSection();
          if (hudMode) renderMobileHud();
        });
      });
    }

    $("midStageTitle").textContent = activeRoute.title;
    $("midStageSubtitle").textContent = activeRoute.desc;
    $("midMetricsRow").innerHTML = renderMetricsHtml(activeRoute.eval, "lv9");
    $("midBoardGrid").innerHTML = activeRoute.eval.unitIds
      .map((u) => renderUnitTileHtml(u, gSet))
      .join("");
    $("midTraitsWrap").innerHTML = renderTraitsHtml(activeRoute.eval);
    $("midUnlocksWrap").innerHTML = renderUnlocksHtml(activeRoute.eval);
  }

  function renderEndgameVariantSection() {
    if (!currentPlan) return;
    const gSet = new Set(currentPlan.group.unitIds);
    const variants = currentPlan.endgameVariants;
    let activeVar =
      variants.find((v) => v.id === practiceMeta.activeSession.selectedVariantId) ||
      variants[0];

    $("variantTabs").innerHTML = variants
      .map((v) => {
        const pairStr = v.collabPair.map((u) => Engine.getShortName(u)).join("+");
        return `
          <button type="button" class="variant-tab-btn ${
            v.id === activeVar.id ? "active" : ""
          }" data-var-id="${escapeHtml(v.id)}">
            <span class="variant-tab-kicker">${escapeHtml(v.tag)} ｜ 娑娜+${escapeHtml(
          pairStr
        )} (3合奏)</span>
            <span class="variant-tab-title">${escapeHtml(v.title)}</span>
          </button>
        `;
      })
      .join("");

    $("variantTabs")
      .querySelectorAll(".variant-tab-btn")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          practiceMeta.activeSession.selectedVariantId = btn.dataset.varId;
          persistSession();
          renderEndgameVariantSection();
        });
      });

    $("endgameVariantDesc").textContent = activeVar.desc;
    $("endgameMetricsRow").innerHTML = renderMetricsHtml(activeVar.eval, "lv10");

    $("sonaProducerBanner").innerHTML = `
      <strong>🎹 娑娜登场【音乐总监】推荐客串：【${escapeHtml(
        activeVar.eval.sonaBandName || "K/DA"
      )}】</strong>
      <span>— ${escapeHtml(activeVar.eval.sonaBandReason)}</span>
    `;

    // 排序：双7费与5费置前，方便一眼看清主C主坦与合奏挂件
    const sortedEndgameUnits = [...activeVar.eval.unitIds].sort((a, b) => {
      const ca = DB.units[a].cost;
      const cb = DB.units[b].cost;
      if (cb !== ca) return cb - ca;
      return (gSet.has(b) ? 1 : 0) - (gSet.has(a) ? 1 : 0);
    });

    $("endgameBoardGrid").innerHTML = sortedEndgameUnits
      .map((u) => renderUnitTileHtml(u, gSet))
      .join("");
    $("endgameTraitsWrap").innerHTML = renderTraitsHtml(activeVar.eval);
    $("endgameUnlocksWrap").innerHTML = renderUnlocksHtml(activeVar.eval);

    // 保底替补双挂件提示
    if (currentPlan.lowCostBackupPairs.length > 0) {
      const items = currentPlan.lowCostBackupPairs
        .map((bp) => {
          const names = bp.pair
            .map((u) => `${DB.units[u].name}(${DB.units[u].cost}费)`)
            .join(" + ");
          return `<li>先留 <strong>${escapeHtml(
            names
          )}</strong> 配娑娜开 3 合奏（仍保持 ${bp.nonUniqueCount} 项非单人羁绊，娑娜客串${escapeHtml(
            bp.sonaBandName
          )}）</li>`;
        })
        .join("");
      $("backupPairsBox").innerHTML = `
        <strong>💡 刚上 10 级未D到高费合奏卡时的保底 3 合奏方案：</strong>
        <ul style="margin:5px 0 0;padding-left:18px;">${items}</ul>
      `;
    } else {
      $("backupPairsBox").innerHTML = `<strong>💡 本组合奏双挂件均为中低费易得卡，上 10 即可无痛直开 3 合奏！</strong>`;
    }
  }

  // ==================== 视图2：合奏组合选项卡（40组图谱与两键速锁） ====================

  function getMatchingGroupsForSeen(seenSet) {
    if (seenSet.size === 0) return Engine.GROUP_INDEX;
    return Engine.GROUP_INDEX.filter((g) => {
      for (const uid of seenSet) {
        if (!g.unitIds.includes(uid)) return false;
      }
      return true;
    });
  }

  function renderPickerTab() {
    const matchingBySeen = getMatchingGroupsForSeen(seenUnits);
    const possibleUnitIds = new Set();
    matchingBySeen.forEach((g) => g.unitIds.forEach((u) => possibleUnitIds.add(u)));

    // 已选所见合奏条
    const seenBar = $("selectedSeenBar");
    if (seenUnits.size > 0) {
      seenBar.classList.remove("hidden");
      $("selectedSeenChips").innerHTML = [...seenUnits]
        .map(
          (uid) =>
            `<button type="button" class="chip active" data-remove-seen="${escapeHtml(
              uid
            )}">${escapeHtml(DB.units[uid].name)} ✕</button>`
        )
        .join("");
      $("selectedSeenChips")
        .querySelectorAll("[data-remove-seen]")
        .forEach((b) => {
          b.addEventListener("click", () => {
            seenUnits.delete(b.dataset.removeSeen);
            renderPickerTab();
          });
        });
      $("matchCountHint").textContent =
        matchingBySeen.length === 1
          ? `🎯 已唯一锁定 ${matchingBySeen[0].code} 组！`
          : `剩余 ${matchingBySeen.length} 组候选`;
    } else {
      seenBar.classList.add("hidden");
    }

    // 渲染 1~5 费 55 名合奏池弈子矩阵
    const q = unitSearchQuery.trim().toLowerCase();
    const byCost = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    for (const uid of DB.collabPoolUnitIds) {
      const u = DB.units[uid];
      if (q) {
        const hay = [u.name, u.enName, ...(u.aliases || [])].join(" ").toLowerCase();
        if (!hay.includes(q)) continue;
      }
      if (byCost[u.cost]) byCost[u.cost].push(u);
    }

    $("collabUnitFilterMatrix").innerHTML = [1, 2, 3, 4, 5]
      .filter((c) => byCost[c].length > 0)
      .map((cost) => {
        const btns = byCost[cost]
          .map((u) => {
            const isSel = seenUnits.has(u.id);
            const isPossible = possibleUnitIds.has(u.id);
            return `
              <button type="button"
                      class="unit-pick-btn ${isSel ? "selected" : ""}"
                      data-pick-uid="${escapeHtml(u.id)}"
                      ${!isPossible && !isSel ? "disabled" : ""}
                      title="${escapeHtml(u.name)} (${u.cost}费${u.unlock ? "·解锁" : ""})">
                <img src="${escapeHtml(u.face)}" alt="${escapeHtml(u.name)}" loading="lazy" onerror="this.style.display='none'" />
                <span>${escapeHtml(Engine.getShortName(u.id))}${u.unlock ? "*" : ""}</span>
              </button>
            `;
          })
          .join("");
        return `
          <div class="cost-row">
            <span class="cost-row-badge c${cost}">${cost}费</span>
            <div class="cost-row-units">${btns}</div>
          </div>
        `;
      })
      .join("");

    $("collabUnitFilterMatrix")
      .querySelectorAll(".unit-pick-btn")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = btn.dataset.pickUid;
          if (seenUnits.has(uid)) {
            seenUnits.delete(uid);
          } else {
            seenUnits.add(uid);
          }
          const matched = getMatchingGroupsForSeen(seenUnits);
          if (matched.length === 1) {
            lockInGroup(matched[0].id, false);
            showToast(`🎯 已根据商店弈子唯一锁定 ${matched[0].code} 组合奏！`);
          }
          renderPickerTab();
        });
      });

    // 过滤与排序 40 组卡片
    const practicedGroupIds = getPracticedGroupMap();
    let list = [...matchingBySeen];
    if (groupTierFilter === "S+" || groupTierFilter === "S" || groupTierFilter === "A") {
      list = list.filter((g) => g.meta.tier === groupTierFilter);
    } else if (groupTierFilter === "5cost") {
      list = list.filter((g) => g.unitIds.some((u) => DB.units[u].cost === 5));
    } else if (groupTierFilter === "practiced") {
      list = list.filter((g) => practicedGroupIds.has(g.id));
    }

    const tierRank = { "S+": 3, S: 2, A: 1 };
    list.sort((a, b) => {
      if (groupSortBy === "id") return a.id - b.id;
      if (groupSortBy === "place") {
        const pa = getGroupLiveStats(a.id)?.tier3?.place ?? 9.9;
        const pb = getGroupLiveStats(b.id)?.tier3?.place ?? 9.9;
        return pa - pb;
      }
      const tr = (tierRank[b.meta.tier] || 0) - (tierRank[a.meta.tier] || 0);
      if (tr !== 0) return tr;
      const pa = getGroupLiveStats(a.id)?.tier3?.place ?? 9.9;
      const pb = getGroupLiveStats(b.id)?.tier3?.place ?? 9.9;
      return pa - pb;
    });

    const lockedId = Number(practiceMeta.activeSession.lockedGroupId);
    if (list.length === 0) {
      $("collabGroupsGrid").innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--ink-muted);">暂无符合当前筛选条件的合奏组，可点击「清空已选弈子」重置。</div>`;
      return;
    }

    $("collabGroupsGrid").innerHTML = list
      .map((g) => {
        const isLocked = g.id === lockedId;
        const st = getGroupLiveStats(g.id);
        const pracCount = practicedGroupIds.get(g.id) || 0;
        const unitPills = g.unitIds
          .map((uid) => {
            const u = DB.units[uid];
            return `
              <span class="mini-unit-pill cost-${u.cost}" title="${escapeHtml(u.name)} (${u.cost}费)">
                <img src="${escapeHtml(u.face)}" alt="${escapeHtml(u.name)}" loading="lazy" onerror="this.style.display='none'" />
                <span>${escapeHtml(Engine.getShortName(uid))}${u.unlock ? "*" : ""}</span>
              </span>
            `;
          })
          .join("");

        const statStr = st?.tier3?.place
          ? `3合奏均顺 ${st.tier3.place.toFixed(2)} · 前四 ${st.tier3.top4.toFixed(0)}%`
          : "新季样本积累中";

        return `
          <article class="collab-group-card ${isLocked ? "locked" : ""}">
            <div class="cg-head">
              <div class="pinned-group-head">
                <span class="group-code-pill">${escapeHtml(g.code)}</span>
                <span class="tier-pill ${g.meta.badgeTone}">${escapeHtml(
          g.meta.tierLabel
        )}</span>
                ${
                  pracCount > 0
                    ? `<span class="stat-inline-pill">已练 ${pracCount} 局</span>`
                    : ""
                }
              </div>
              <button type="button" class="${
                isLocked ? "ghost-btn small-btn" : "primary-btn compact-btn"
              }" data-lock-gid="${g.id}">
                ${isLocked ? "当前锁定 ✓" : "锁定本局 ▸"}
              </button>
            </div>
            <div class="cg-units">${unitPills}</div>
            <div class="cg-highlights">
              <span class="cg-stat-text mono">${escapeHtml(statStr)}</span>
              <span class="cg-stat-text">${escapeHtml(
                g.meta.highlights.join(" · ")
              )}</span>
            </div>
          </article>
        `;
      })
      .join("");

    $("collabGroupsGrid")
      .querySelectorAll("[data-lock-gid]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          lockInGroup(Number(btn.dataset.lockGid), true);
        });
      });
  }

  function lockInGroup(groupId, switchToBlueprint = true) {
    practiceMeta.activeSession.lockedGroupId = Number(groupId);
    practiceMeta.activeSession.inspirationCount = 0;
    persistSession();

    // 同步更新落笔复盘下拉框与沙盘默认阵
    $("logGroupSelect").value = String(groupId);
    const plan = getCachedPlan(groupId, practiceMeta.activeSession.equipBias || "balanced");
    sandboxBoard = [...plan.endgameVariants[0].eval.unitIds];

    renderPinnedLockBar();
    renderBlueprintTab();
    renderPickerTab();
    renderSandboxTab();

    if (switchToBlueprint) {
      switchMainTab("blueprint");
      window.scrollTo({ top: 0, behavior: "smooth" });
      showToast(`已锁定第 #${String(groupId).padStart(2, "0")} 组合奏，过渡与 10 级十七 Flex 已就绪`);
    }
  }

  // ==================== 视图3：实战配阵验算沙盘 ====================

  function loadBoardIntoSandbox(unitIds, labelMsg) {
    sandboxBoard = [...new Set(unitIds)];
    renderSandboxTab();
    switchMainTab("sandbox");
    if (labelMsg) showToast(labelMsg);
  }

  function renderSandboxTab() {
    const gid = Number(practiceMeta.activeSession.lockedGroupId) || 36;
    const grp = DB.collabGroups.find((g) => g.id === gid) || DB.collabGroups[0];
    const gSet = new Set(grp.unitIds);

    if (sandboxBoard.length === 0 && currentPlan) {
      sandboxBoard = [...currentPlan.endgameVariants[0].eval.unitIds];
    }

    const ev = Engine.evaluateBoard(sandboxBoard, {
      group: grp,
      sonaBand: sandboxSonaBand,
      emblems: sandboxEmblems,
      assumeHighCost2Star: sandboxAssume2Star,
    });

    $("sandboxCountBadge").textContent = `${ev.unitIds.length}人`;
    $("sbUnitCountLabel").textContent = `当前登场弈子（${ev.unitIds.length} 人口 · 总费 ${ev.totalCost} 金）— 点击弈子可下阵`;

    // 三大红绿灯 KPI
    const kpiCollab = $("sbKpiCollab");
    kpiCollab.className = `sb-kpi-box ${ev.isCollab3Active ? "pass" : "warn"}`;
    $("sbKpiCollabVal").textContent = `${ev.collabCount} / 3 合奏`;
    $("sbKpiCollabSub").textContent = ev.isCollab3Active
      ? `已激活：${ev.collabUnitsOnBoard.map((u) => Engine.getShortName(u)).join(" + ")}`
      : `还差 ${Math.max(0, 3 - ev.collabCount)} 名合奏弈子点亮 3 合奏`;

    const kpiSmeech = $("sbKpiSmeech");
    kpiSmeech.className = `sb-kpi-box ${ev.smeechReady ? "pass" : "warn"}`;
    $("sbKpiSmeechVal").textContent = `${ev.nonUniqueActiveCount} / 9 项`;
    $("sbKpiSmeechSub").textContent = ev.smeechReady
      ? "✅ 已达标 ≥9 项非单人羁绊（9级必解锁史密奇）"
      : `差 ${9 - ev.nonUniqueActiveCount} 项非单人羁绊解锁 7 费史密奇`;

    const kpiJazz = $("sbKpiJazz");
    kpiJazz.className = `sb-kpi-box ${ev.jazzBonus.activeTier > 0 ? "pass" : ""}`;
    $("sbKpiJazzVal").textContent =
      ev.jazzBonus.activeTier > 0
        ? `+${ev.jazzBonus.hpPct}% 血 / +${ev.jazzBonus.daPct}% 伤`
        : "未激活爵士";
    $("sbKpiJazzSub").textContent =
      ev.sonaBandName
        ? `娑娜当前客串：【${ev.sonaBandName}】`
        : "登场娑娜后可额外选择 1 支客串乐队";

    // 差 1 张可补出的羁绊提示（实战凑史密奇 9 羁绊神器！）
    if (ev.nearTraits.length > 0) {
      const nearText = ev.nearTraits
        .slice(0, 5)
        .map((nt) => `${nt.name}(${nt.count}/${nt.need})`)
        .join("、");
      $("sbNearTraitsHint").textContent = `仅差1张即可多开羁绊：${nearText}`;
    } else {
      $("sbNearTraitsHint").textContent = "";
    }

    // 转职纹章
    $("sandboxEmblemChips").innerHTML = EMBLEM_OPTIONS.map((emb) => {
      const cnt = sandboxEmblems.filter((x) => x === emb.id).length;
      return `<button type="button" class="chip ${
        cnt > 0 ? "active" : ""
      }" data-emb-id="${escapeHtml(emb.id)}">${escapeHtml(emb.label)}${
        cnt > 0 ? ` ×${cnt}` : ""
      }</button>`;
    }).join("");

    $("sandboxEmblemChips")
      .querySelectorAll("[data-emb-id]")
      .forEach((btn) => {
        btn.addEventListener("click", (e) => {
          const id = btn.dataset.embId;
          const idx = sandboxEmblems.indexOf(id);
          if (idx >= 0 && !e.shiftKey) {
            sandboxEmblems.splice(idx, 1);
          } else {
            sandboxEmblems.push(id);
          }
          renderSandboxTab();
        });
      });

    // 沙盘棋盘
    if (ev.unitIds.length === 0) {
      $("sandboxBoardGrid").innerHTML = `<div style="grid-column:1/-1;padding:22px;text-align:center;color:var(--ink-muted);border:1px dashed var(--border-strong);border-radius:10px;">棋盘为空，请从右侧弈子库点选弈子上阵，或点击右上方快捷预设。</div>`;
    } else {
      $("sandboxBoardGrid").innerHTML = ev.unitIds
        .map((u) => renderUnitTileHtml(u, gSet, { clickable: true }))
        .join("");
      $("sandboxBoardGrid")
        .querySelectorAll(".unit-tile")
        .forEach((tile) => {
          tile.addEventListener("click", () => {
            sandboxBoard = sandboxBoard.filter((x) => x !== tile.dataset.uid);
            renderSandboxTab();
          });
        });
    }

    $("sandboxTraitsWrap").innerHTML = renderTraitsHtml(ev);
    $("sandboxUnlocksWrap").innerHTML = renderUnlocksHtml(ev);

    renderSandboxPool(grp, gSet);
  }

  function renderSandboxPool(grp, gSet) {
    const q = sandboxPoolQuery.trim().toLowerCase();
    const coreSet = new Set([
      "DA_Sona19",
      "DA_Smeech19",
      "DA_Rakan19",
      ...grp.unitIds,
      "DA_DrMundo19",
      "DA_Zeri19",
      "DA_Rell19",
      "DA_Nunu19",
      "DA_Vi19",
      "DA_Nidalee19",
      "DA_TwistedFate19",
      "DA_MissFortune19",
      "DA_Leona19",
      "DA_Mel19",
      "DA_Garen19",
      "DA_Bard19",
      "DA_Galio19",
      "DA_KSante19",
      "DA_Lucian19",
      "DA_Yuumi19",
      "DA_19_Ahri",
    ]);

    const allUnits = Object.values(DB.units).filter((u) => {
      if (q) {
        const trStr = u.traits.map((t) => DB.traits[t]?.name || "").join(" ");
        const hay = [u.name, u.enName, trStr, ...(u.aliases || [])]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (sandboxPoolTab === "recommended") return coreSet.has(u.id);
      if (sandboxPoolTab === "high") return u.cost >= 5;
      if (sandboxPoolTab === "4") return u.cost === 4;
      if (sandboxPoolTab === "3") return u.cost === 3;
      if (sandboxPoolTab === "low") return u.cost <= 2;
      return true;
    });

    allUnits.sort((a, b) => {
      const ca = gSet.has(a.id) || a.id === "DA_Sona19" ? 1 : 0;
      const cb = gSet.has(b.id) || b.id === "DA_Sona19" ? 1 : 0;
      if (sandboxPoolTab === "recommended" && cb !== ca) return cb - ca;
      if (b.cost !== a.cost) return b.cost - a.cost;
      return a.id.localeCompare(b.id);
    });

    $("sandboxUnitPool").innerHTML = allUnits
      .map((u) => {
        const inB = sandboxBoard.includes(u.id);
        const isC = u.id === "DA_Sona19" || gSet.has(u.id);
        return `
          <button type="button"
                  class="pool-unit-item cost-${u.cost} ${inB ? "in-board" : ""}"
                  style="border-left: 4px solid var(--cost-${u.cost});"
                  data-pool-uid="${escapeHtml(u.id)}"
                  title="${escapeHtml(u.name)} (${u.cost}费${isC ? " · 本组合奏" : ""})">
            <img src="${escapeHtml(u.face)}" alt="${escapeHtml(u.name)}" loading="lazy" onerror="this.style.display='none'" />
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${
              isC ? "★" : ""
            }${escapeHtml(Engine.getShortName(u.id))}</span>
          </button>
        `;
      })
      .join("");

    $("sandboxUnitPool")
      .querySelectorAll("[data-pool-uid]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = btn.dataset.poolUid;
          if (sandboxBoard.includes(uid)) {
            sandboxBoard = sandboxBoard.filter((x) => x !== uid);
          } else {
            if (sandboxBoard.length >= 12) {
              showToast("沙盘最多同时放置 12 名弈子，请先点击左侧弈子下阵");
              return;
            }
            sandboxBoard.push(uid);
          }
          renderSandboxTab();
        });
      });
  }

  // ==================== 视图4：演武复盘与「枰间留痕」数据互通 ====================

  function isCollabRelatedEntry(entry) {
    if (!entry) return false;
    if (practiceMeta.recordsByEntryId?.[entry.id]) return true;
    const text = [
      entry.lineup,
      entry.secondaryTrait,
      entry.note,
      ...(entry.tags || []),
    ]
      .join(" ")
      .toLowerCase();
    return /合奏|十七|十五|琴女|娑娜|史密奇|爵士|95|九五/.test(text);
  }

  function getPracticedGroupMap() {
    const map = new Map();
    for (const rec of Object.values(practiceMeta.recordsByEntryId || {})) {
      if (rec?.groupId) {
        const gid = Number(rec.groupId);
        map.set(gid, (map.get(gid) || 0) + 1);
      }
    }
    return map;
  }

  function renderChronicleTab() {
    const allEntries = [...(chronicleState.entries || [])].sort((a, b) =>
      String(b.playedAt || "").localeCompare(String(a.playedAt || ""))
    );
    const collabEntries = allEntries.filter(isCollabRelatedEntry);
    $("practiceCountBadge").textContent = String(collabEntries.length);

    // 计算专项熟练度指标
    const total = collabEntries.length;
    const places = collabEntries.map((e) => Number(e.placement) || 5);
    const avgPlace = total > 0 ? (places.reduce((a, b) => a + b, 0) / total).toFixed(2) : "--";
    const top4 = places.filter((p) => p <= 4).length;
    const wins = places.filter((p) => p === 1).length;

    const detailRecords = collabEntries
      .map((e) => practiceMeta.recordsByEntryId?.[e.id])
      .filter(Boolean);
    const dTotal = detailRecords.length;
    const smeechHits = detailRecords.filter((d) => d.unlockedSmeech).length;
    const sona3Hits = detailRecords.filter((d) => d.unlockedSona && d.final3Collab).length;
    const practicedGroups = getPracticedGroupMap().size;

    $("practiceKpiStrip").innerHTML = `
      <div class="kpi-tile">
        <span class="kpi-tile-label">专项演武场次 / 均顺</span>
        <strong class="kpi-tile-val mono">${total} 局 · ${avgPlace}</strong>
        <span class="kpi-tile-sub">当前段位：${escapeHtml(
          chronicleState.profile?.currentTier || "未定级"
        )} (${chronicleState.profile?.currentLp || 0} LP)</span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-tile-label">前四率 / 登顶独奏</span>
        <strong class="kpi-tile-val mono">${
          total > 0 ? Math.round((top4 / total) * 100) : 0
        }% / ${wins} 鸡</strong>
        <span class="kpi-tile-sub">前四 ${top4} 局 · 登顶 ${wins} 局</span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-tile-label">9级史密奇 / 10级娑娜3合奏</span>
        <strong class="kpi-tile-val mono">${
          dTotal > 0 ? `${Math.round((smeechHits / dTotal) * 100)}% / ${Math.round((sona3Hits / dTotal) * 100)}%` : "待首局细分"
        }</strong>
        <span class="kpi-tile-sub">衡量中期9羁绊与10级大成转化率</span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-tile-label">40 组合奏实战点亮</span>
        <strong class="kpi-tile-val mono">${practicedGroups} / 40 组</strong>
        <span class="kpi-tile-sub">熟悉不同随机池的留牌肌肉记忆</span>
      </div>
    `;

    // 对局记录列表
    const shown = logDraft.historyScope === "all" ? allEntries : collabEntries;
    if (shown.length === 0) {
      $("historyListWrap").innerHTML = `<div style="padding:18px;text-align:center;color:var(--ink-muted);">尚无演武记录。在左侧落笔第一局后，将自动同步写入枰间留痕与 Markdown 手札。</div>`;
    } else {
      $("historyListWrap").innerHTML = shown
        .map((e) => {
          const p = Number(e.placement) || 5;
          const badgeCls = p === 1 ? "top1" : p <= 4 ? "top4" : "";
          const det = practiceMeta.recordsByEntryId?.[e.id];
          const groupTag = det?.groupId
            ? `<span class="stat-inline-pill">#${String(det.groupId).padStart(
                2,
                "0"
              )} 组合奏</span>`
            : "";
          const lpStr =
            e.lpDelta !== null && e.lpDelta !== undefined && e.lpDelta !== ""
              ? ` (${Number(e.lpDelta) >= 0 ? "+" : ""}${e.lpDelta} LP)`
              : "";
          return `
            <div class="history-item">
              <div style="display:flex;gap:12px;align-items:flex-start;">
                <span class="place-badge mono ${badgeCls}">#${p}</span>
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong>${escapeHtml(e.lineup || "合奏十七")}${
            e.secondaryTrait ? ` · ${escapeHtml(e.secondaryTrait)}` : ""
          }</strong>
                    ${groupTag}
                    <span class="meta-note mono">${escapeHtml(
                      (e.playedAt || "").replace("T", " ").slice(0, 16)
                    )} ｜ ${escapeHtml(e.tierSnapshot || "")}${escapeHtml(lpStr)}</span>
                  </div>
                  ${
                    e.tags?.length
                      ? `<div style="margin-top:4px;font-size:0.76rem;color:var(--sage);">${e.tags
                          .map((t) => `#${escapeHtml(t)}`)
                          .join("  ")}</div>`
                      : ""
                  }
                  ${
                    e.note
                      ? `<p style="margin:4px 0 0;font-size:0.83rem;color:var(--ink-secondary);">${escapeHtml(
                          e.note
                        )}</p>`
                      : ""
                  }
                </div>
              </div>
              <button type="button" class="text-btn" data-del-entry="${escapeHtml(
                e.id
              )}" title="从共享卷宗中删除此条记录">删除</button>
            </div>
          `;
        })
        .join("");

      $("historyListWrap")
        .querySelectorAll("[data-del-entry]")
        .forEach((btn) => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.delEntry;
            chronicleState.entries = chronicleState.entries.filter((x) => x.id !== id);
            delete practiceMeta.recordsByEntryId[id];
            if (serverOnline) {
              await fetch("/api/delete-practice", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id }),
              });
            }
            localStorage.setItem(LS_CHRONICLE_FALLBACK, JSON.stringify(chronicleState));
            localStorage.setItem(LS_PRACTICE_FALLBACK, JSON.stringify(practiceMeta));
            renderChronicleTab();
            renderPickerTab();
            showToast("已删除该条演武记录并同步更新手札");
          });
        });
    }

    // 渲染小北专栏 S19 关联参考
    if (lindoS19Articles.length === 0) {
      $("lindoRefList").innerHTML = `<span class="meta-note">暂无本地 S19 专栏缓存（可在「枰间留痕」小北专栏同步）。</span>`;
    } else {
      $("lindoRefList").innerHTML = lindoS19Articles
        .map(
          (a) => `
          <div class="lindo-mini-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <strong>${escapeHtml(a.lineupName || a.title)}</strong>
              ${
                a.tierBadge
                  ? `<span class="season-pill" style="font-size:0.7rem;">${escapeHtml(
                      a.tierBadge
                    )}</span>`
                  : ""
              }
            </div>
            <p style="margin:0;font-size:0.78rem;color:var(--ink-secondary);">${escapeHtml(
              (a.digest || "").slice(0, 88)
            )}…</p>
          </div>
        `
        )
        .join("");
    }
  }

  // ==================== 表单与全局事件初始化 ====================

  function initFormControls() {
    // 填充段位大段与小段下拉框（免打罗马数字）
    $("logMajorTierSelect").innerHTML = MAJOR_TIERS.map(
      (m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`
    ).join("");
    $("logSubTierSelect").innerHTML = SUB_TIERS.map(
      (s) => `<option value="${escapeHtml(s.value)}">${escapeHtml(s.label)}</option>`
    ).join("");

    $("logMajorTierSelect").addEventListener("change", () => {
      syncSubTierVisibility();
      $("logCustomTierInput").value = composeSelectedTier();
    });
    $("logSubTierSelect").addEventListener("change", () => {
      $("logCustomTierInput").value = composeSelectedTier();
    });
    $("btnToggleCustomTier").addEventListener("click", () => {
      const nextMode = !logDraft.customTierMode;
      if (nextMode) {
        $("logCustomTierInput").value = composeSelectedTier();
      } else {
        const p = parseTierString($("logCustomTierInput").value);
        $("logMajorTierSelect").value = p.major;
        $("logSubTierSelect").value = p.sub;
        syncSubTierVisibility();
      }
      applyTierModeUI(nextMode);
    });

    // 胜点联动：直接修改「当前胜点」优先；仅填「本局增减」时自动实时预演最新胜点
    $("logCurrentLpInput").addEventListener("input", () => {
      logDraft.lpManuallyEdited = true;
    });
    $("logLpDeltaInput").addEventListener("input", () => {
      if (!logDraft.lpManuallyEdited) {
        const baseLp = Number(chronicleState.profile?.currentLp ?? 0) || 0;
        const raw = $("logLpDeltaInput").value.trim();
        const delta = raw === "" ? 0 : Number(raw);
        if (!isNaN(delta)) {
          $("logCurrentLpInput").value = Math.max(0, baseLp + delta);
        }
      }
    });

    syncTierControlsFromProfile();

    // 填充 40 组下拉框
    $("logGroupSelect").innerHTML = Engine.GROUP_INDEX.map((g) => {
      const names = g.unitIds.map((u) => Engine.getShortName(u)).join("/");
      return `<option value="${g.id}">${g.code} (${names})</option>`;
    }).join("");
    $("logGroupSelect").value = String(practiceMeta.activeSession.lockedGroupId || 36);

    // 顺位 1~8
    $("logPlacementGrid").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8]
      .map(
        (p) =>
          `<button type="button" class="place-btn mono ${
            p === logDraft.placement ? "active" : ""
          }" data-place="${p}">${p}</button>`
      )
      .join("");

    const placeHints = {
        1: "第 1 名 · 双七费三合奏登顶独奏！",
        2: "第 2 名 · 决赛圈惜败，高质量吃分",
        3: "第 3 名 · 稳健入席前四",
        4: "第 4 名 · 恰入前四，运营奏效",
        5: "第 5 名 · 差一口气成型，复盘节点",
        6: "第 6 名 · 中期换队失血，留意锁血点",
        7: "第 7 名 · 节奏受阻，检视前期过渡",
        8: "第 8 名 · 速战试音，下局重整",
    };

    $("logPlacementGrid")
      .querySelectorAll(".place-btn")
      .forEach((b) => {
        b.addEventListener("click", () => {
          logDraft.placement = Number(b.dataset.place);
          $("logPlacementGrid")
            .querySelectorAll(".place-btn")
            .forEach((x) => x.classList.toggle("active", Number(x.dataset.place) === logDraft.placement));
          $("logPlaceHint").textContent = placeHints[logDraft.placement] || "";
        });
      });

    // 心境 5 选 1
    $("logMoodGrid").innerHTML = MOODS.map(
      (m) =>
        `<button type="button" class="mood-btn ${
          m.id === logDraft.mood ? "active" : ""
        }" data-mood="${m.id}">${m.short}</button>`
    ).join("");

    $("logMoodGrid")
      .querySelectorAll(".mood-btn")
      .forEach((b) => {
        b.addEventListener("click", () => {
          logDraft.mood = b.dataset.mood;
          $("logMoodGrid")
            .querySelectorAll(".mood-btn")
            .forEach((x) => x.classList.toggle("active", x.dataset.mood === logDraft.mood));
          const mObj = MOODS.find((x) => x.id === logDraft.mood);
          if (mObj) $("logMoodHint").textContent = mObj.desc;
        });
      });

    // 提交复盘
    $("practiceForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const gid = Number($("logGroupSelect").value) || 36;
      const grp = DB.collabGroups.find((g) => g.id === gid) || DB.collabGroups[0];
      const variantLabel = $("logVariantSelect").value;
      const tierSnapshot = composeSelectedTier();
      const lpRaw = ($("logLpDeltaInput").value || "").trim();
      const lpDelta = lpRaw === "" ? null : Number(lpRaw);
      const curLpRaw = ($("logCurrentLpInput").value || "").trim();
      const explicitCurrentLp = curLpRaw === "" ? null : Math.max(0, Number(curLpRaw));
      const userNote = ($("logNoteInput").value || "").trim();

      const early3 = $("chkEarly3Collab").checked;
      const lv9Smeech = $("chkLv9Smeech").checked;
      const lv10Sona = $("chkLv10Sona").checked;
      const final3 = $("chkFinal3Collab").checked;

      const tags = [];
      if (lv9Smeech && lv10Sona) tags.push("解锁隐藏弈子");
      if (final3) tags.push("灵机变阵");
      if (!lv9Smeech && logDraft.placement >= 5) tags.push("过渡失血");

      const groupBrief = `[${grp.code}合奏: ${grp.unitIds
        .map((u) => Engine.getShortName(u))
        .join("/")}]`;
      const fullNote = userNote ? `${groupBrief} ${userNote}` : groupBrief;

      const entry = {
        id: `s19-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        playedAt: formatLocalInputTime(new Date()),
        placement: logDraft.placement,
        lineup: "合奏十七",
        secondaryTrait: `${variantLabel} · ${grp.code}`,
        mood: logDraft.mood,
        durationMinutes: DURATION_BY_PLACE[logDraft.placement] || 34,
        mode: "排位",
        tierSnapshot,
        lpDelta,
        tags,
        note: fullNote,
      };

      const collabDetail = {
        groupId: gid,
        groupCode: grp.code,
        variantLabel,
        early3Collab: early3,
        unlockedSmeech: lv9Smeech,
        unlockedSona: lv10Sona,
        final3Collab: final3,
      };

      if (serverOnline) {
        try {
          const resp = await fetch("/api/record-practice", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ entry, collabDetail, explicitCurrentLp }),
          });
          const res = await resp.json();
          if (res.ok) {
            chronicleState = res.chronicle;
            practiceMeta = res.practice;
          }
        } catch (_) {
          chronicleState.entries.unshift(entry);
          chronicleState.profile.currentTier = tierSnapshot;
          if (explicitCurrentLp !== null && !isNaN(explicitCurrentLp)) {
            chronicleState.profile.currentLp = explicitCurrentLp;
          }
          practiceMeta.recordsByEntryId[entry.id] = collabDetail;
        }
      } else {
        chronicleState.entries.unshift(entry);
        chronicleState.profile.currentTier = tierSnapshot;
        if (explicitCurrentLp !== null && !isNaN(explicitCurrentLp)) {
          chronicleState.profile.currentLp = explicitCurrentLp;
        }
        practiceMeta.recordsByEntryId[entry.id] = collabDetail;
      }

      localStorage.setItem(LS_CHRONICLE_FALLBACK, JSON.stringify(chronicleState));
      localStorage.setItem(LS_PRACTICE_FALLBACK, JSON.stringify(practiceMeta));

      logDraft.lpManuallyEdited = false;
      $("logLpDeltaInput").value = "";
      $("logNoteInput").value = "";
      syncTierControlsFromProfile();

      renderChronicleTab();
      renderPickerTab();
      showToast("已落笔存档！对局与段位胜点已同步至「枰间留痕」及 弈事手札_S19.md");
    });

    // 沉淀弈理至拾遗
    $("btnSaveInsight").addEventListener("click", async () => {
      const val = ($("insightTitleInput").value || "").trim();
      if (!val) {
        showToast("请先输入一条合奏十七实战心得");
        return;
      }
      const gid = Number(practiceMeta.activeSession.lockedGroupId) || 36;
      const title = `合奏十七演武（#${String(gid).padStart(2, "0")}组）`;
      if (serverOnline) {
        const resp = await fetch("/api/insight", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, content: val }),
        });
        const res = await resp.json();
        if (res.ok && res.chronicle) chronicleState = res.chronicle;
      }
      $("insightTitleInput").value = "";
      showToast("已收入「枰间留痕 · 拾遗」常青弈理！");
    });
  }

  function switchMainTab(tabId) {
    activeTab = tabId;
    document.querySelectorAll(".main-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabId);
    });
    document.querySelectorAll(".tab-view").forEach((v) => {
      v.classList.toggle("active", v.id === `view-${tabId}`);
    });
  }

  function bindGlobalEvents() {
    // 顶部主选项卡
    document.querySelectorAll(".main-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchMainTab(btn.dataset.tab));
    });

    $("btnQuickChangeGroup").addEventListener("click", () => switchMainTab("picker"));
    $("btnQuickLogGame").addEventListener("click", () => {
      $("logGroupSelect").value = String(practiceMeta.activeSession.lockedGroupId || 36);
      switchMainTab("chronicle");
    });

    // 灵光一闪计数器按钮
    document.querySelectorAll("[data-insp-delta]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = Number(btn.dataset.inspDelta);
        const cur = Number(practiceMeta.activeSession.inspirationCount) || 0;
        practiceMeta.activeSession.inspirationCount =
          d === 20 ? 20 : Math.max(0, Math.min(30, cur + d));
        renderInspirationTracker();
        persistSession();
      });
    });
    document.querySelectorAll("[data-insp-reset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        practiceMeta.activeSession.inspirationCount = 0;
        renderInspirationTracker();
        persistSession();
      });
    });

    // 刷新 Tactics 实时数据
    $("btnRefreshTactics").addEventListener("click", async () => {
      if (!serverOnline) {
        showToast("当前为离线网页态，使用内置 Tactics S19 数据快照");
        return;
      }
      const btn = $("btnRefreshTactics");
      btn.disabled = true;
      btn.textContent = "同步中…";
      try {
        const resp = await fetch("/api/tactics?refresh=1");
        const res = await resp.json();
        if (res.ok && res.tactics) {
          tacticsLive = res.tactics;
          updateSyncUI(true, false);
          renderBlueprintTab();
          renderPickerTab();
          showToast(
            res.tactics.refreshWarning || "已从 tactics.tools 更新最新 S19 合奏胜率数据！"
          );
        }
      } catch (_) {
        showToast("Tactics 同步超时，保留当前本地缓存");
      } finally {
        btn.disabled = false;
        btn.textContent = "刷新 Tactics 数据";
      }
    });

    // 装备倾向切换
    document.querySelectorAll("#equipBiasGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        practiceMeta.activeSession.equipBias = btn.dataset.bias;
        persistSession();
        renderBlueprintTab();
      });
    });

    // 推演页一键送入沙盘
    $("btnSendEarlyToSandbox").addEventListener("click", () => {
      if (currentPlan) {
        sandboxAssume2Star = false;
        $("sbAssume2StarCheck").checked = false;
        loadBoardIntoSandbox(
          currentPlan.stages.earlyLv6.eval.unitIds,
          "已将 Lv6 3合奏过渡阵载入沙盘"
        );
      }
    });
    $("btnSendMidToSandbox").addEventListener("click", () => {
      if (currentPlan) {
        sandboxAssume2Star = false;
        $("sbAssume2StarCheck").checked = false;
        loadBoardIntoSandbox(
          currentPlan.stages.midLv9.eval.unitIds,
          "已将 Lv9 史密奇解锁阵载入沙盘（已切为严苛全1★验算模式）"
        );
      }
    });
    $("btnSendEndgameToSandbox").addEventListener("click", () => {
      if (currentPlan) {
        const activeVar =
          currentPlan.endgameVariants.find(
            (v) => v.id === practiceMeta.activeSession.selectedVariantId
          ) || currentPlan.endgameVariants[0];
        sandboxAssume2Star = true;
        $("sbAssume2StarCheck").checked = true;
        loadBoardIntoSandbox(
          activeVar.eval.unitIds,
          `已将「${activeVar.title}」载入沙盘，可自由替换弈子或添加转职`
        );
      }
    });

    // 速锁器搜索与筛选
    $("unitSearchInput").addEventListener("input", (e) => {
      unitSearchQuery = e.target.value;
      renderPickerTab();
    });
    $("btnClearSeenUnits").addEventListener("click", () => {
      seenUnits.clear();
      unitSearchQuery = "";
      $("unitSearchInput").value = "";
      renderPickerTab();
    });
    document.querySelectorAll("#groupTierFilter .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        groupTierFilter = btn.dataset.tier;
        document
          .querySelectorAll("#groupTierFilter .seg-btn")
          .forEach((b) => b.classList.toggle("active", b === btn));
        renderPickerTab();
      });
    });
    $("groupSortSelect").addEventListener("change", (e) => {
      groupSortBy = e.target.value;
      renderPickerTab();
    });

    // 沙盘控件
    document.querySelectorAll("[data-load-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!currentPlan) return;
        const p = btn.dataset.loadPreset;
        if (p === "early") {
          sandboxAssume2Star = false;
          $("sbAssume2StarCheck").checked = false;
          sandboxBoard = [...currentPlan.stages.earlyLv6.eval.unitIds];
        } else if (p === "lv9") {
          sandboxAssume2Star = false;
          $("sbAssume2StarCheck").checked = false;
          sandboxBoard = [...currentPlan.stages.midLv9.eval.unitIds];
        } else {
          sandboxAssume2Star = true;
          $("sbAssume2StarCheck").checked = true;
          sandboxBoard = [...currentPlan.endgameVariants[0].eval.unitIds];
        }
        renderSandboxTab();
      });
    });
    $("btnClearSandbox").addEventListener("click", () => {
      sandboxBoard = [];
      sandboxEmblems = [];
      renderSandboxTab();
    });
    $("sbSonaBandSelect").addEventListener("change", (e) => {
      sandboxSonaBand = e.target.value;
      renderSandboxTab();
    });
    $("sbAssume2StarCheck").addEventListener("change", (e) => {
      sandboxAssume2Star = e.target.checked;
      renderSandboxTab();
    });
    $("sbPoolSearch").addEventListener("input", (e) => {
      sandboxPoolQuery = e.target.value;
      const gid = Number(practiceMeta.activeSession.lockedGroupId) || 36;
      const grp = DB.collabGroups.find((g) => g.id === gid) || DB.collabGroups[0];
      renderSandboxPool(grp, new Set(grp.unitIds));
    });
    document.querySelectorAll("#sbPoolFilterTabs .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        sandboxPoolTab = chip.dataset.pool;
        document
          .querySelectorAll("#sbPoolFilterTabs .chip")
          .forEach((c) => c.classList.toggle("active", c === chip));
        const gid = Number(practiceMeta.activeSession.lockedGroupId) || 36;
        const grp = DB.collabGroups.find((g) => g.id === gid) || DB.collabGroups[0];
        renderSandboxPool(grp, new Set(grp.unitIds));
      });
    });

    // 复盘范围切换
    document.querySelectorAll("#historyScopeToggle .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        logDraft.historyScope = btn.dataset.scope;
        document
          .querySelectorAll("#historyScopeToggle .seg-btn")
          .forEach((b) => b.classList.toggle("active", b === btn));
        renderChronicleTab();
      });
    });

    // 切回浏览器标签页时静默刷新共享卷宗，确保在「枰间留痕」新增的记录即刻可见
    window.addEventListener("focus", () => {
      if (serverOnline) bootstrapData(true);
    });

    bindHudAndSheetEvents();
  }

  // ==================== 单屏实战极简模式 (Mobile HUD) & 一图流小抄 ====================

  function initHudModePreference() {
    const saved = localStorage.getItem(LS_HUD_MODE_KEY);
    if (saved === "hud") {
      setHudMode(true, false);
    } else if (saved === "full") {
      setHudMode(false, false);
    } else {
      // 未手动设定时，手机/平板窄屏（<= 760px）自动启用单屏实战极简模式
      const isNarrow = window.innerWidth <= 760;
      setHudMode(isNarrow, false);
    }
  }

  function setHudMode(enabled, savePref = true) {
    hudMode = Boolean(enabled);
    if (savePref) {
      localStorage.setItem(LS_HUD_MODE_KEY, hudMode ? "hud" : "full");
    }
    document.body.classList.toggle("hud-mode-active", hudMode);
    $("mobileHudShell")?.classList.toggle("hidden", !hudMode);
    if (hudMode) {
      renderMobileHud();
    }
  }

  function setHudDrawerOpen(open) {
    hudDrawerOpen = Boolean(open);
    $("hudLockDrawer")?.classList.toggle("hidden", !hudDrawerOpen);
    const chev = $("hudLockChevron");
    if (chev) {
      chev.textContent = hudDrawerOpen ? "收起 ▴" : "换组 ▾";
    }
    if (hudDrawerOpen) {
      renderHudQuickLockDrawer();
    }
  }

  function renderHudQuickLockDrawer() {
    const matching = getMatchingGroupsForSeen(seenUnits);
    const possible = new Set();
    matching.forEach((g) => g.unitIds.forEach((u) => possible.add(u)));

    const seenRow = $("hudSeenRow");
    if (seenUnits.size > 0) {
      seenRow.classList.remove("hidden");
      $("hudSeenChips").innerHTML = [...seenUnits]
        .map(
          (uid) =>
            `<button type="button" class="chip active" data-hud-rm-seen="${escapeHtml(
              uid
            )}">${escapeHtml(DB.units[uid].name)} ✕</button>`
        )
        .join("");
      $("hudSeenChips")
        .querySelectorAll("[data-hud-rm-seen]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            seenUnits.delete(btn.dataset.hudRmSeen);
            renderHudQuickLockDrawer();
            renderPickerTab();
          });
        });
      $("hudMatchHint").textContent =
        matching.length === 1
          ? `🎯 锁定 ${matching[0].code}`
          : `剩余 ${matching.length} 组`;
    } else {
      seenRow.classList.add("hidden");
    }

    const q = hudSearchQuery.trim().toLowerCase();
    const allCollabUids = [...new Set(DB.collabGroups.flatMap((g) => g.unitIds))].sort(
      (a, b) => DB.units[a].cost - DB.units[b].cost
    );
    const filtered = allCollabUids.filter((uid) => {
      if (!q) return true;
      const u = DB.units[uid];
      return (
        u.name.toLowerCase().includes(q) ||
        u.enName.toLowerCase().includes(q) ||
        (u.aliases || []).some((al) => al.toLowerCase().includes(q))
      );
    });

    const grid = $("hudQuickUnitGrid");
    grid.innerHTML = filtered
      .map((uid) => {
        const u = DB.units[uid];
        const isSel = seenUnits.has(uid);
        const isImp = seenUnits.size > 0 && !isSel && !possible.has(uid);
        return `
          <button type="button" class="hud-pick-unit ${isSel ? "selected" : ""} ${
          isImp ? "impossible" : ""
        }" data-hud-pick="${escapeHtml(uid)}">
            <img src="${escapeHtml(u.face)}" alt="${escapeHtml(u.name)}" loading="lazy"
                 onerror="this.style.display='none'" />
            <span>${escapeHtml(Engine.getShortName(uid))}</span>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-hud-pick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.dataset.hudPick;
        if (seenUnits.has(uid)) {
          seenUnits.delete(uid);
        } else {
          seenUnits.add(uid);
        }
        const nextMatch = getMatchingGroupsForSeen(seenUnits);
        if (nextMatch.length === 1) {
          practiceMeta.activeSession.lockedGroupId = nextMatch[0].id;
          hudCheckedUnits.clear();
          seenUnits.clear();
          hudSearchQuery = "";
          if ($("hudUnitSearch")) $("hudUnitSearch").value = "";
          persistSession();
          recomputeAndRenderAll(false);
          setHudDrawerOpen(false);
          showToast(
            `🎯 已秒锁 ${nextMatch[0].code} 组（${nextMatch[0].meta?.tierLabel || ""}）`
          );
        } else {
          renderHudQuickLockDrawer();
          renderPickerTab();
        }
      });
    });

    const curGid = Number(practiceMeta.activeSession.lockedGroupId) || 36;
    const candWrap = $("hudCandidateGroups");
    candWrap.innerHTML = matching
      .slice(0, 12)
      .map((g) => {
        const unitsShort = g.unitIds
          .slice(0, 3)
          .map((u) => Engine.getShortName(u))
          .join("/");
        return `
          <button type="button" class="hud-cand-pill ${
            g.id === curGid ? "active" : ""
          }" data-hud-lock-gid="${g.id}">
            ${escapeHtml(g.code)} · ${escapeHtml(unitsShort)}…
          </button>
        `;
      })
      .join("");

    candWrap.querySelectorAll("[data-hud-lock-gid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gid = Number(btn.dataset.hudLockGid);
        practiceMeta.activeSession.lockedGroupId = gid;
        hudCheckedUnits.clear();
        seenUnits.clear();
        persistSession();
        recomputeAndRenderAll(false);
        setHudDrawerOpen(false);
        showToast(`已切换至 #${gid} 组合奏`);
      });
    });
  }

  function renderMobileHud() {
    if (!currentPlan) return;
    const grp = currentPlan.group;
    const gSet = new Set(grp.unitIds);

    $("hudGroupCode").textContent = grp.code;
    const tierRaw = grp.meta?.tierLabel || "";
    $("hudGroupTier").textContent = tierRaw.split("·")[0].trim();

    // 高亮阶段按钮
    document.querySelectorAll(".hud-stage-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.hudStage === hudStage);
    });

    let stageEval = null;
    let unitIds = [];
    const isLv9 = hudStage === "lv9";
    const isLv10 = hudStage === "lv10";

    if (hudStage === "lv6") {
      stageEval = currentPlan.stages.earlyLv6.eval;
      unitIds = [...stageEval.unitIds];
    } else if (isLv9) {
      const routes = currentPlan.stages.midLv9.routes || [];
      const activeLv9 = getActiveLv9Route();
      stageEval = activeLv9.eval;
      unitIds = [...stageEval.unitIds];

      $("hudLv9RoutePills").innerHTML = routes
        .map(
          (r) => `
          <button type="button" class="hud-var-btn ${
            r.id === activeLv9.id ? "active" : ""
          }" data-hud-lv9-route="${escapeHtml(r.id)}">${escapeHtml(r.tag)}</button>
        `
        )
        .join("");
      $("hudLv9RoutePills")
        .querySelectorAll("[data-hud-lv9-route]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            selectedLv9RouteId = btn.dataset.hudLv9Route;
            renderLv9RouteSection();
            renderMobileHud();
          });
        });
      $("hudLv9RouteDesc").textContent = activeLv9.desc;
    } else {
      const variants = currentPlan.endgameVariants;
      const activeVar =
        variants.find((v) => v.id === practiceMeta.activeSession.selectedVariantId) ||
        variants[0];
      stageEval = activeVar.eval;
      unitIds = [...activeVar.eval.unitIds].sort((a, b) => {
        const ca = DB.units[a].cost;
        const cb = DB.units[b].cost;
        if (cb !== ca) return cb - ca;
        return (gSet.has(b) ? 1 : 0) - (gSet.has(a) ? 1 : 0);
      });

      // Lv10 变阵胶囊 + 娑娜客串提示
      $("hudVariantPills").innerHTML = variants
        .map((v) => {
          const shortTitle = v.title.replace(/（.*?）/g, "").slice(0, 8);
          return `
            <button type="button" class="hud-var-btn ${
              v.id === activeVar.id ? "active" : ""
            }" data-hud-var="${escapeHtml(v.id)}">${escapeHtml(shortTitle)}</button>
          `;
        })
        .join("");
      $("hudVariantPills")
        .querySelectorAll("[data-hud-var]")
        .forEach((btn) => {
          btn.addEventListener("click", () => {
            practiceMeta.activeSession.selectedVariantId = btn.dataset.hudVar;
            persistSession();
            renderEndgameVariantSection();
            renderMobileHud();
          });
        });

      $("hudSonaBanner").innerHTML = `
        <span>🎹 娑娜客串：<strong>${escapeHtml(activeVar.eval.sonaBandName || "K/DA")}</strong></span>
        <span style="opacity:0.8;font-size:0.7rem;">3合奏稳开</span>
      `;
    }

    $("hudLv9Bar").classList.toggle("hidden", !isLv9);
    $("hudLv10Bar").classList.toggle("hidden", !isLv10);

    // 指标摘要
    const collabCnt = stageEval.collabCount || 0;
    const nonUniq = stageEval.nonUniqueActiveCount || 0;
    const smeechOk = nonUniq >= 9;
    $("hudMetricsSummary").innerHTML = `
      <span class="hud-metric-pill ${collabCnt >= 3 ? "ok" : ""}">${collabCnt} 合奏</span>
      <span class="hud-metric-pill ${hudStage === "lv9" && smeechOk ? "ok" : ""}">${nonUniq} 非单人羁绊${
      hudStage === "lv9" && smeechOk ? " ✓解史密奇" : ""
    }</span>
      <span class="hud-metric-pill">点棋子打勾记牌</span>
    `;

    const checkedInStage = unitIds.filter((u) => hudCheckedUnits.has(u)).length;
    const resetBtn = $("hudResetChecksBtn");
    if (resetBtn) {
      resetBtn.classList.toggle("hidden", checkedInStage === 0);
      resetBtn.textContent = `清空勾选 (${checkedInStage}/${unitIds.length})`;
    }

    // 渲染棋盘
    const grid = $("hudBoardGrid");
    grid.classList.toggle("dense-10", unitIds.length >= 10);
    grid.innerHTML = unitIds
      .map((uid) => {
        const u = DB.units[uid];
        if (!u) return "";
        const isCollab = uid === "DA_Sona19" || gSet.has(uid);
        const isChecked = hudCheckedUnits.has(uid);
        const shortName = Engine.getShortName(uid);
        return `
          <div class="hud-unit-card ${isCollab ? "is-collab" : ""} ${
          isChecked ? "checked" : ""
        }" data-hud-check="${escapeHtml(uid)}">
            <span class="hud-cost-dot">${u.cost}</span>
            ${isCollab ? `<span class="hud-collab-tag">合</span>` : ""}
            <div class="hud-avatar-ring cost-${u.cost}">
              <img src="${escapeHtml(u.face)}" alt="${escapeHtml(u.name)}" loading="lazy"
                   onerror="this.style.display='none';this.parentElement.textContent='${escapeHtml(
                     shortName.slice(0, 2)
                   )}';" />
            </div>
            <span class="hud-unit-name">${escapeHtml(shortName)}</span>
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-hud-check]").forEach((card) => {
      card.addEventListener("click", () => {
        const uid = card.dataset.hudCheck;
        if (hudCheckedUnits.has(uid)) {
          hudCheckedUnits.delete(uid);
        } else {
          hudCheckedUnits.add(uid);
        }
        renderMobileHud();
      });
    });

    // 紧凑激活羁绊条
    const activeTraits = stageEval.activeTraits || [];
    $("hudTraitsRow").innerHTML = activeTraits
      .map((t) => {
        const suffix = t.isUnique ? "" : ` ${t.count}`;
        return `<span class="hud-trait-pill active">${escapeHtml(t.name)}${escapeHtml(
          suffix
        )}</span>`;
      })
      .join("");

    // 极简 3 行神装/代持速览
    const apName = DB.units[currentPlan.holders.ap]?.name || "法师";
    const adName = DB.units[currentPlan.holders.ad]?.name || "射手/战士";
    const tankName = DB.units[currentPlan.holders.tank]?.name || "前排";
    $("hudItemsBox").innerHTML = `
      <div class="hud-item-line">
        <span class="hud-item-role ap">琴女</span>
        <span>蓝/青龙 + 法爆/大帽/虚空（代持：<strong>${escapeHtml(apName)}</strong>）</span>
      </div>
      <div class="hud-item-line">
        <span class="hud-item-role ad">史/泽</span>
        <span>血手/夜刃/饮血 ｜ 无尽/轻语（代持：<strong>${escapeHtml(adName)}</strong>）</span>
      </div>
      <div class="hud-item-line">
        <span class="hud-item-role tank">主坦</span>
        <span>狂徒/振奋/板甲/薄暮（代持：<strong>${escapeHtml(tankName)}</strong>）</span>
      </div>
    `;

    if (hudDrawerOpen) {
      renderHudQuickLockDrawer();
    }
  }

  async function copyTextSafe(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast(okMsg || "已复制到剪贴板！");
    } catch (_) {
      showToast("复制失败，请手动长按复制");
    }
  }

  async function openCheatSheetModal() {
    if (!currentPlan || !window.Collab17CheatSheet) return;
    const modal = $("cheatSheetModal");
    const loading = $("sheetLoadingHint");
    const img = $("sheetPreviewImg");
    modal.classList.remove("hidden");
    loading.classList.remove("hidden");
    img.classList.add("hidden");
    latestSheetDataUrl = "";

    try {
      const dataUrl = await window.Collab17CheatSheet.renderCheatSheetDataUrl(
        currentPlan,
        practiceMeta.activeSession.selectedVariantId,
        DB,
        selectedLv9RouteId
      );
      latestSheetDataUrl = dataUrl;
      img.src = dataUrl;
      loading.classList.add("hidden");
      img.classList.remove("hidden");
    } catch (err) {
      loading.textContent = "生成失败，请重试或点击下方复制文字清单";
      console.error("CheatSheet error:", err);
    }
  }

  function closeCheatSheetModal() {
    $("cheatSheetModal")?.classList.add("hidden");
  }

  function bindHudAndSheetEvents() {
    $("btnEnterCompact")?.addEventListener("click", () => {
      setHudMode(true, true);
      showToast("已切换至单屏实战极简模式");
    });

    $("hudBtnExitCompact")?.addEventListener("click", () => {
      setHudMode(false, true);
    });

    $("hudGroupToggleBtn")?.addEventListener("click", () => {
      setHudDrawerOpen(!hudDrawerOpen);
    });

    $("hudUnitSearch")?.addEventListener("input", (e) => {
      hudSearchQuery = e.target.value;
      renderHudQuickLockDrawer();
    });

    $("hudClearSeenBtn")?.addEventListener("click", () => {
      seenUnits.clear();
      hudSearchQuery = "";
      if ($("hudUnitSearch")) $("hudUnitSearch").value = "";
      renderHudQuickLockDrawer();
      renderPickerTab();
    });

    document.querySelectorAll(".hud-stage-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        hudStage = btn.dataset.hudStage;
        renderMobileHud();
      });
    });

    $("hudResetChecksBtn")?.addEventListener("click", () => {
      hudCheckedUnits.clear();
      renderMobileHud();
    });

    $("hudBtnTheme")?.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      applyTheme(cur === "night" ? "paper" : "night");
    });

    $("hudBtnLogGame")?.addEventListener("click", () => {
      setHudMode(false, false);
      $("logGroupSelect").value = String(practiceMeta.activeSession.lockedGroupId || 36);
      switchMainTab("chronicle");
    });

    $("hudBtnTeamCode")?.addEventListener("click", () => openTeamCodeModal(hudStage));
    $("btnOpenTeamCode")?.addEventListener("click", () => openTeamCodeModal("lv9"));
    $("btnCloseTeamCode")?.addEventListener("click", closeTeamCodeModal);
    $("teamCodeModalBackdrop")?.addEventListener("click", closeTeamCodeModal);

    document.querySelectorAll("#teamCodeStagePills [data-tc-stage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        teamCodeStage = btn.dataset.tcStage;
        renderTeamCodeModal();
      });
    });

    $("btnCopyCostOrder")?.addEventListener("click", () => {
      const txt = buildByCostText(teamCodeStage);
      if (txt) copyTextSafe(txt, "已复制按费用分组的小队规划器速抄清单！");
    });

    $("btnSaveCustomCode")?.addEventListener("click", saveCustomTeamCode);

    $("hudBtnCheatSheet")?.addEventListener("click", openCheatSheetModal);
    $("btnOpenCheatSheet")?.addEventListener("click", openCheatSheetModal);
    $("btnCloseCheatSheet")?.addEventListener("click", closeCheatSheetModal);
    $("sheetModalBackdrop")?.addEventListener("click", closeCheatSheetModal);

    $("btnDownloadSheetPng")?.addEventListener("click", () => {
      if (!latestSheetDataUrl || !currentPlan) return;
      const a = document.createElement("a");
      a.href = latestSheetDataUrl;
      a.download = `S19_合奏十七_${currentPlan.group.code.replace("#", "")}组_单屏小抄.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("已保存高清竖版小抄图！");
    });

    $("btnCopyFullRoster")?.addEventListener("click", () => {
      if (!currentPlan || !window.Collab17CheatSheet) return;
      const text = window.Collab17CheatSheet.buildPlainTextRoster(
        currentPlan,
        practiceMeta.activeSession.selectedVariantId,
        DB,
        "all",
        selectedLv9RouteId
      );
      copyTextSafe(text, "已复制完整 Lv6/Lv9/Lv10 速查清单！");
    });
  }

  // ==================== 阵容码收藏 & 按费用分组小队规划器速抄 ====================

  function loadCustomCodes() {
    try {
      const raw = localStorage.getItem(LS_CUSTOM_CODES_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveCustomCodesList(list) {
    try {
      localStorage.setItem(LS_CUSTOM_CODES_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function getStageUnitIdsForModal(stageKey) {
    if (!currentPlan) return { title: "", unitIds: [] };
    if (stageKey === "lv6") {
      return {
        title: `Lv6 打工（${currentPlan.group.code} 组）`,
        unitIds: [...currentPlan.stages.earlyLv6.eval.unitIds],
      };
    }
    if (stageKey === "lv9") {
      const r = getActiveLv9Route();
      return {
        title: `Lv9 史密奇 · ${r.tag}（${currentPlan.group.code} 组）`,
        unitIds: [...r.eval.unitIds],
      };
    }
    const variants = currentPlan.endgameVariants;
    const activeVar =
      variants.find((v) => v.id === practiceMeta.activeSession.selectedVariantId) ||
      variants[0];
    return {
      title: `Lv10 大成 · ${activeVar.title.replace(/（.*?）/g, "")}`,
      unitIds: [...activeVar.eval.unitIds],
    };
  }

  function buildByCostGroups(unitIds) {
    const map = new Map();
    unitIds.forEach((uid) => {
      const u = DB.units[uid];
      if (!u) return;
      if (!map.has(u.cost)) map.set(u.cost, []);
      map.get(u.cost).push(u.name);
    });
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }

  function buildByCostText(stageKey) {
    const info = getStageUnitIdsForModal(stageKey);
    if (!info.unitIds.length) return "";
    const groups = buildByCostGroups(info.unitIds);
    return [
      `【${info.title} · 小队规划器按费用速抄】`,
      ...groups.map(([cost, names]) => `${cost}费：${names.join("、")}`),
    ].join("\n");
  }

  function openTeamCodeModal(initialStage = "lv9") {
    if (!currentPlan) return;
    teamCodeStage = initialStage;
    $("teamCodeModal")?.classList.remove("hidden");
    renderTeamCodeModal();
  }

  function closeTeamCodeModal() {
    $("teamCodeModal")?.classList.add("hidden");
  }

  function renderTeamCodeModal() {
    document.querySelectorAll("#teamCodeStagePills [data-tc-stage]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tcStage === teamCodeStage);
    });

    const info = getStageUnitIdsForModal(teamCodeStage);
    $("teamCodeCostTitle").textContent = `${info.title} · 按费用速抄`;
    const groups = buildByCostGroups(info.unitIds);
    $("teamCodeByCostWrap").innerHTML = groups
      .map(
        ([cost, names]) => `
        <div class="teamcode-cost-row">
          <span class="teamcode-cost-badge c${cost}">${cost}费</span>
          <span>${escapeHtml(names.join(" · "))}</span>
        </div>
      `
      )
      .join("");

    const list = loadCustomCodes();
    const wrap = $("customCodeList");
    if (list.length === 0) {
      wrap.innerHTML = `<div class="teamcode-note">暂无已收藏阵容码。在游戏里配好一次预设并复制阵容码，贴到上方保存即可每局一键复用。</div>`;
    } else {
      wrap.innerHTML = list
        .map(
          (item, idx) => `
          <div class="custom-code-item">
            <div class="custom-code-meta">
              <div class="custom-code-label">${escapeHtml(item.label)}</div>
              <div class="custom-code-val mono">${escapeHtml(item.code)}</div>
            </div>
            <div class="custom-code-btns">
              <button type="button" class="hud-mini-btn primary" data-copy-cc="${idx}">复制</button>
              <button type="button" class="hud-mini-btn subtle" data-del-cc="${idx}">删</button>
            </div>
          </div>
        `
        )
        .join("");

      wrap.querySelectorAll("[data-copy-cc]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = list[Number(btn.dataset.copyCc)];
          if (item) copyTextSafe(item.code, `已复制「${item.label}」，直接去游戏粘贴！`);
        });
      });
      wrap.querySelectorAll("[data-del-cc]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const next = list.filter((_, i) => i !== Number(btn.dataset.delCc));
          saveCustomCodesList(next);
          renderTeamCodeModal();
        });
      });
    }
  }

  function saveCustomTeamCode() {
    const labelEl = $("tcLabelInput");
    const codeEl = $("tcCodeInput");
    const code = (codeEl?.value || "").trim();
    if (!code) {
      showToast("请先粘贴金铲铲或云顶阵容码");
      return;
    }
    const label =
      (labelEl?.value || "").trim() ||
      `${currentPlan?.group?.code || ""} ${teamCodeStage.toUpperCase()} 预设码`;
    const list = loadCustomCodes();
    list.unshift({ label, code, savedAt: Date.now() });
    saveCustomCodesList(list.slice(0, 30));
    if (labelEl) labelEl.value = "";
    if (codeEl) codeEl.value = "";
    renderTeamCodeModal();
    showToast(`已收藏「${label}」`);
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  function recomputeAndRenderAll(initSandbox = false) {
    renderPinnedLockBar();
    renderBlueprintTab();
    if (initSandbox && currentPlan) {
      sandboxBoard = [...currentPlan.endgameVariants[0].eval.unitIds];
    }
    renderPickerTab();
    renderSandboxTab();
    renderChronicleTab();
    if (hudMode) {
      renderMobileHud();
    }
  }

  // ==================== 启动入口 ====================

  function init() {
    initTheme();
    initFormControls();
    bindGlobalEvents();
    initHudModePreference();
    registerServiceWorker();
    bootstrapData(false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
