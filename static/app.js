/**
 * Life OS · Auto Chess — 枰间留痕 (S19 棱彩音乐盛典)
 * 前端核心逻辑：低负担落笔、心境与四时观澜、双通道持久化
 */

(function () {
  "use strict";

  const S19 = window.LIFE_OS_S19;
  const LS_STATE_KEY = "life_os_autochess_s19_state_v1";
  const LS_LINDO_KEY = "life_os_autochess_lindo_cache_v1";
  const LS_THEME_KEY = "life_os_autochess_theme";
  const LS_DISMISS_PREVIEW = "life_os_autochess_dismiss_preview_v1";

  // 全局状态
  let appState = createDefaultState();
  let lindoFeed = {
    syncedAt: null,
    sourceAccount: "林小北Lindo（微信公众号）",
    skippedTftOnly: 0,
    articles: [],
  };
  let serverConnected = false;
  let isPreviewMode = false;

  // 当前落笔草稿与筛选态
  let draft = {
    editingId: null,
    placement: 3,
    mood: "clear",
    tags: new Set(),
    durationTouched: false,
    timeTouched: false,
  };

  let filters = {
    placement: "all",
    mood: "all",
    query: "",
  };

  let lindoFilters = {
    season: "S19",
    scope: "all",
    query: "",
  };

  const MOOD_MAP = Object.fromEntries(S19.moods.map((m) => [m.id, m]));
  const TAG_TYPE_MAP = Object.fromEntries(S19.stageTags.map((t) => [t.label, t.type]));

  function createDefaultState() {
    return {
      schemaVersion: 1,
      season: "S19 · 棱彩音乐盛典",
      updatedAt: null,
      profile: {
        defaultMode: "排位",
        currentTier: "翡翠 IV",
        currentLp: 0,
        dailyGentleLimitMinutes: 120,
        lateNightHour: 23,
        customLineups: [],
        customTags: [],
      },
      entries: [],
      insights: [
        {
          id: "seed-boundary-1",
          category: "boundary",
          title: "夜深止弈，留白明日",
          content: "若时过子夜或觉神思倦怠，当局终了便阖枰歇息，不以疲惫之身追逐胜负。",
          createdAt: "2026-12-03",
          pinned: true,
        },
        {
          id: "seed-craft-1",
          category: "craft",
          title: "S19 棱彩初探：顺牌听曲，不强求硬玩",
          content: "新季混音台机制百花齐放，前中期留意隐藏弈子解锁条件与来牌节奏，顺势定阵。",
          createdAt: "2026-12-03",
          pinned: true,
        },
      ],
    };
  }

  // ==================== 工具函数 ====================

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatLocalInputTime(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
      date.getHours()
    )}:${pad(date.getMinutes())}`;
  }

  function formatReadableTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr.replace("T", " ").slice(0, 16);
    const pad = (n) => String(n).padStart(2, "0");
    const period = getCustomPeriod(isoStr);
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
      d.getMinutes()
    )} · ${period.label}`;
  }

  function formatDurationTotal(totalMinutes) {
    const mins = Math.max(0, Math.round(totalMinutes || 0));
    if (mins < 60) return `${mins} 分钟`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
  }

  function getCustomPeriod(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    const h = isNaN(d.getTime()) ? 20 : d.getHours();
    const lateHour = Number(appState.profile?.lateNightHour ?? 23);

    if (lateHour === 0) {
      if (h >= 0 && h < 5) return { id: "latenight", label: "夜深" };
      if (h >= 5 && h < 12) return { id: "morning", label: "晨光" };
      if (h >= 12 && h < 18) return { id: "afternoon", label: "午后" };
      return { id: "evening", label: "灯下" };
    } else {
      if (h >= lateHour || h < 5) return { id: "latenight", label: "夜深" };
      if (h >= 5 && h < 12) return { id: "morning", label: "晨光" };
      if (h >= 12 && h < 18) return { id: "afternoon", label: "午后" };
      return { id: "evening", label: "灯下" };
    }
  }

  function getLocalDateKey(dateOrIso) {
    const d = typeof dateOrIso === "string" ? new Date(dateOrIso) : dateOrIso;
    if (isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function parseTierString(tierStr) {
    const raw = (tierStr || "翡翠 IV").trim();
    const noSubMajors = ["未定级", "超凡大师", "傲世宗师", "最强王者"];
    for (const m of noSubMajors) {
      if (raw.startsWith(m)) return { major: m, sub: "" };
    }
    const parts = raw.split(/\s+/);
    const major = S19.majorTiers.includes(parts[0]) ? parts[0] : "翡翠";
    const sub = S19.subTiers.includes(parts[1]) ? parts[1] : "IV";
    return { major, sub };
  }

  function composeTierString(major, sub) {
    const noSubMajors = ["未定级", "超凡大师", "傲世宗师", "最强王者"];
    if (noSubMajors.includes(major)) return major;
    return `${major} ${sub || "IV"}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add("hidden");
    }, 2600);
  }

  // ==================== 数据读取与持久化 ====================

  async function loadState() {
    try {
      const resp = await fetch("/api/state", { cache: "no-store" });
      if (!resp.ok) throw new Error("API status " + resp.status);
      const serverData = await resp.json();
      appState = mergeWithDefaults(serverData);
      serverConnected = true;
      localStorage.setItem(LS_STATE_KEY, JSON.stringify(appState));
      updateSyncIndicator(true);
    } catch (_) {
      serverConnected = false;
      const cached = localStorage.getItem(LS_STATE_KEY);
      if (cached) {
        try {
          appState = mergeWithDefaults(JSON.parse(cached));
        } catch (e) {
          appState = createDefaultState();
        }
      }
      updateSyncIndicator(false);
    }

    // 初次开启且尚无真实记录时，若未主动关闭过示例，则默认开启非侵入式示例观澜
    if (
      appState.entries.length === 0 &&
      localStorage.getItem(LS_DISMISS_PREVIEW) !== "1"
    ) {
      isPreviewMode = true;
    }
  }

  function mergeWithDefaults(incoming) {
    const base = createDefaultState();
    if (!incoming || typeof incoming !== "object") return base;
    return {
      ...base,
      ...incoming,
      profile: {
        ...base.profile,
        ...(incoming.profile || {}),
      },
      entries: Array.isArray(incoming.entries) ? incoming.entries : [],
      insights: Array.isArray(incoming.insights) ? incoming.insights : base.insights,
    };
  }

  async function saveState() {
    appState.updatedAt = new Date().toISOString();
    localStorage.setItem(LS_STATE_KEY, JSON.stringify(appState));

    if (serverConnected) {
      try {
        const resp = await fetch("/api/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profile: appState.profile,
            entries: appState.entries,
            insights: appState.insights,
          }),
        });
        if (!resp.ok) throw new Error("Save failed");
        const res = await resp.json();
        if (res.state) {
          appState = mergeWithDefaults(res.state);
        }
        updateSyncIndicator(true);
      } catch (_) {
        serverConnected = false;
        updateSyncIndicator(false);
      }
    }
  }

  function updateSyncIndicator(connected) {
    const badge = $("syncStatus");
    const text = $("syncText");
    if (connected) {
      badge.classList.remove("offline");
      text.textContent = "已连结 Life OS 本地卷宗";
      badge.title = "每次落笔自动同步至 data/chronicle.json 与 弈事手札_S19.md";
    } else {
      badge.classList.add("offline");
      text.textContent = "浏览器本地暂存";
      badge.title = "双击「启动 · 枰间留痕.command」即可开启本地文件实时落盘";
    }
  }

  // 当前用于观澜与卷宗展示的数据源（真实手札 vs 示例观澜）
  function getActiveEntries() {
    const source = isPreviewMode ? S19.sampleEntries : appState.entries;
    return [...source].sort((a, b) =>
      String(b.playedAt || "").localeCompare(String(a.playedAt || ""))
    );
  }

  // ==================== 主题与布局控制 ====================

  function initTheme() {
    const saved = localStorage.getItem(LS_THEME_KEY) || "paper";
    applyTheme(saved);
    $("btnTheme").addEventListener("click", () => {
      const next =
        document.documentElement.getAttribute("data-theme") === "night"
          ? "paper"
          : "night";
      applyTheme(next);
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(LS_THEME_KEY, theme);
    $("themeLabel").textContent = theme === "night" ? "宣纸 · 昼" : "夜阑 · 暮";
  }

  function initGlobalControls() {
    // 切换示例预览
    $("btnTogglePreview").addEventListener("click", () => {
      isPreviewMode = !isPreviewMode;
      if (!isPreviewMode) {
        localStorage.setItem(LS_DISMISS_PREVIEW, "1");
      }
      renderAll();
      showToast(
        isPreviewMode
          ? "已开启示例观澜（不会改动你的真实存档）"
          : "已回到你的真实手札"
      );
    });

    $("btnExitPreview").addEventListener("click", () => {
      isPreviewMode = false;
      localStorage.setItem(LS_DISMISS_PREVIEW, "1");
      renderAll();
      $("lineupInput").focus();
      showToast("示例已隐去，静候你的 S19 首局落笔");
    });

    // 收起/展开左侧落笔台
    $("btnToggleComposer").addEventListener("click", () => {
      const grid = $("workspaceGrid");
      const collapsed = grid.classList.toggle("composer-collapsed");
      $("btnToggleComposer").textContent = collapsed ? "展开落笔台" : "收起落笔台";
      // 触发图表尺寸重绘
      renderTrajectoryChart(getActiveEntries());
    });

    // 右侧三视图切换
    document.querySelectorAll(".folio-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        switchTab(target);
      });
    });

    // 导出与备份
    $("btnExportMd").addEventListener("click", exportMarkdownFile);
    $("btnExportJson").addEventListener("click", exportJsonBackup);
    $("inputImportJson").addEventListener("change", handleImportJson);
  }

  function switchTab(tabId) {
    document.querySelectorAll(".folio-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabId);
    });
    document.querySelectorAll(".folio-view").forEach((v) => {
      v.classList.toggle("active", v.id === `view-${tabId}`);
    });
    if (tabId === "observatory") {
      renderTrajectoryChart(getActiveEntries());
    }
  }

  // ==================== 左侧落笔台构建 ====================

  function initComposer() {
    // 1. 顺位 1~8
    const placeGrid = $("placementGrid");
    placeGrid.innerHTML = "";
    for (let p = 1; p <= 8; p++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "place-btn";
      btn.dataset.place = String(p);
      btn.textContent = String(p);
      btn.addEventListener("click", () => selectPlacement(p));
      placeGrid.appendChild(btn);
    }

    // 2. 完整曲谱抽屉开关
    $("btnToggleLineupGroups").addEventListener("click", () => {
      const drawer = $("fullLineupDrawer");
      const hidden = drawer.classList.toggle("hidden");
      $("btnToggleLineupGroups").textContent = hidden
        ? "展开全部曲谱 ▾"
        : "收起全部曲谱 ▴";
    });

    $("lineupInput").addEventListener("input", syncActiveLineupChip);

    // 3. 心境五格
    const moodGrid = $("moodSelector");
    moodGrid.innerHTML = "";
    S19.moods.forEach((m) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mood-btn";
      btn.dataset.mood = m.id;
      btn.dataset.tone = m.tone;
      btn.innerHTML = `<span class="mood-dot"></span><span class="mood-short">${escapeHtml(
        m.short
      )}</span>`;
      btn.addEventListener("click", () => selectMood(m.id));
      moodGrid.appendChild(btn);
    });

    // 4. 细目折叠区
    $("btnToggleDetails").addEventListener("click", () => {
      const panel = $("detailsPanel");
      const hidden = panel.classList.toggle("hidden");
      $("detailsCaret").textContent = hidden ? "细目选填 ▾" : "收起细目 ▴";
    });

    // 模式下拉
    const modeSel = $("modeSelect");
    modeSel.innerHTML = S19.modes
      .map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
      .join("");
    modeSel.addEventListener("change", () => {
      $("rankDetailRow").classList.toggle("hidden", modeSel.value !== "排位");
      updateDetailsSummary();
    });

    // 段位下拉
    const majorSel = $("majorTierSelect");
    majorSel.innerHTML = S19.majorTiers
      .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
      .join("");
    const subSel = $("subTierSelect");
    subSel.innerHTML = S19.subTiers
      .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
      .join("");

    majorSel.addEventListener("change", () => {
      syncSubTierVisibility();
      updateDetailsSummary();
    });
    subSel.addEventListener("change", updateDetailsSummary);

    // 时长快捷胶囊
    $("durationInput").addEventListener("input", () => {
      draft.durationTouched = true;
      updateDetailsSummary();
    });
    document.querySelectorAll("[data-dur]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("durationInput").value = btn.dataset.dur;
        draft.durationTouched = true;
        updateDetailsSummary();
      });
    });

    // 时刻控制
    $("playedAtInput").addEventListener("change", () => {
      draft.timeTouched = true;
      updateDetailsSummary();
    });
    $("btnNowTime").addEventListener("click", () => {
      $("playedAtInput").value = formatLocalInputTime(new Date());
      draft.timeTouched = false;
      updateDetailsSummary();
    });

    // 舞台印记胶囊
    renderStageTagChips();

    // 取消编辑
    $("btnCancelEdit").addEventListener("click", () => {
      resetComposerToFresh();
    });

    // 表单提交 & 快捷键 ⌘ + Enter
    $("entryForm").addEventListener("submit", handleEntrySubmit);
    $("entryForm").addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        $("entryForm").requestSubmit();
      }
    });

    resetComposerToFresh();
  }

  function syncSubTierVisibility() {
    const major = $("majorTierSelect").value;
    const noSub = ["未定级", "超凡大师", "傲世宗师", "最强王者"].includes(major);
    $("subTierSelect").classList.toggle("hidden", noSub);
  }

  function selectPlacement(p) {
    draft.placement = p;
    document.querySelectorAll(".place-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.place) === p);
    });

    const hints = {
      1: "第 1 名 · 登顶独奏，荡气回肠",
      2: "第 2 名 · 决赛惜败，亦是佳局",
      3: "第 3 名 · 前四入席，稳健从容",
      4: "第 4 名 · 恰入前四，收放有度",
      5: "第 5 名 · 一步之遥，留得青山",
      6: "第 6 名 · 中途暂歇，顺势调整",
      7: "第 7 名 · 节奏受阻，无妨重整",
      8: "第 8 名 · 速战离席，权作试音",
    };
    $("placementHint").textContent = hints[p] || "";

    if (!draft.durationTouched && !draft.editingId) {
      $("durationInput").value = S19.durationByPlacement[p] || 32;
    }
    updateDetailsSummary();
  }

  function selectMood(moodId) {
    draft.mood = moodId;
    document.querySelectorAll(".mood-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mood === moodId);
    });
    const m = MOOD_MAP[moodId];
    if (m) {
      $("moodDescHint").textContent = m.desc;
    }
  }

  function renderLineupSelectors() {
    // 统计用户真实常用阵容，优先排在快捷栏最前
    const freq = new Map();
    appState.entries.forEach((e) => {
      if (e.lineup) freq.set(e.lineup, (freq.get(e.lineup) || 0) + 1);
    });
    (appState.profile.customLineups || []).forEach((name) => {
      if (!freq.has(name)) freq.set(name, 0.5);
    });

    const userFrequent = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    const defaultQuick = [
      "K/DA",
      "真实伤害",
      "心之钢",
      "五杀乐队",
      "古典乐",
      "爵士乐",
      "国风",
      "海之歌",
      "花式射手",
      "编舞师",
    ];

    const quickList = [];
    [...userFrequent, ...defaultQuick].forEach((name) => {
      if (name && !quickList.includes(name) && quickList.length < 11) {
        quickList.push(name);
      }
    });

    const quickWrap = $("quickLineupChips");
    quickWrap.innerHTML = "";
    quickList.forEach((name) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip lineup-chip";
      chip.dataset.lineup = name;
      chip.textContent = name;
      chip.title = "点击设为主修乐章；按住 Shift 点击可填入副羁绊";
      chip.addEventListener("click", (ev) => handleLineupChipClick(name, ev.shiftKey));
      quickWrap.appendChild(chip);
    });

    // 完整分组抽屉（同时融入林小北 S19 新谱阵容芯片）
    const drawer = $("fullLineupDrawer");
    drawer.innerHTML = "";

    const lindoS19Names = [];
    (lindoFeed.articles || []).forEach((a) => {
      if (a.season === "S19" && a.lineupName && !a.isCollection) {
        if (!lindoS19Names.includes(a.lineupName)) {
          lindoS19Names.push(a.lineupName);
        }
      }
    });

    const allGroups = [...S19.lineupGroups];
    if (lindoS19Names.length > 0) {
      allGroups.unshift({
        group: "小北 S19 新谱",
        items: lindoS19Names.slice(0, 10).map((n) => ({
          name: n,
          hint: "来自林小北Lindo 公众号 S19 推荐构筑",
        })),
      });
    }

    allGroups.forEach((grp) => {
      const div = document.createElement("div");
      div.className = "drawer-group";
      div.innerHTML = `<span class="drawer-group-label">${escapeHtml(
        grp.group
      )}（Shift+点击可作副羁绊）</span>`;
      const wrap = document.createElement("div");
      wrap.className = "chip-wrap compact";
      grp.items.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip lineup-chip";
        btn.dataset.lineup = item.name;
        btn.textContent = item.name;
        btn.title = item.hint;
        btn.addEventListener("click", (ev) =>
          handleLineupChipClick(item.name, ev.shiftKey)
        );
        wrap.appendChild(btn);
      });
      div.appendChild(wrap);
      drawer.appendChild(div);
    });

    syncActiveLineupChip();
  }

  function handleLineupChipClick(name, asSecondary) {
    if (asSecondary && $("lineupInput").value.trim()) {
      $("secondaryInput").value = name;
    } else {
      $("lineupInput").value = name;
    }
    syncActiveLineupChip();
  }

  function syncActiveLineupChip() {
    const val = $("lineupInput").value.trim();
    document.querySelectorAll(".lineup-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.lineup === val);
    });
  }

  function renderStageTagChips() {
    const wrap = $("stageTagsWrap");
    wrap.innerHTML = "";
    S19.stageTags.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `chip tag-chip ${t.type === "reflect" ? "reflect" : ""}`;
      btn.dataset.tag = t.label;
      btn.textContent = t.label;
      btn.addEventListener("click", () => {
        if (draft.tags.has(t.label)) {
          draft.tags.delete(t.label);
        } else {
          draft.tags.add(t.label);
        }
        syncStageTagChips();
      });
      wrap.appendChild(btn);
    });
  }

  function syncStageTagChips() {
    document.querySelectorAll(".tag-chip").forEach((b) => {
      b.classList.toggle("active", draft.tags.has(b.dataset.tag));
    });
  }

  function updateDetailsSummary() {
    const mode = $("modeSelect").value || "排位";
    const tier = composeTierString(
      $("majorTierSelect").value,
      $("subTierSelect").value
    );
    const dur = $("durationInput").value || 32;
    const playedVal = $("playedAtInput").value;
    const period = getCustomPeriod(playedVal);
    const timeLabel = draft.timeTouched && playedVal
      ? `${playedVal.slice(5, 16).replace("T", " ")} (${period.label})`
      : `此刻 · ${period.label}`;

    const modePart = mode === "排位" ? `${mode} · ${tier}` : mode;
    $("detailsSummaryText").textContent = `${modePart} · 约 ${dur} 分钟 · ${timeLabel}`;
  }

  function resetComposerToFresh() {
    draft = {
      editingId: null,
      placement: 3,
      mood: "clear",
      tags: new Set(),
      durationTouched: false,
      timeTouched: false,
    };

    $("composerTitle").textContent = "落笔一局";
    $("composerSubtitle").textContent = "点选关键刻度即可存档，余者丰俭由人";
    $("submitBtnText").textContent = "落笔存档";
    $("btnCancelEdit").classList.add("hidden");
    document.querySelector(".composer-card").classList.remove("editing");

    $("lineupInput").value = "";
    $("secondaryInput").value = "";
    $("noteInput").value = "";
    $("lpDeltaInput").value = "";

    const mode = appState.profile.defaultMode || "排位";
    $("modeSelect").value = S19.modes.includes(mode) ? mode : "排位";
    $("rankDetailRow").classList.toggle("hidden", $("modeSelect").value !== "排位");

    const parsedTier = parseTierString(appState.profile.currentTier);
    $("majorTierSelect").value = parsedTier.major;
    if (parsedTier.sub) $("subTierSelect").value = parsedTier.sub;
    syncSubTierVisibility();

    $("playedAtInput").value = formatLocalInputTime(new Date());

    selectPlacement(3);
    selectMood("clear");
    syncActiveLineupChip();
    syncStageTagChips();
    updateDetailsSummary();
  }

  function loadEntryIntoComposer(entryId) {
    const entry = appState.entries.find((e) => e.id === entryId);
    if (!entry) return;

    draft = {
      editingId: entry.id,
      placement: Number(entry.placement) || 4,
      mood: entry.mood || "clear",
      tags: new Set(entry.tags || []),
      durationTouched: true,
      timeTouched: true,
    };

    $("composerTitle").textContent = "修订手札";
    $("composerSubtitle").textContent = `正在修订 ${formatReadableTime(entry.playedAt)} 的记录`;
    $("submitBtnText").textContent = "保存修订";
    $("btnCancelEdit").classList.remove("hidden");
    document.querySelector(".composer-card").classList.add("editing");

    selectPlacement(draft.placement);
    selectMood(draft.mood);

    $("lineupInput").value = entry.lineup || "";
    $("secondaryInput").value = entry.secondaryTrait || "";
    $("noteInput").value = entry.note || "";
    $("durationInput").value = entry.durationMinutes || 32;
    $("modeSelect").value = entry.mode || "排位";
    $("rankDetailRow").classList.toggle("hidden", $("modeSelect").value !== "排位");

    const parsed = parseTierString(entry.tierSnapshot || appState.profile.currentTier);
    $("majorTierSelect").value = parsed.major;
    if (parsed.sub) $("subTierSelect").value = parsed.sub;
    syncSubTierVisibility();

    $("lpDeltaInput").value =
      entry.lpDelta !== null && entry.lpDelta !== undefined ? entry.lpDelta : "";
    $("playedAtInput").value = (entry.playedAt || "").slice(0, 16) || formatLocalInputTime();

    syncActiveLineupChip();
    syncStageTagChips();
    updateDetailsSummary();

    // 展开细目方便核对
    $("detailsPanel").classList.remove("hidden");
    $("detailsCaret").textContent = "收起细目 ▴";

    // 若落笔台被折叠则自动展开
    const grid = $("workspaceGrid");
    if (grid.classList.contains("composer-collapsed")) {
      grid.classList.remove("composer-collapsed");
      $("btnToggleComposer").textContent = "收起落笔台";
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleEntrySubmit(e) {
    e.preventDefault();
    const lineup = $("lineupInput").value.trim() || "随心混音";
    const secondaryTrait = $("secondaryInput").value.trim();
    const note = $("noteInput").value.trim();
    const mode = $("modeSelect").value || "排位";
    const durationMinutes = Math.max(
      5,
      Math.min(120, Number($("durationInput").value) || 32)
    );
    const tierSnapshot =
      mode === "排位"
        ? composeTierString($("majorTierSelect").value, $("subTierSelect").value)
        : "";
    const lpRaw = $("lpDeltaInput").value.trim();
    const lpDelta = lpRaw === "" ? null : Number(lpRaw);

    const playedAt = draft.timeTouched
      ? $("playedAtInput").value || formatLocalInputTime(new Date())
      : draft.editingId
      ? $("playedAtInput").value
      : formatLocalInputTime(new Date());

    const record = {
      id: draft.editingId || `s19-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      playedAt,
      placement: draft.placement,
      lineup,
      secondaryTrait,
      mood: draft.mood,
      durationMinutes,
      mode,
      tierSnapshot,
      lpDelta,
      tags: [...draft.tags],
      note,
    };

    const wasEditing = Boolean(draft.editingId);
    if (wasEditing) {
      const idx = appState.entries.findIndex((item) => item.id === draft.editingId);
      if (idx >= 0) appState.entries[idx] = record;
    } else {
      appState.entries.unshift(record);
    }

    // 记住最近使用的模式、段位与自定义阵容，降低后续维护成本
    appState.profile.defaultMode = mode;
    if (mode === "排位" && tierSnapshot) {
      appState.profile.currentTier = tierSnapshot;
      if (lpDelta !== null && !isNaN(lpDelta)) {
        appState.profile.currentLp = Math.max(
          0,
          (Number(appState.profile.currentLp) || 0) + lpDelta
        );
      }
    }

    const presetNames = new Set(
      S19.lineupGroups.flatMap((g) => g.items.map((i) => i.name))
    );
    if (
      lineup &&
      !presetNames.has(lineup) &&
      !appState.profile.customLineups.includes(lineup)
    ) {
      appState.profile.customLineups.unshift(lineup);
    }

    // 一旦有真实落笔，自动告别示例预览态
    if (isPreviewMode) {
      isPreviewMode = false;
      localStorage.setItem(LS_DISMISS_PREVIEW, "1");
    }

    await saveState();
    resetComposerToFresh();
    renderAll();

    showToast(
      wasEditing
        ? "手札修订已落盘"
        : `已落笔存档：第 ${record.placement} 名 · ${record.lineup}`
    );
  }

  // ==================== 观澜台渲染（数据与状况） ====================

  function renderObservatory(entries) {
    renderMirrorCallout(entries);
    renderPillarMetrics(entries);
    renderTrajectoryChart(entries);
    renderMoodBreakdown(entries);
    renderPeriodBreakdown(entries);
    renderLineupAffinity(entries);
    renderRhythmCalendar(entries);
  }

  function renderMirrorCallout(entries) {
    const box = $("mirrorCallout");
    const head = $("mirrorHeadline");
    const sub = $("mirrorSubtext");
    box.className = "mirror-callout";

    if (entries.length === 0) {
      box.classList.add("tone-explore");
      head.textContent = "新季初启，静候落笔。";
      sub.textContent =
        "S19【棱彩音乐盛典】今日启幕。对局终了时，在左侧轻点顺位、乐章与心境，十秒即可将流逝的时间沉淀为自己的手札。";
      return;
    }

    const todayKey = getLocalDateKey(new Date());
    const todayEntries = entries.filter(
      (e) => getLocalDateKey(e.playedAt) === todayKey
    );
    const todayMins = todayEntries.reduce(
      (acc, e) => acc + (Number(e.durationMinutes) || 30),
      0
    );
    const limitMins = Number(appState.profile.dailyGentleLimitMinutes) || 120;

    const latest = entries[0];
    const recent3 = entries.slice(0, 3);
    const recent5 = entries.slice(0, 5);
    const fatiguedRecent = recent3.filter((e) => e.mood === "fatigued").length;
    const exploreRecent = recent5.filter((e) => e.mood === "explore").length;

    const avgRecent =
      recent5.reduce((s, e) => s + Number(e.placement || 4), 0) / recent5.length;

    if (latest.mood === "fatigued" || fatiguedRecent >= 2) {
      box.classList.add("tone-caution");
      head.textContent = "神思略显倦怠，此时阖枰最为得体。";
      sub.textContent =
        "近局已现疲态。珍视时间的真义，在于尽兴时全神投入，亦在于困乏时坦然止步，留清朗精神予明日。";
    } else if (!isPreviewMode && todayMins >= limitMins) {
      box.classList.add("tone-caution");
      head.textContent = `今日已驻足 ${formatDurationTotal(todayMins)}（共 ${todayEntries.length} 局），已达预设从容刻度。`;
      sub.textContent = `你为自己设定的单日温和上限为 ${limitMins} 分钟。好曲亦有终章，不妨起身舒展、饮茶歇目。`;
    } else if (exploreRecent >= Math.ceil(recent5.length * 0.6)) {
      box.classList.add("tone-explore");
      head.textContent = `新季求索之中 · 近 ${recent5.length} 局均顺位 ${avgRecent.toFixed(1)}`;
      sub.textContent =
        "初探 S19 混音台与隐藏弈子解锁机制，顺位起伏皆是寻常试音，保持好奇与从容即可。";
    } else {
      const calmRecent = recent5.filter((e) =>
        ["clear", "flow", "explore"].includes(e.mood)
      ).length;
      head.textContent = `近 ${recent5.length} 局平均顺位 ${avgRecent.toFixed(
        2
      )} · 心境澄明 ${calmRecent}/${recent5.length} 局`;
      sub.textContent =
        avgRecent <= 3.8
          ? "近期博弈进退有据，乐章混音与节奏把控俱佳，余音清朗。"
          : "胜败流转本是棋枰常态，守住澄明心绪，顺来牌而听曲，佳局自会相逢。";
    }
  }

  function renderPillarMetrics(entries) {
    const todayKey = getLocalDateKey(new Date());
    const todayEntries = entries.filter(
      (e) => getLocalDateKey(e.playedAt) === todayKey
    );
    const todayMins = todayEntries.reduce(
      (s, e) => s + (Number(e.durationMinutes) || 30),
      0
    );

    if (entries.length === 0) {
      $("metricTime").textContent = "0 分钟";
      $("metricTimeSub").textContent = "尚无对局沉淀";
      $("metricAvgPlace").textContent = "—";
      $("metricTop4Sub").textContent = "前四入席 — · 登顶 —";
      $("metricCalmRate").textContent = "—";
      $("metricMoodSub").textContent = "澄明 / 尽兴 / 求索占比";
      $("metricCurrentTier").textContent = appState.profile.currentTier || "未定级";
      $("metricTodayRhythm").textContent = "今日驻足 0 分钟";
      return;
    }

    const total = entries.length;
    const totalMins = entries.reduce(
      (s, e) => s + (Number(e.durationMinutes) || 30),
      0
    );
    const avgMins = Math.round(totalMins / total);

    const sumPlace = entries.reduce((s, e) => s + Number(e.placement || 4), 0);
    const avgPlace = sumPlace / total;
    const top4Count = entries.filter((e) => Number(e.placement) <= 4).length;
    const firstCount = entries.filter((e) => Number(e.placement) === 1).length;
    const top4Rate = Math.round((top4Count / total) * 100);

    const calmCount = entries.filter((e) =>
      ["clear", "flow", "explore"].includes(e.mood)
    ).length;
    const calmRate = Math.round((calmCount / total) * 100);

    // 找出最常出现的心境
    const moodCounts = {};
    entries.forEach((e) => {
      moodCounts[e.mood] = (moodCounts[e.mood] || 0) + 1;
    });
    const topMoodId = Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
    const topMoodLabel = MOOD_MAP[topMoodId]?.short || "澄明";

    const latestRanked = entries.find((e) => e.mode === "排位" && e.tierSnapshot);
    const tierDisplay = isPreviewMode
      ? latestRanked?.tierSnapshot || "铂金 II"
      : appState.profile.currentTier || latestRanked?.tierSnapshot || "未定级";

    $("metricTime").textContent = formatDurationTotal(totalMins);
    $("metricTimeSub").textContent = `共 ${total} 局 · 均局 ${avgMins} 分钟`;

    $("metricAvgPlace").textContent = avgPlace.toFixed(2);
    $("metricTop4Sub").textContent = `前四 ${top4Rate}% (${top4Count}局) · 登顶 ${firstCount}局`;

    $("metricCalmRate").textContent = `${calmRate}%`;
    $("metricMoodSub").textContent = `良性心流 ${calmCount}/${total} 局 · 常处「${topMoodLabel}」`;

    $("metricCurrentTier").textContent = tierDisplay;
    $("metricTodayRhythm").textContent = `今日驻足 ${formatDurationTotal(todayMins)}（${todayEntries.length} 局）`;
  }

  // 五线谱顺位与心境流转图 (SVG)
  function renderTrajectoryChart(entriesDesc) {
    const container = $("trajectoryContainer");
    const tooltip = $("chartTooltip");

    if (!entriesDesc || entriesDesc.length === 0) {
      container.innerHTML = `
        <div class="empty-stage">
          <div>尚无谱线轨迹</div>
          <div class="field-hint">落笔首局后，顺位音符与心境色泽将在此处徐徐铺展</div>
        </div>
      `;
      return;
    }

    // 取最近 20 局，按时间从旧到新排列（左 -> 右）
    const series = entriesDesc.slice(0, 20).reverse();
    const width = Math.max(container.clientWidth || 720, 520);
    const height = 216;
    const padL = 38;
    const padR = 26;
    const padT = 18;
    const padB = 28;

    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const yForPlace = (p) => padT + ((p - 1) / 7) * plotH;
    const xForIdx = (i) =>
      series.length === 1
        ? padL + plotW / 2
        : padL + (i / (series.length - 1)) * plotW;

    const toneVar = {
      sage: "var(--sage)",
      amber: "var(--amber)",
      slate: "var(--slate)",
      ochre: "var(--ochre)",
      terracotta: "var(--terracotta)",
    };

    let staffLines = "";
    for (let p = 1; p <= 8; p++) {
      const y = yForPlace(p).toFixed(1);
      staffLines += `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="var(--staff-line)" stroke-width="1" />
        <text x="${padL - 12}" y="${Number(y) + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="11" font-family="SF Mono, monospace">${p}</text>
      `;
    }

    // 4.5 名入席分水线
    const waterY = ((yForPlace(4) + yForPlace(5)) / 2).toFixed(1);
    const waterlineSvg = `
      <line x1="${padL}" y1="${waterY}" x2="${width - padR}" y2="${waterY}" stroke="var(--waterline)" stroke-width="1.2" stroke-dasharray="4 4" />
      <text x="${width - padR}" y="${Number(waterY) - 5}" text-anchor="end" fill="var(--ink-muted)" font-size="10.5">前四入席线</text>
    `;

    // 连线路径
    const coords = series.map((e, idx) => ({
      x: xForIdx(idx),
      y: yForPlace(Math.min(8, Math.max(1, Number(e.placement) || 4))),
      entry: e,
    }));

    let pathSvg = "";
    if (coords.length > 1) {
      const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
      pathSvg = `<polyline points="${pts}" fill="none" stroke="var(--border-strong)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />`;
    }

    let nodesSvg = "";
    let prevDatePart = "";
    coords.forEach((c, idx) => {
      const mood = MOOD_MAP[c.entry.mood] || MOOD_MAP.clear;
      const color = toneVar[mood.tone] || "var(--sage)";
      const isFirst = Number(c.entry.placement) === 1;
      const rawPlayed = c.entry.playedAt || "";
      const datePart = rawPlayed.slice(5, 10).replace("-", "/");
      const timePart = rawPlayed.slice(11, 16);
      const axisLabel =
        datePart && datePart === prevDatePart && timePart ? timePart : datePart;
      if (datePart) prevDatePart = datePart;

      const showLabel =
        coords.length <= 10 ||
        idx === 0 ||
        idx === coords.length - 1 ||
        idx % 2 === 0;

      nodesSvg += `
        <g class="staff-point-group" data-idx="${idx}">
          ${
            isFirst
              ? `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(
                  1
                )}" r="9.5" fill="none" stroke="var(--amber)" stroke-width="1.2" opacity="0.65" />`
              : ""
          }
          <circle
            class="staff-node"
            cx="${c.x.toFixed(1)}"
            cy="${c.y.toFixed(1)}"
            r="${isFirst ? 5.6 : 5}"
            fill="${color}"
            stroke="var(--bg-surface)"
            stroke-width="1.8"
          />
          ${
            showLabel
              ? `<text x="${c.x.toFixed(1)}" y="${
                  height - 6
                }" text-anchor="middle" fill="var(--ink-muted)" font-size="10.5" font-family="SF Mono, monospace">${escapeHtml(
                  axisLabel
                )}</text>`
              : ""
          }
        </g>
      `;
    });

    container.innerHTML = `
      <svg class="staff-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="近局顺位与心境谱线图">
        ${staffLines}
        ${waterlineSvg}
        ${pathSvg}
        ${nodesSvg}
      </svg>
    `;

    // 悬停提示
    container.querySelectorAll(".staff-point-group").forEach((g) => {
      const idx = Number(g.dataset.idx);
      const item = coords[idx]?.entry;
      if (!item) return;

      g.addEventListener("mouseenter", (ev) => {
        const mood = MOOD_MAP[item.mood] || MOOD_MAP.clear;
        const lineupText = item.secondaryTrait
          ? `${item.lineup} · ${item.secondaryTrait}`
          : item.lineup;
        tooltip.innerHTML = `
          <div class="tt-top">
            <span>第 ${escapeHtml(item.placement)} 名 · ${escapeHtml(lineupText)}</span>
          </div>
          <div class="tt-meta">${escapeHtml(formatReadableTime(item.playedAt))} ｜ 心境：${escapeHtml(
          mood.label
        )}</div>
          ${
            item.note
              ? `<div class="tt-note">${escapeHtml(item.note)}</div>`
              : ""
          }
        `;
        tooltip.classList.remove("hidden");
        positionTooltip(ev, tooltip);
      });

      g.addEventListener("mousemove", (ev) => positionTooltip(ev, tooltip));
      g.addEventListener("mouseleave", () => tooltip.classList.add("hidden"));
    });
  }

  function positionTooltip(ev, tooltip) {
    const pad = 14;
    let x = ev.clientX + pad;
    let y = ev.clientY - 12;
    const rect = tooltip.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 12) {
      x = ev.clientX - rect.width - pad;
    }
    if (y + rect.height > window.innerHeight - 12) {
      y = window.innerHeight - rect.height - 12;
    }
    tooltip.style.left = `${Math.max(8, x)}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  }

  function renderMoodBreakdown(entries) {
    const wrap = $("moodBreakdown");
    if (entries.length === 0) {
      wrap.innerHTML = `<div class="empty-stage">记录数局后，此处将映照各心境下的顺位与时长</div>`;
      return;
    }

    const total = entries.length;
    const colorMap = {
      sage: "var(--sage)",
      amber: "var(--amber)",
      slate: "var(--slate)",
      ochre: "var(--ochre)",
      terracotta: "var(--terracotta)",
    };

    wrap.innerHTML = S19.moods
      .map((m) => {
        const list = entries.filter((e) => e.mood === m.id);
        const count = list.length;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        const avg =
          count > 0
            ? (
                list.reduce((s, e) => s + Number(e.placement || 4), 0) / count
              ).toFixed(2)
            : "—";
        const mins = list.reduce(
          (s, e) => s + (Number(e.durationMinutes) || 30),
          0
        );

        return `
          <div class="breakdown-row">
            <div class="breakdown-head">
              <span class="breakdown-name">
                <i class="dot dot-${m.tone}"></i>
                ${escapeHtml(m.label)}
              </span>
              <span class="breakdown-stats mono">
                ${
                  count > 0
                    ? `${count} 局 (${pct}%) · 均顺位 ${avg} · ${mins}m`
                    : "0 局"
                }
              </span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width: ${pct}%; background: ${
          colorMap[m.tone]
        };"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderPeriodBreakdown(entries) {
    const wrap = $("periodBreakdown");
    if (entries.length === 0) {
      wrap.innerHTML = `<div class="empty-stage">记录数局后，此处将呈现晨光、午后、灯下与夜深的节律</div>`;
      return;
    }

    const periods = [
      { id: "morning", label: "晨光", range: "05:00–12:00", color: "var(--sage)" },
      { id: "afternoon", label: "午后", range: "12:00–18:00", color: "var(--slate)" },
      { id: "evening", label: "灯下", range: "18:00–夜深前", color: "var(--amber)" },
      { id: "latenight", label: "夜深", range: "子夜前后", color: "var(--terracotta)" },
    ];

    const total = entries.length;
    wrap.innerHTML = periods
      .map((p) => {
        const list = entries.filter(
          (e) => getCustomPeriod(e.playedAt).id === p.id
        );
        const count = list.length;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        const avg =
          count > 0
            ? (
                list.reduce((s, e) => s + Number(e.placement || 4), 0) / count
              ).toFixed(2)
            : "—";
        const mins = list.reduce(
          (s, e) => s + (Number(e.durationMinutes) || 30),
          0
        );

        return `
          <div class="breakdown-row">
            <div class="breakdown-head">
              <span class="breakdown-name">
                ${escapeHtml(p.label)}
                <span class="field-hint">${escapeHtml(p.range)}</span>
              </span>
              <span class="breakdown-stats mono">
                ${
                  count > 0
                    ? `${count} 局 · 均顺位 ${avg} · ${formatDurationTotal(mins)}`
                    : "未驻足"
                }
              </span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width: ${pct}%; background: ${p.color};"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderLineupAffinity(entries) {
    const wrap = $("lineupAffinity");
    if (entries.length === 0) {
      wrap.innerHTML = `<div class="empty-stage">尚无常伴乐章记录</div>`;
      return;
    }

    const map = new Map();
    entries.forEach((e) => {
      const key = e.lineup || "随心混音";
      if (!map.has(key)) {
        map.set(key, { name: key, count: 0, sumPlace: 0, top4: 0 });
      }
      const item = map.get(key);
      item.count += 1;
      item.sumPlace += Number(e.placement || 4);
      if (Number(e.placement) <= 4) item.top4 += 1;
    });

    const sorted = [...map.values()]
      .sort((a, b) => b.count - a.count || a.sumPlace / a.count - b.sumPlace / b.count)
      .slice(0, 6);

    const maxCount = sorted[0]?.count || 1;

    wrap.innerHTML = sorted
      .map((item) => {
        const avg = (item.sumPlace / item.count).toFixed(2);
        const top4Pct = Math.round((item.top4 / item.count) * 100);
        const barW = Math.round((item.count / maxCount) * 100);
        const barColor = Number(avg) <= 4.0 ? "var(--sage)" : "var(--slate)";

        return `
          <div class="breakdown-row">
            <div class="breakdown-head">
              <span class="breakdown-name">${escapeHtml(item.name)}</span>
              <span class="breakdown-stats mono">
                ${item.count} 局 · 前四 ${top4Pct}% · 均顺位 ${avg}
              </span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width: ${barW}%; background: ${barColor};"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // 廿八日辰光印记（精确对齐周一至周日四整周）
  function renderRhythmCalendar(entries) {
    const wrap = $("rhythmCalendar");
    const dayMins = new Map();
    const dayGames = new Map();

    entries.forEach((e) => {
      const k = getLocalDateKey(e.playedAt);
      if (!k) return;
      dayMins.set(k, (dayMins.get(k) || 0) + (Number(e.durationMinutes) || 30));
      dayGames.set(k, (dayGames.get(k) || 0) + 1);
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayKey = getLocalDateKey(today);

    // 计算本周周一，再往前推 3 周，共 28 天
    const jsDay = today.getDay(); // 0=周日, 1=周一...
    const offsetToMonday = jsDay === 0 ? -6 : 1 - jsDay;
    const thisMonday = new Date(today);
    thisMonday.setDate(today.getDate() + offsetToMonday);

    const startDay = new Date(thisMonday);
    startDay.setDate(thisMonday.getDate() - 21);

    const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
    let html = `<div class="cal-grid">`;
    weekdays.forEach((w) => {
      html += `<div class="cal-weekday">${w}</div>`;
    });

    for (let i = 0; i < 28; i++) {
      const d = new Date(startDay);
      d.setDate(startDay.getDate() + i);
      const key = getLocalDateKey(d);
      const mins = dayMins.get(key) || 0;
      const games = dayGames.get(key) || 0;
      const isFuture = d > today;
      const isToday = key === todayKey;

      let lvl = "lvl-0";
      if (mins > 0 && mins <= 60) lvl = "lvl-1";
      else if (mins > 60 && mins <= 120) lvl = "lvl-2";
      else if (mins > 120) lvl = "lvl-3";

      const dateLabel =
        d.getDate() === 1 || i === 0
          ? `${d.getMonth() + 1}/${d.getDate()}`
          : String(d.getDate());

      const title = isFuture
        ? `${key} · 明日留白`
        : mins > 0
        ? `${key} · 驻足 ${mins} 分钟（${games} 局）`
        : `${key} · 未开枰（留白）`;

      html += `
        <div class="cal-cell ${lvl} ${isToday ? "is-today" : ""}" title="${escapeHtml(
        title
      )}" style="${isFuture ? "opacity:0.28;" : ""}">
          <span class="mono">${escapeHtml(dateLabel)}</span>
          <span class="cal-mins mono">${mins > 0 ? `${mins}m` : ""}</span>
        </div>
      `;
    }
    html += `</div>`;
    wrap.innerHTML = html;
  }

  // ==================== 卷宗列表与筛选 ====================

  function initChronicleFilters() {
    // 心境筛选下拉
    const moodSel = $("moodFilterSelect");
    moodSel.innerHTML =
      `<option value="all">所有心境</option>` +
      S19.moods
        .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`)
        .join("");

    moodSel.addEventListener("change", () => {
      filters.mood = moodSel.value;
      renderChronicle(getActiveEntries());
    });

    document.querySelectorAll("#placementFilterPills .filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        filters.placement = btn.dataset.pfilter;
        document
          .querySelectorAll("#placementFilterPills .filter-pill")
          .forEach((b) => b.classList.toggle("active", b === btn));
        renderChronicle(getActiveEntries());
      });
    });

    $("searchChronicleInput").addEventListener("input", (e) => {
      filters.query = e.target.value.trim().toLowerCase();
      renderChronicle(getActiveEntries());
    });
  }

  function renderChronicle(entries) {
    $("tabEntryCount").textContent = String(entries.length);
    const listWrap = $("chronicleList");

    const filtered = entries.filter((e) => {
      const p = Number(e.placement);
      if (filters.placement === "first" && p !== 1) return false;
      if (filters.placement === "top4" && p > 4) return false;
      if (filters.placement === "bot4" && p <= 4) return false;
      if (filters.mood !== "all" && e.mood !== filters.mood) return false;

      if (filters.query) {
        const hay = [
          e.lineup,
          e.secondaryTrait,
          e.note,
          e.tierSnapshot,
          ...(e.tags || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(filters.query)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listWrap.innerHTML = `
        <div class="card panel-card">
          <div class="empty-stage">
            <div>${
              entries.length === 0
                ? "卷宗尚白，静待第一局落笔"
                : "未寻得契合当前筛选条件的记录"
            }</div>
          </div>
        </div>
      `;
      return;
    }

    listWrap.innerHTML = filtered
      .map((e) => {
        const p = Number(e.placement) || 4;
        const sealClass =
          p === 1 ? "rank-1" : p <= 4 ? "rank-top4" : "rank-bot4";
        const sealLbl = p === 1 ? "登顶" : p <= 4 ? "入席" : "暂歇";
        const mood = MOOD_MAP[e.mood] || MOOD_MAP.clear;

        let lpHtml = "";
        if (e.lpDelta !== null && e.lpDelta !== undefined && e.lpDelta !== "") {
          const v = Number(e.lpDelta);
          if (!isNaN(v)) {
            lpHtml = `<span class="mono ${v >= 0 ? "lp-pos" : "lp-neg"}">${
              v >= 0 ? "+" : ""
            }${v} LP</span>`;
          }
        }

        const tagsHtml =
          e.tags && e.tags.length > 0
            ? `<div class="entry-tags-line">${e.tags
                .map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`)
                .join("")}</div>`
            : "";

        const actionsHtml = isPreviewMode
          ? `<span class="field-hint">示例</span>`
          : `
            <button type="button" class="text-btn btn-edit-entry" data-id="${escapeHtml(
              e.id
            )}">修订</button>
            <button type="button" class="text-btn btn-del-entry" data-id="${escapeHtml(
              e.id
            )}">抹去</button>
          `;

        return `
          <article class="entry-card">
            <div class="place-seal ${sealClass}">
              <span class="num mono">${p}</span>
              <span class="lbl">${sealLbl}</span>
            </div>

            <div class="entry-main">
              <div class="entry-title-line">
                <span class="entry-lineup">${escapeHtml(e.lineup || "随心混音")}</span>
                ${
                  e.secondaryTrait
                    ? `<span class="entry-sublineup">· ${escapeHtml(
                        e.secondaryTrait
                      )}</span>`
                    : ""
                }
                <span class="mood-pill tone-${mood.tone}">${escapeHtml(
          mood.label
        )}</span>
              </div>

              <div class="entry-meta-line">
                <span class="mono">${escapeHtml(formatReadableTime(e.playedAt))}</span>
                <span>·</span>
                <span>驻足 ${escapeHtml(e.durationMinutes || 32)} 分钟</span>
                <span>·</span>
                <span>${escapeHtml(e.mode || "排位")}${
          e.mode === "排位" && e.tierSnapshot
            ? ` · ${escapeHtml(e.tierSnapshot)}`
            : ""
        }</span>
                ${lpHtml}
              </div>

              ${tagsHtml}
              ${
                e.note
                  ? `<p class="entry-note">${escapeHtml(e.note)}</p>`
                  : ""
              }
            </div>

            <div class="entry-actions">
              ${actionsHtml}
            </div>
          </article>
        `;
      })
      .join("");

    if (!isPreviewMode) {
      listWrap.querySelectorAll(".btn-edit-entry").forEach((btn) => {
        btn.addEventListener("click", () => loadEntryIntoComposer(btn.dataset.id));
      });
      listWrap.querySelectorAll(".btn-del-entry").forEach((btn) => {
        btn.addEventListener("click", () => deleteEntry(btn.dataset.id));
      });
    }
  }

  async function deleteEntry(entryId) {
    const target = appState.entries.find((e) => e.id === entryId);
    if (!target) return;
    if (!window.confirm(`确定要从卷宗中抹去「${target.lineup} · 第 ${target.placement} 名」这则记录吗？`)) {
      return;
    }
    appState.entries = appState.entries.filter((e) => e.id !== entryId);
    if (draft.editingId === entryId) {
      resetComposerToFresh();
    }
    await saveState();
    renderAll();
    showToast("已抹去该局记录");
  }

  // ==================== 拾遗与边界视图 ====================

  function initGleanings() {
    $("prefDailyLimit").addEventListener("change", async () => {
      const val = Math.max(30, Math.min(480, Number($("prefDailyLimit").value) || 120));
      $("prefDailyLimit").value = val;
      appState.profile.dailyGentleLimitMinutes = val;
      await saveState();
      renderObservatory(getActiveEntries());
      showToast("已更新单日从容时长上限");
    });

    $("prefLateHour").addEventListener("change", async () => {
      appState.profile.lateNightHour = Number($("prefLateHour").value);
      await saveState();
      renderAll();
      showToast("已更新夜深止弈提醒时刻");
    });

    $("insightForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const category = $("insightCategory").value;
      const title = $("insightTitle").value.trim();
      const content = $("insightContent").value.trim();
      if (!title || !content) return;

      appState.insights.unshift({
        id: `ins-${Date.now()}`,
        category,
        title,
        content,
        createdAt: getLocalDateKey(new Date()),
        pinned: true,
      });

      $("insightTitle").value = "";
      $("insightContent").value = "";
      await saveState();
      renderGleanings();
      showToast("已收入拾遗卷中");
    });
  }

  function renderGleanings() {
    $("prefDailyLimit").value = appState.profile.dailyGentleLimitMinutes ?? 120;
    $("prefLateHour").value = String(appState.profile.lateNightHour ?? 23);

    const boundaries = appState.insights.filter((i) => i.category === "boundary");
    const crafts = appState.insights.filter((i) => i.category !== "boundary");

    renderInsightList($("boundaryInsightsList"), boundaries, "暂无止弈边界记录");
    renderInsightList($("craftInsightsList"), crafts, "暂无 S19 弈理拾遗");
  }

  function renderInsightList(container, items, emptyText) {
    if (!items || items.length === 0) {
      container.innerHTML = `<div class="empty-stage">${escapeHtml(emptyText)}</div>`;
      return;
    }
    container.innerHTML = items
      .map(
        (item) => `
        <article class="insight-item">
          <div class="insight-head">
            <span class="insight-title">${escapeHtml(item.title)}</span>
            <button type="button" class="text-btn btn-del-insight" data-id="${escapeHtml(
              item.id
            )}">移去</button>
          </div>
          <p class="insight-text">${escapeHtml(item.content)}</p>
        </article>
      `
      )
      .join("");

    container.querySelectorAll(".btn-del-insight").forEach((btn) => {
      btn.addEventListener("click", async () => {
        appState.insights = appState.insights.filter((i) => i.id !== btn.dataset.id);
        await saveState();
        renderGleanings();
        showToast("已移去该条便笺");
      });
    });
  }

  // ==================== 导出 Markdown 与 JSON 备份 ====================

  function buildClientMarkdown() {
    const entries = [...appState.entries].sort((a, b) =>
      String(b.playedAt || "").localeCompare(String(a.playedAt || ""))
    );
    const lines = [
      "# 枰间留痕 · 弈事手札",
      "",
      "> **Life OS / Auto Chess** · S19 棱彩音乐盛典  ",
      "> *珍视流逝的辰光，让每一局博弈沉淀为自己的回响。*",
      "",
    ];

    if (entries.length > 0) {
      const total = entries.length;
      const totalMins = entries.reduce(
        (s, e) => s + (Number(e.durationMinutes) || 30),
        0
      );
      const avg = (
        entries.reduce((s, e) => s + Number(e.placement || 4), 0) / total
      ).toFixed(2);
      const top4 = entries.filter((e) => Number(e.placement) <= 4).length;
      lines.push("## 赛季气象总览", "");
      lines.push(`- **驻足辰光**：${formatDurationTotal(totalMins)}（共 ${total} 局）`);
      lines.push(`- **平均顺位**：${avg}（前四入席 ${top4} 局）`);
      lines.push(`- **当前刻度**：${appState.profile.currentTier || "未定级"}`, "");
    }

    if (appState.insights.length > 0) {
      lines.push("## 拾遗与自我约定", "");
      appState.insights.forEach((ins) => {
        const tag = ins.category === "boundary" ? "止弈边界" : "弈理拾遗";
        lines.push(`- **[${tag}] ${ins.title}**：${ins.content}`);
      });
      lines.push("");
    }

    lines.push("## 对局卷宗", "");
    if (entries.length === 0) {
      lines.push("_尚无对局记录。_", "");
    } else {
      entries.forEach((e) => {
        const mood = MOOD_MAP[e.mood]?.label || e.mood;
        const lineup = e.secondaryTrait
          ? `${e.lineup} · ${e.secondaryTrait}`
          : e.lineup;
        lines.push(
          `### 第 ${e.placement} 名 ｜ ${lineup} — *${(e.playedAt || "").replace(
            "T",
            " "
          )}*`
        );
        lines.push(
          `- 心境：${mood} ｜ 时长：${e.durationMinutes || 32} 分钟 ｜ 模式：${
            e.mode || "排位"
          } ${e.tierSnapshot || ""}`
        );
        if (e.tags && e.tags.length) {
          lines.push(`- 印记：${e.tags.join(" · ")}`);
        }
        if (e.note) {
          lines.push(`- 寸心：${e.note}`);
        }
        lines.push("");
      });
    }
    return lines.join("\n");
  }

  function downloadBlob(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportMarkdownFile() {
    const md = buildClientMarkdown();
    downloadBlob("弈事手札_S19.md", md, "text/markdown;charset=utf-8");
    showToast("已导出 弈事手札_S19.md");
  }

  function exportJsonBackup() {
    const stamp = getLocalDateKey(new Date());
    const json = JSON.stringify(appState, null, 2);
    downloadBlob(
      `枰间留痕_S19_备份_${stamp}.json`,
      json,
      "application/json;charset=utf-8"
    );
    showToast("已导出 JSON 备份");
  }

  function handleImportJson(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.entries)) {
          throw new Error("格式不符");
        }
        appState = mergeWithDefaults(parsed);
        isPreviewMode = false;
        localStorage.setItem(LS_DISMISS_PREVIEW, "1");
        await saveState();
        renderAll();
        showToast(`已成功导入 ${appState.entries.length} 局手札记录`);
      } catch (err) {
        showToast("导入失败：请确认选择的是有效的 JSON 备份文件");
      } finally {
        e.target.value = "";
      }
    };
    reader.readAsText(file, "utf-8");
  }

  // ==================== 新谱 · 林小北Lindo 专栏 ====================

  async function loadLindoFeed(forceRefresh = false) {
    const btn = $("btnRefreshLindo");
    if (btn && forceRefresh) {
      btn.disabled = true;
      btn.textContent = "同步推文中…";
    }
    try {
      const url = forceRefresh ? "/api/lindo?refresh=1" : "/api/lindo";
      const resp = await fetch(url, { cache: "no-store" });
      if (!resp.ok) throw new Error("Lindo API status " + resp.status);
      const res = await resp.json();
      if (res.feed) {
        lindoFeed = res.feed;
        localStorage.setItem(LS_LINDO_KEY, JSON.stringify(lindoFeed));
      }
      if (forceRefresh) {
        showToast("已同步林小北Lindo 最新金铲铲与双端推文");
      }
    } catch (_) {
      const cached = localStorage.getItem(LS_LINDO_KEY);
      if (cached) {
        try {
          lindoFeed = JSON.parse(cached);
        } catch (e) {
          // ignore
        }
      }
      if (forceRefresh) {
        showToast("当前处于离线模式，可使用「粘贴推文摘录」直接解析");
      }
    } finally {
      if (btn && forceRefresh) {
        btn.disabled = false;
        btn.textContent = "↻ 同步最新推文";
      }
      renderLineupSelectors();
      renderLindoView();
    }
  }

  function initLindoView() {
    $("btnRefreshLindo").addEventListener("click", () => loadLindoFeed(true));

    $("btnToggleManualPaste").addEventListener("click", () => {
      const form = $("manualLindoForm");
      const hidden = form.classList.toggle("hidden");
      $("btnToggleManualPaste").classList.toggle("active", !hidden);
      $("manualGateAlert").classList.add("hidden");
      if (!hidden) {
        $("rssConfigForm").classList.add("hidden");
        $("btnToggleRssConfig").classList.remove("active");
        $("manualLindoText").focus();
      }
    });

    $("btnToggleRssConfig").addEventListener("click", () => {
      const form = $("rssConfigForm");
      const hidden = form.classList.toggle("hidden");
      $("btnToggleRssConfig").classList.toggle("active", !hidden);
      if (!hidden) {
        $("manualLindoForm").classList.add("hidden");
        $("btnToggleManualPaste").classList.remove("active");
        $("rssUrlInput").value = lindoFeed.customRssUrl || "";
        $("rssUrlInput").focus();
      }
    });

    $("rssConfigForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const rssUrl = $("rssUrlInput").value.trim();
      try {
        const resp = await fetch("/api/lindo/rss", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rssUrl }),
        });
        const res = await resp.json();
        if (res.feed) {
          lindoFeed = res.feed;
          localStorage.setItem(LS_LINDO_KEY, JSON.stringify(lindoFeed));
        }
        $("rssConfigForm").classList.add("hidden");
        $("btnToggleRssConfig").classList.remove("active");
        renderLineupSelectors();
        renderLindoView();
        showToast(rssUrl ? "实时订阅源已保存并完成同步" : "已清除自定义实时源");
      } catch (_) {
        showToast("保存订阅源失败，请确认本地服务处于运行中");
      }
    });

    $("manualLindoForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = $("manualLindoTitle").value.trim();
      const text = $("manualLindoText").value.trim();
      if (!text) return;

      const submitBtn = $("btnSubmitManualLindo");
      const alertEl = $("manualGateAlert");
      alertEl.classList.add("hidden");
      submitBtn.disabled = true;
      submitBtn.textContent = "解析拆解中…";

      try {
        if (serverConnected) {
          const resp = await fetch("/api/lindo/parse", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, text }),
          });
          const res = await resp.json();
          if (!resp.ok || !res.ok) {
            alertEl.textContent =
              res.error || "该链接暂无法免登录直读，请在微信内全选复制正文粘贴导入。";
            alertEl.classList.remove("hidden");
            return;
          }
          if (res.feed) {
            lindoFeed = res.feed;
            localStorage.setItem(LS_LINDO_KEY, JSON.stringify(lindoFeed));
          }
          const added = Number(res.addedCount) || 1;
          const backfilled = Number(res.backfilledCount) || 0;
          showToast(
            `已收入 ${added} 套阵容卡片${
              backfilled > 0 ? `，并自动为 ${backfilled} 篇既有 S19 攻略补齐阵容码` : ""
            }`
          );
        } else {
          const fallbackEntry = clientFallbackParse(text, title);
          lindoFeed.articles = [fallbackEntry, ...(lindoFeed.articles || [])];
          localStorage.setItem(LS_LINDO_KEY, JSON.stringify(lindoFeed));
          showToast("推文已净化并收入专栏（已自动剥离云顶代码）");
        }
        $("manualLindoTitle").value = "";
        $("manualLindoText").value = "";
        $("manualLindoForm").classList.add("hidden");
        $("btnToggleManualPaste").classList.remove("active");
        renderLineupSelectors();
        renderLindoView();
      } catch (_) {
        showToast("解析失败，请重试");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "一键拆解收入专栏";
      }
    });

    document.querySelectorAll("#lindoSeasonPills .filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        lindoFilters.season = btn.dataset.sfilter;
        document
          .querySelectorAll("#lindoSeasonPills .filter-pill")
          .forEach((b) => b.classList.toggle("active", b === btn));
        renderLindoView();
      });
    });

    $("lindoScopeSelect").addEventListener("change", (e) => {
      lindoFilters.scope = e.target.value;
      renderLindoView();
    });

    $("searchLindoInput").addEventListener("input", (e) => {
      lindoFilters.query = e.target.value.trim().toLowerCase();
      renderLindoView();
    });
  }

  function clientFallbackParse(rawText, customTitle) {
    const cleaned = rawText
      .replace(/\[#([^\]]+)\]\(javascript:;?\)/g, "#$1")
      .replace(/[\[\]]+#/g, "#")
      .replace(/#[\[\]]+/g, "#");
    const firstLine = cleaned.split("\n")[0].replace(/^#+\s*/, "").trim();
    const title = customTitle || firstLine || "手动摘录阵容";
    const codes = [];
    const codeRe = /(?:【阵容码】\s*)?#([^#\n]{1,48})#([A-Za-z0-9+/=_-]{20,})/g;
    let m;
    while ((m = codeRe.exec(cleaned)) !== null) {
      if (!/TFTSet\d+/i.test(m[2])) {
        codes.push({
          label: m[1].replace(/^林小北[\-—_·\s]*/, "") || title,
          code: `【阵容码】#${m[1]}#${m[2]}`,
        });
      }
    }
    const cleanMd = cleaned
      .split("\n")
      .filter((ln) => !/0[12][0-9a-fA-F]{20,}(?:TFTSet\d+|None)/i.test(ln))
      .join("\n");
    const now = formatLocalInputTime(new Date());
    return {
      id: `manual-${Date.now()}`,
      title,
      lineupName: title.replace(/^【[^】]+】/, "").trim(),
      season: "S19",
      clientScope: "jcc_only",
      clientLabel: "手动摘录 · 铲铲",
      tierBadge: "",
      isCollection: false,
      publishedAt: now,
      publishedDate: now.slice(0, 10),
      originalUrl: "",
      jccCodes: codes,
      omittedTftCode: false,
      digest: cleanMd.slice(0, 140),
      unlocks: [],
      equipments: [],
      augments: [],
      subLineups: [],
      cleanMarkdown: cleanMd,
      isManual: true,
    };
  }

  function formatInlineBold(escapedStr) {
    return escapedStr.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  function renderCleanMarkdownHtml(md) {
    if (!md) return "";
    const lines = md.split("\n");
    const out = [];
    let listBuf = [];

    const flushList = () => {
      if (listBuf.length > 0) {
        out.push(`<ul>${listBuf.join("")}</ul>`);
        listBuf = [];
      }
    };

    for (const rawLine of lines) {
      const s = rawLine.trim();
      if (!s) {
        flushList();
        continue;
      }
      if (s.startsWith("# ")) continue; // 卡片顶部已有标题
      if (s.startsWith("## ") || s.startsWith("### ")) {
        flushList();
        const heading = formatInlineBold(escapeHtml(s.replace(/^#{2,3}\s*/, "")));
        out.push(`<h4>${heading}</h4>`);
        continue;
      }
      if (s.startsWith("- ") || s.startsWith("* ")) {
        const item = formatInlineBold(escapeHtml(s.slice(2).trim()));
        listBuf.push(`<li>${item}</li>`);
        continue;
      }
      if (s.startsWith("|")) {
        flushList();
        if (/^\|\s*:?-/.test(s)) continue;
        const cells = s
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => formatInlineBold(escapeHtml(c.trim())))
          .filter(Boolean);
        if (cells.length > 0 && cells[0] !== "英雄") {
          out.push(`<p class="equip-row-item">· ${cells.join(" ｜ ")}</p>`);
        }
        continue;
      }
      flushList();
      out.push(`<p>${formatInlineBold(escapeHtml(s))}</p>`);
    }
    flushList();
    return out.join("");
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }

  function useLineupInComposer(lineupName) {
    const grid = $("workspaceGrid");
    if (grid.classList.contains("composer-collapsed")) {
      grid.classList.remove("composer-collapsed");
      $("btnToggleComposer").textContent = "收起落笔台";
    }
    $("lineupInput").value = lineupName;
    syncActiveLineupChip();
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast(`已将「${lineupName}」填入左侧落笔台，对局后点选顺位即可存档`);
  }

  async function saveLindoArticleToInsights(article) {
    const title = `【小北新谱】${article.lineupName}`;
    if (appState.insights.some((i) => i.title === title)) {
      showToast("该阵容要点已在「拾遗」卷中");
      return;
    }
    const parts = [];
    if (article.digest) parts.push(article.digest);
    if (article.unlocks && article.unlocks.length) {
      parts.push("解锁节点：" + article.unlocks.join("；"));
    }
    if (article.equipments && article.equipments.length) {
      parts.push(
        "出装：" +
          article.equipments
            .map((eq) => `${eq.hero}(${eq.items})`)
            .join("，")
      );
    }
    appState.insights.unshift({
      id: `ins-lindo-${Date.now()}`,
      category: "craft",
      title,
      content: parts.join(" ｜ ") || article.title,
      createdAt: getLocalDateKey(new Date()),
      pinned: true,
    });
    await saveState();
    renderGleanings();
    showToast(`已将「${article.lineupName}」核心要点收入拾遗`);
  }

  function renderLindoView() {
    const allArticles = lindoFeed.articles || [];
    const s19Count = allArticles.filter((a) => a.season === "S19").length;
    const badgeEl = $("tabLindoCount");
    if (badgeEl) {
      badgeEl.textContent = String(
        lindoFilters.season === "S19" ? s19Count : allArticles.length
      );
    }

    const syncMeta = $("lindoSyncMeta");
    const todayKey = getLocalDateKey(new Date());
    const archiveDate = lindoFeed.latestArchiveDate || "";
    const hasTodayArticle = allArticles.some((a) => a.publishedDate === todayKey);

    if (syncMeta) {
      const stamp = lindoFeed.syncedAt
        ? lindoFeed.syncedAt.slice(0, 16).replace("T", " ")
        : "尚未同步";
      const skipped = Number(lindoFeed.skippedTftOnly) || 0;
      const rssPart = lindoFeed.rssStatus ? ` · ${lindoFeed.rssStatus}` : "";
      const archivePart = archiveDate ? ` · 公开归档库最新至 ${archiveDate}（次日凌晨 04:00 自动采入当日新推）` : "";
      syncMeta.textContent = `最近同步：${stamp}${archivePart}${rssPart} · 共收录 ${allArticles.length} 篇（S19 新谱 ${s19Count} 篇${
        skipped > 0 ? `，已拒收 ${skipped} 篇云顶专文` : ""
      }）`;
    }

    const todayNotice = $("lindoTodayNotice");
    if (todayNotice) {
      if (!hasTodayArticle && archiveDate && archiveDate < todayKey && !lindoFeed.customRssUrl) {
        todayNotice.innerHTML = `
          <span>微信公众号无公开免登录实时列表接口，外部公开归档库每日凌晨 04:00 方会采入今日（${escapeHtml(
            todayKey.slice(5)
          )}）新推文。若想即刻收纳小北今日刚发的多套铲铲阵容与代码，在微信内全选复制粘贴一次即可全部拆出。</span>
          <button type="button" id="btnNoticeQuickImport" class="banner-action-btn">立即粘贴今日推文 / 批量代码</button>
        `;
        todayNotice.classList.remove("hidden");
        const qBtn = $("btnNoticeQuickImport");
        if (qBtn) {
          qBtn.onclick = () => {
            $("manualLindoForm").classList.remove("hidden");
            $("btnToggleManualPaste").classList.add("active");
            $("manualLindoText").focus();
          };
        }
      } else {
        todayNotice.classList.add("hidden");
      }
    }

    const filtered = allArticles.filter((a) => {
      if (lindoFilters.season === "S19" && a.season !== "S19") return false;
      if (lindoFilters.scope === "jcc_only" && a.clientScope !== "jcc_only")
        return false;
      if (lindoFilters.scope === "dual" && a.clientScope !== "dual") return false;
      if (
        lindoFilters.scope === "with_code" &&
        (!a.jccCodes || a.jccCodes.length === 0) &&
        !(a.subLineups && a.subLineups.some((s) => s.code))
      ) {
        return false;
      }

      if (lindoFilters.query) {
        const hay = [
          a.title,
          a.lineupName,
          a.digest,
          a.cleanMarkdown,
          ...(a.unlocks || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(lindoFilters.query)) return false;
      }
      return true;
    });

    const listEl = $("lindoArticlesList");
    if (!listEl) return;

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="card panel-card">
          <div class="empty-stage">
            <div>当前筛选下暂无匹配的阵容推文</div>
            <div class="field-hint">可切换至「全部铲铲推文」或点击上方「同步最新推文」</div>
          </div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map((a) => {
        const isS19 = a.season === "S19";
        const unlocksHtml =
          a.unlocks && a.unlocks.length > 0
            ? `
              <div class="highlight-box">
                <span class="highlight-box-title">关键解锁与节点</span>
                <ul class="highlight-list">
                  ${a.unlocks
                    .map((u) => `<li>${escapeHtml(u)}</li>`)
                    .join("")}
                </ul>
              </div>
            `
            : "";

        const equipsHtml =
          a.equipments && a.equipments.length > 0
            ? `
              <div class="highlight-box">
                <span class="highlight-box-title">核心出装速览</span>
                <div>
                  ${a.equipments
                    .map(
                      (eq) => `
                        <div class="equip-row-item">
                          <span class="equip-hero">${escapeHtml(eq.hero)}</span>
                          ${
                            eq.role
                              ? `<span class="equip-role">(${escapeHtml(
                                  eq.role
                                )})</span>`
                              : ""
                          }：${escapeHtml(eq.items)}
                        </div>
                      `
                    )
                    .join("")}
                </div>
              </div>
            `
            : "";

        const highlightsSection =
          unlocksHtml || equipsHtml
            ? `<div class="lindo-highlights">${unlocksHtml}${equipsHtml}</div>`
            : "";

        // 合集子阵容 vs 单篇阵容码
        let codesSection = "";
        if (a.subLineups && a.subLineups.length >= 2) {
          codesSection = `
            <div class="sublineups-grid">
              ${a.subLineups
                .map(
                  (sub) => `
                    <div class="sublineup-item">
                      <div class="sublineup-head">
                        <span class="sublineup-name">${escapeHtml(sub.name)}</span>
                        <button type="button" class="text-btn btn-use-lineup" data-lineup="${escapeHtml(
                          sub.name
                        )}">以此落笔</button>
                      </div>
                      ${
                        sub.desc
                          ? `<p class="sublineup-desc">${escapeHtml(sub.desc)}</p>`
                          : ""
                      }
                      ${
                        sub.code
                          ? `<button type="button" class="copy-code-btn btn-copy-code" data-code="${escapeHtml(
                              sub.code
                            )}">复制铲铲阵容码</button>`
                          : ""
                      }
                    </div>
                  `
                )
                .join("")}
            </div>
          `;
        } else if (a.jccCodes && a.jccCodes.length > 0) {
          codesSection = `
            <div class="code-section">
              ${a.jccCodes
                .map(
                  (c) => `
                    <div class="code-strip">
                      <div class="code-text-wrap">
                        <span class="code-label">金铲铲阵容码 · ${escapeHtml(
                          c.label
                        )}</span>
                        <code class="code-raw mono">${escapeHtml(c.code)}</code>
                      </div>
                      <button type="button" class="copy-code-btn btn-copy-code" data-code="${escapeHtml(
                        c.code
                      )}">复制铲铲阵容码</button>
                    </div>
                  `
                )
                .join("")}
            </div>
          `;
        } else if (a.omittedTftCode) {
          codesSection = `
            <div class="code-pending-note">
              <span>此篇为 S19 开服前瞻（机制、解锁与出装双端通用），原文仅附云顶代码已自动略去；待小北更新铲铲端内码后同步即现。</span>
              <button type="button" class="text-btn btn-fill-paste" data-title="【铲S19】${escapeHtml(
                a.lineupName
              )}">手动补入铲铲码</button>
            </div>
          `;
        }

        const manualDelBtn = a.isManual
          ? `<button type="button" class="text-btn btn-del-lindo" data-id="${escapeHtml(
              a.id
            )}">移去</button>`
          : "";

        return `
          <article class="lindo-card">
            <div class="lindo-card-top">
              <div>
                <div class="lindo-card-badges">
                  <span class="season-tag ${isS19 ? "is-s19" : ""}">${escapeHtml(
          a.season
        )}</span>
                  <span class="scope-pill ${escapeHtml(
                    a.clientScope
                  )}">${escapeHtml(a.clientLabel)}</span>
                  ${
                    a.tierBadge
                      ? `<span class="tier-pill">${escapeHtml(a.tierBadge)}</span>`
                      : ""
                  }
                </div>
                <h4 class="lindo-lineup-heading">${escapeHtml(a.title)}</h4>
              </div>

              <div class="lindo-card-actions">
                <span class="lindo-date mono">${escapeHtml(a.publishedDate)}</span>
                ${
                  !a.isCollection
                    ? `<button type="button" class="text-btn btn-use-lineup" data-lineup="${escapeHtml(
                        a.lineupName
                      )}">以此乐章落笔</button>`
                    : ""
                }
                <button type="button" class="text-btn btn-save-insight" data-id="${escapeHtml(
                  a.id
                )}">收入拾遗</button>
                ${manualDelBtn}
              </div>
            </div>

            ${
              a.digest
                ? `<p class="lindo-digest">${escapeHtml(a.digest)}</p>`
                : ""
            }

            ${highlightsSection}
            ${codesSection}

            <div class="lindo-footer-bar">
              <button type="button" class="text-btn btn-toggle-reader" data-id="${escapeHtml(
                a.id
              )}">展开推文详览 ▾</button>
              ${
                a.originalUrl
                  ? `<a class="text-btn" href="${escapeHtml(
                      a.originalUrl
                    )}" target="_blank" rel="noopener noreferrer">微信原文（查阅一图流）↗</a>`
                  : ""
              }
            </div>

            <div id="reader-${escapeHtml(a.id)}" class="lindo-md-reader hidden">
              ${renderCleanMarkdownHtml(a.cleanMarkdown)}
            </div>
          </article>
        `;
      })
      .join("");

    // 绑定复制阵容码
    listEl.querySelectorAll(".btn-copy-code").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.dataset.code || "";
        if (!code) return;
        await copyTextToClipboard(code);
        const orig = btn.textContent;
        btn.textContent = "✓ 已复制";
        showToast("已复制金铲铲阵容码，打开游戏即可导入");
        setTimeout(() => {
          btn.textContent = orig;
        }, 1800);
      });
    });

    // 绑定以此乐章落笔
    listEl.querySelectorAll(".btn-use-lineup").forEach((btn) => {
      btn.addEventListener("click", () => {
        useLineupInComposer(btn.dataset.lineup || "");
      });
    });

    // 绑定收入拾遗
    listEl.querySelectorAll(".btn-save-insight").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = allArticles.find((item) => item.id === btn.dataset.id);
        if (target) saveLindoArticleToInsights(target);
      });
    });

    // 绑定展开推文详览
    listEl.querySelectorAll(".btn-toggle-reader").forEach((btn) => {
      btn.addEventListener("click", () => {
        const reader = $(`reader-${btn.dataset.id}`);
        if (!reader) return;
        const hidden = reader.classList.toggle("hidden");
        btn.textContent = hidden ? "展开推文详览 ▾" : "收起推文详览 ▴";
      });
    });

    // 绑定手动补入铲铲码快捷唤起
    listEl.querySelectorAll(".btn-fill-paste").forEach((btn) => {
      btn.addEventListener("click", () => {
        const form = $("manualLindoForm");
        form.classList.remove("hidden");
        $("btnToggleManualPaste").classList.add("active");
        $("manualLindoTitle").value = btn.dataset.title || "";
        $("manualLindoText").focus();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    // 绑定删除手动摘录条目
    listEl.querySelectorAll(".btn-del-lindo").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id;
        if (serverConnected) {
          const resp = await fetch("/api/lindo/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id }),
          });
          if (resp.ok) {
            const res = await resp.json();
            if (res.feed) lindoFeed = res.feed;
          }
        } else {
          lindoFeed.articles = (lindoFeed.articles || []).filter(
            (x) => x.id !== id
          );
        }
        localStorage.setItem(LS_LINDO_KEY, JSON.stringify(lindoFeed));
        renderLineupSelectors();
        renderLindoView();
        showToast("已移去该条摘录");
      });
    });
  }

  // ==================== 统一重绘 ====================

  function renderAll() {
    $("previewBanner").classList.toggle("hidden", !isPreviewMode);
    $("btnTogglePreview").classList.toggle("active", isPreviewMode);
    $("btnTogglePreview").textContent = isPreviewMode
      ? "退出示例观澜"
      : "示例观澜";

    renderLineupSelectors();
    const activeEntries = getActiveEntries();
    renderObservatory(activeEntries);
    renderLindoView();
    renderChronicle(activeEntries);
    renderGleanings();
  }

  // 窗口尺寸变化时重绘谱线图
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      renderTrajectoryChart(getActiveEntries());
    }, 150);
  });

  // ==================== 启动入口 ====================

  async function bootstrap() {
    initTheme();
    initGlobalControls();
    await loadState();
    initComposer();
    initLindoView();
    initChronicleFilters();
    initGleanings();
    renderAll();
    loadLindoFeed(false);
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
