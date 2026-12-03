/**
 * 合奏十七 · 单屏一图流小抄卡（Canvas 高清竖版生成）与纯文本速查清单
 * 零第三方依赖，支持主题同步、跨域头像自动容错降级，确保 100% 可导出 PNG。
 */
(function () {
  "use strict";

  const COST_COLORS = {
    1: "#8b949e",
    2: "#3f9c67",
    3: "#3b82c4",
    4: "#a64ac9",
    5: "#d98a1f",
    7: "#d14d72",
  };

  function getThemePalette() {
    const isNight = document.documentElement.getAttribute("data-theme") === "night";
    if (isNight) {
      return {
        bg: "#161513",
        card: "#201e1b",
        subtle: "#292622",
        border: "#3b362f",
        ink: "#f3efe7",
        sub: "#b4aca0",
        amber: "#e5a957",
        amberSoft: "rgba(229, 169, 87, 0.16)",
        sage: "#7bc19b",
        sageSoft: "rgba(123, 193, 155, 0.15)",
      };
    }
    return {
      bg: "#f5f2ea",
      card: "#fcfbf8",
      subtle: "#f0ece2",
      border: "#d4cdc0",
      ink: "#1f1e1b",
      sub: "#5e5950",
      amber: "#9b6c2e",
      amberSoft: "#f6ecda",
      sage: "#3f6a54",
      sageSoft: "#e5efe9",
    };
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function loadImageCorsSafe(url, timeoutMs = 2600) {
    return new Promise((resolve) => {
      if (!url) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.crossOrigin = "anonymous";
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          resolve(null);
        }
      }, timeoutMs);
      img.onload = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(img);
        }
      };
      img.onerror = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(null);
        }
      };
      img.src = url;
    });
  }

  async function preloadUnitAvatars(unitIds, DB) {
    const unique = [...new Set(unitIds)];
    const map = new Map();
    await Promise.all(
      unique.map(async (uid) => {
        const u = DB.units[uid];
        const img = u && u.face ? await loadImageCorsSafe(u.face) : null;
        map.set(uid, img);
      })
    );
    return map;
  }

  function drawUnitCell(ctx, opts) {
    const { x, y, w, h, unit, isCollab, img, palette } = opts;
    const costColor = COST_COLORS[unit.cost] || "#8b949e";

    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fillStyle = isCollab ? palette.amberSoft : palette.subtle;
    ctx.fill();
    ctx.lineWidth = isCollab ? 2.4 : 1.5;
    ctx.strokeStyle = isCollab ? palette.amber : palette.border;
    ctx.stroke();

    const avSize = Math.min(w - 22, 64);
    const avX = x + (w - avSize) / 2;
    const avY = y + 12;

    ctx.save();
    roundRectPath(ctx, avX, avY, avSize, avSize, 12);
    ctx.clip();
    if (img) {
      ctx.drawImage(img, avX, avY, avSize, avSize);
    } else {
      ctx.fillStyle = palette.card;
      ctx.fillRect(avX, avY, avSize, avSize);
      ctx.fillStyle = costColor;
      ctx.font = '700 22px "PingFang SC", -apple-system, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(unit.name.slice(0, 2), avX + avSize / 2, avY + avSize / 2);
    }
    ctx.restore();

    roundRectPath(ctx, avX, avY, avSize, avSize, 12);
    ctx.lineWidth = 3;
    ctx.strokeStyle = costColor;
    ctx.stroke();

    // 费用角标
    roundRectPath(ctx, x + 6, y + 6, 22, 20, 6);
    ctx.fillStyle = costColor;
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = '800 13px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(unit.cost), x + 17, y + 16.5);

    if (isCollab) {
      roundRectPath(ctx, x + w - 34, y + 6, 28, 20, 6);
      ctx.fillStyle = palette.amber;
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = '800 11px "PingFang SC", -apple-system, sans-serif';
      ctx.fillText("合奏", x + w - 20, y + 16.5);
    }

    // 弈子名
    ctx.fillStyle = palette.ink;
    ctx.font = '700 17px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const shortName = unit.name.length > 5 ? unit.name.slice(0, 4) + "…" : unit.name;
    ctx.fillText(shortName, x + w / 2, avY + avSize + 8);
  }

  function drawStageSection(ctx, opts) {
    const {
      y,
      title,
      badge,
      badgeColor,
      badgeBg,
      unitIds,
      cols,
      gSet,
      avatarMap,
      DB,
      palette,
      subLine,
    } = opts;

    const padX = 28;
    const cardW = 750 - padX * 2;
    const rows = Math.ceil(unitIds.length / cols);
    const cellGap = 10;
    const cellW = (cardW - 28 - cellGap * (cols - 1)) / cols;
    const cellH = 110;
    const headerH = subLine ? 68 : 46;
    const cardH = headerH + rows * cellH + (rows - 1) * cellGap + 20;

    roundRectPath(ctx, padX, y, cardW, cardH, 18);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = palette.border;
    ctx.stroke();

    // 标题
    ctx.fillStyle = palette.ink;
    ctx.font = '800 22px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(title, padX + 16, y + 26);

    // 右侧状态胶囊
    ctx.font = '700 15px "PingFang SC", -apple-system, sans-serif';
    const bw = ctx.measureText(badge).width + 22;
    roundRectPath(ctx, padX + cardW - bw - 14, y + 12, bw, 28, 14);
    ctx.fillStyle = badgeBg;
    ctx.fill();
    ctx.fillStyle = badgeColor;
    ctx.textAlign = "center";
    ctx.fillText(badge, padX + cardW - bw / 2 - 14, y + 26.5);

    if (subLine) {
      ctx.fillStyle = palette.amber;
      ctx.font = '700 16px "PingFang SC", -apple-system, sans-serif';
      ctx.textAlign = "left";
      ctx.fillText(subLine, padX + 16, y + 52);
    }

    const startY = y + headerH;
    unitIds.forEach((uid, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = padX + 14 + col * (cellW + cellGap);
      const cy = startY + row * (cellH + cellGap);
      const unit = DB.units[uid];
      if (!unit) return;
      drawUnitCell(ctx, {
        x: cx,
        y: cy,
        w: cellW,
        h: cellH,
        unit,
        isCollab: gSet.has(uid),
        img: avatarMap.get(uid),
        palette,
      });
    });

    return y + cardH + 16;
  }

  async function renderCheatSheetDataUrl(plan, variantId, DB, lv9RouteId = "standard_lv9") {
    const palette = getThemePalette();
    const gSet = new Set(plan.group.unitIds);
    const activeVar =
      plan.endgameVariants.find((v) => v.id === variantId) || plan.endgameVariants[0];
    const lv9Routes = plan.stages.midLv9.routes || [];
    const activeLv9 =
      lv9Routes.find((r) => r.id === lv9RouteId) || {
        tag: "Lv9 跳板",
        title: "Lv9 秒锁史密奇跳板",
        eval: plan.stages.midLv9.eval,
      };

    const lv6Ids = plan.stages.earlyLv6.eval.unitIds;
    const lv9Ids = activeLv9.eval.unitIds;
    const lv10Ids = [...activeVar.eval.unitIds].sort((a, b) => {
      const ca = DB.units[a].cost;
      const cb = DB.units[b].cost;
      if (cb !== ca) return cb - ca;
      return (gSet.has(b) ? 1 : 0) - (gSet.has(a) ? 1 : 0);
    });

    const avatarMap = await preloadUnitAvatars([...lv6Ids, ...lv9Ids, ...lv10Ids], DB);

    // 预估总高度
    const W = 750;
    const H = 1360;
    const dpr = 2;
    const canvas = document.createElement("canvas");
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    // 背景
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    // 顶部横幅
    const padX = 28;
    roundRectPath(ctx, padX, 24, W - padX * 2, 110, 18);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = palette.amber;
    ctx.stroke();

    ctx.fillStyle = palette.amber;
    ctx.font = '800 15px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("金铲铲 / 云顶 S19 · 合奏十七单屏战术小抄", padX + 18, 40);

    const tierLabel = plan.group.meta?.tierLabel || "S19 合奏池";
    ctx.fillStyle = palette.ink;
    ctx.font = '800 30px "Songti SC", "PingFang SC", serif';
    ctx.fillText(`第 ${plan.group.code} 组合奏 ｜ ${tierLabel}`, padX + 18, 64);

    const poolNames = plan.group.unitIds
      .map((u) => `${DB.units[u].name}(${DB.units[u].cost})`)
      .join(" · ");
    ctx.fillStyle = palette.sub;
    ctx.font = '600 16px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(`本局合奏池：${poolNames}`, padX + 18, 104);

    let cursorY = 150;

    // 阶段 1: Lv6
    cursorY = drawStageSection(ctx, {
      y: cursorY,
      title: "Stage 2–3 · Lv6 3合奏打工（叠20灵光）",
      badge: `3合奏 · ${plan.stages.earlyLv6.eval.nonUniqueActiveCount}羁绊`,
      badgeColor: palette.sage,
      badgeBg: palette.sageSoft,
      unitIds: lv6Ids,
      cols: 6,
      gSet,
      avatarMap,
      DB,
      palette,
    });

    // 阶段 2: Lv9
    cursorY = drawStageSection(ctx, {
      y: cursorY,
      title: `Stage 4–5 · Lv9 ${activeLv9.tag || "秒锁史密奇"}`,
      badge: `✓ ${activeLv9.eval.nonUniqueActiveCount}项非单人羁绊`,
      badgeColor: palette.amber,
      badgeBg: palette.amberSoft,
      unitIds: lv9Ids,
      cols: 5,
      gSet,
      avatarMap,
      DB,
      palette,
    });

    // 阶段 3: Lv10
    const shortVarTitle = activeVar.title.replace(/（.*?）/g, "").trim();
    cursorY = drawStageSection(ctx, {
      y: cursorY,
      title: `Stage 6+ · Lv10 ${shortVarTitle}`,
      badge: `3合奏 · ${activeVar.eval.nonUniqueActiveCount}羁绊`,
      badgeColor: palette.sage,
      badgeBg: palette.sageSoft,
      subLine: `🎹 娑娜【音乐总监】推荐客串：【${activeVar.eval.sonaBandName || "K/DA"}】`,
      unitIds: lv10Ids,
      cols: 5,
      gSet,
      avatarMap,
      DB,
      palette,
    });

    // 底部神装与代持速查
    const apHolder = DB.units[plan.holders.ap]?.name || "法师";
    const adHolder = DB.units[plan.holders.ad]?.name || "射手/战士";
    const tankHolder = DB.units[plan.holders.tank]?.name || "主坦";

    roundRectPath(ctx, padX, cursorY, W - padX * 2, 134, 18);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = palette.border;
    ctx.stroke();

    ctx.fillStyle = palette.ink;
    ctx.font = '800 18px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("三核神装与前期代持", padX + 16, cursorY + 14);

    ctx.font = '600 15.5px "PingFang SC", -apple-system, sans-serif';
    ctx.fillStyle = palette.sub;
    ctx.fillText(
      `法核娑娜（代持 ${apHolder}）：蓝霸符/青龙刀 + 法爆/大帽/虚空杖`,
      padX + 16,
      cursorY + 46
    );
    ctx.fillText(
      `物理副核（代持 ${adHolder}）：史密奇血手/夜刃/饮血 ｜ 泽丽无尽/轻语`,
      padX + 16,
      cursorY + 74
    );
    ctx.fillText(
      `前排主坦（代持 ${tankHolder}）：狂徒/振奋/板甲/薄暮 ｜ 多余拳套合偷`,
      padX + 16,
      cursorY + 102
    );

    // 裁剪多余底部留白，导出紧凑成图
    const finalH = Math.min(H, cursorY + 158);
    const outCanvas = document.createElement("canvas");
    outCanvas.width = W * dpr;
    outCanvas.height = finalH * dpr;
    const outCtx = outCanvas.getContext("2d");
    outCtx.drawImage(canvas, 0, 0, W * dpr, finalH * dpr, 0, 0, W * dpr, finalH * dpr);

    return outCanvas.toDataURL("image/png");
  }

  function buildPlainTextRoster(plan, variantId, DB, stageScope = "all", lv9RouteId = "standard_lv9") {
    const activeVar =
      plan.endgameVariants.find((v) => v.id === variantId) || plan.endgameVariants[0];
    const lv9Routes = plan.stages.midLv9.routes || [];
    const activeLv9 =
      lv9Routes.find((r) => r.id === lv9RouteId) || {
        tag: "Lv9 跳板",
        eval: plan.stages.midLv9.eval,
      };
    const fmtUnits = (ids) =>
      ids.map((u) => `${DB.units[u].name}(${DB.units[u].cost})`).join("、");

    const tierLabel = plan.group.meta?.tierLabel || "S19 合奏池";
    const lines = [
      `【S19 合奏十七 · ${plan.group.code} 组 (${tierLabel})】`,
      `合奏池：${fmtUnits(plan.group.unitIds)}`,
    ];

    if (stageScope === "all" || stageScope === "lv6") {
      lines.push(`Lv6打工：${fmtUnits(plan.stages.earlyLv6.eval.unitIds)}`);
    }
    if (stageScope === "all" || stageScope === "lv9") {
      lines.push(
        `Lv9史密奇[${activeLv9.tag}](${activeLv9.eval.nonUniqueActiveCount}羁绊)：${fmtUnits(
          activeLv9.eval.unitIds
        )}`
      );
    }
    if (stageScope === "all" || stageScope === "lv10") {
      lines.push(
        `Lv10大成(${activeVar.title})：${fmtUnits(activeVar.eval.unitIds)}`
      );
      lines.push(`娑娜客串乐队：【${activeVar.eval.sonaBandName || "K/DA"}】`);
    }

    const apHolder = DB.units[plan.holders.ap]?.name || "法师";
    const adHolder = DB.units[plan.holders.ad]?.name || "射手/战士";
    const tankHolder = DB.units[plan.holders.tank]?.name || "主坦";
    lines.push(
      `代持：法装→${apHolder} ｜ 物装→${adHolder} ｜ 肉装→${tankHolder}`
    );
    return lines.join("\n");
  }

  window.Collab17CheatSheet = {
    renderCheatSheetDataUrl,
    buildPlainTextRoster,
  };
})();
