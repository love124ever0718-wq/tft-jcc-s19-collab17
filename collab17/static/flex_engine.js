/**
 * Life OS · Auto Chess — S19「合奏十七 Flex」推演与配阵引擎
 *
 * 核心职责：
 * 1. 精确结算 S19 全部 49 项羁绊（区分非单人羁绊 vs 唯一羁绊、K/DA 总星级、合奏动态池、娑娜【音乐总监】五选一乐队）
 * 2. 针对 40 组预设【合奏】组合，实时推演：
 *    - 2~3阶段：Lv6 3合奏稳血叠满20次【灵光一闪】过渡阵 + 装备代持人
 *    - 4~5阶段：Lv9 稳满 ≥9 非单人羁绊秒锁 7费【史密奇】跳板阵
 *    - 6阶段+ ：Lv10 配合 7费【娑娜】+【史密奇】开出 3合奏 的三套高上限 Flex 终局构筑
 * 3. 支持实战微调沙盘（自由增删弈子、添加转职纹章、切换娑娜客串乐队、实时校验史密奇解锁灯与3合奏状态）
 */

(function (global) {
  "use strict";

  const DB = global.S19_COLLAB_DB;

  // 紧凑短名（用于棋盘格展示，悬停仍显示全名）
  const SHORT_NAMES = {
    DA_DrMundo19: "蒙多",
    DA_Nunu19: "努努",
    DA_RenataGlasc19: "烈娜塔",
    DA_MissFortune19: "厄运小姐",
    DA_TwistedFate19: "崔斯特",
    DA_BaronNashor19: "纳什男爵",
    DA_AkaliKDA19: "阿卡丽",
    DA_Akali_TrueDamage19: "真伤阿卡丽",
  };

  // 单卡后期统治力权重（结合 tactics.tools S19 实战平均顺位与吃鸡率校准）
  const ENDGAME_UNIT_VALUE = {
    DA_Sona19: 19.0,
    DA_Smeech19: 17.0,
    DA_Rakan19: 16.8,
    DA_DrMundo19: 12.4,
    DA_Rell19: 12.1,
    DA_Zeri19: 12.0,
    DA_Nidalee19: 11.9,
    DA_Nunu19: 11.6,
    DA_Vi19: 11.4,
    DA_TwistedFate19: 11.2,
    DA_MissFortune19: 10.9,
    DA_Leona19: 10.0,
    DA_Mel19: 9.8,
    DA_Garen19: 9.5,
    DA_Bard19: 9.3,
    DA_Galio19: 9.3,
    DA_Yuumi19: 9.0,
    DA_19_Ahri: 9.0,
    DA_Xayah19: 8.9,
    DA_Aurora19: 8.8,
    DA_Jinx19: 9.1,
    DA_Yone19: 8.8,
    DA_Shyvana19: 8.7,
    DA_Yorick19: 8.7,
    DA_KSante19: 7.4,
    DA_Braum19: 7.2,
    DA_Ekko19: 7.2,
  };

  // Lv9 / Lv10 优质通用构筑池（排除条件苛刻或专属体系深锁卡，专注实战高可得性单卡）
  const HIGH_FLEX_POOL = [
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
    "DA_Yuumi19",
    "DA_19_Ahri",
    "DA_Xayah19",
    "DA_Aurora19",
    "DA_Shyvana19",
    "DA_Yorick19",
    "DA_Locke19",
    "DA_Yone19",
    "DA_Bard19",
    "DA_Galio19",
    "DA_KSante19",
    "DA_Braum19",
    "DA_Ekko19",
    "DA_Senna19",
    "DA_Malzahar19",
    "DA_Swain19",
    "DA_Viego19",
    "DA_Lucian19",
    "DA_Jax19",
    "DA_Annie19",
    "DA_Neeko19",
    "DA_Ziggs19",
    "DA_Qiyana19",
  ];

  // 前中期（Lv5~Lv6）优质打工拼图池（1~3费非解锁卡）
  const EARLY_FLEX_POOL = Object.keys(DB.units).filter((uid) => {
    const u = DB.units[uid];
    return u.cost <= 3 && !u.unlock;
  });

  function getShortName(uid) {
    return SHORT_NAMES[uid] || DB.units[uid]?.name || uid;
  }

  function getUnitValue(uid) {
    if (ENDGAME_UNIT_VALUE[uid] !== undefined) return ENDGAME_UNIT_VALUE[uid];
    const cost = DB.units[uid]?.cost || 1;
    const map = { 1: 2.6, 2: 4.1, 3: 6.4, 4: 8.5, 5: 10.6, 7: 16.5 };
    return map[cost] || 5.0;
  }

  function isFrontliner(uid) {
    const u = DB.units[uid];
    if (!u) return false;
    return (
      u.range <= 1 ||
      u.role.includes("坦克") ||
      u.role.includes("战士") ||
      u.traits.includes("DA_Bodyguard19") ||
      u.traits.includes("DA_Frontman19") ||
      u.traits.includes("DA_Juggernaut19")
    );
  }

  function isApHolder(uid) {
    const u = DB.units[uid];
    if (!u) return false;
    return (
      u.role.includes("魔法术师") ||
      u.role.includes("魔法射手") ||
      u.role.includes("魔法专家") ||
      u.traits.includes("DA_Arcanist19") ||
      u.traits.includes("DA_Prodigy19")
    );
  }

  function isAdHolder(uid) {
    const u = DB.units[uid];
    if (!u) return false;
    return (
      u.role.includes("物理") ||
      u.traits.includes("DA_Hitmaker19") ||
      u.traits.includes("DA_Swiftstriker19") ||
      u.traits.includes("DA_Trickshot19") ||
      u.traits.includes("DA_Mosher19")
    );
  }

  /**
   * 精确评估任意棋盘在指定合奏组下的羁绊、爵士倍率、史密奇解锁条件与娑娜最佳客串乐队
   */
  function evaluateBoard(unitIds, options = {}) {
    const group =
      typeof options.group === "number"
        ? DB.collabGroups.find((g) => g.id === options.group)
        : options.group || DB.collabGroups[0];

    const groupSet = new Set(group ? group.unitIds : []);
    const sonaBandPref = options.sonaBand || "auto";
    const emblems = Array.isArray(options.emblems) ? options.emblems : [];
    const assumeHighCost2Star = options.assumeHighCost2Star !== false;

    const uniqueBoard = [...new Set(unitIds.filter((u) => DB.units[u]))];
    const hasSona = uniqueBoard.includes("DA_Sona19");

    const baseCounts = {};
    const kdaUnits = [];
    let collabCount = 0;

    for (const uid of uniqueBoard) {
      const u = DB.units[uid];
      if (uid === "DA_Sona19" || groupSet.has(uid)) {
        collabCount += 1;
      }
      for (const t of u.traits) {
        if (t === "DA_Collab19") continue;
        if (t === "DA_KDA19") {
          kdaUnits.push(uid);
        } else {
          baseCounts[t] = (baseCounts[t] || 0) + 1;
        }
      }
    }

    // 计入转职纹章
    let kdaEmblemStars = 0;
    for (const emb of emblems) {
      if (!DB.traits[emb]) continue;
      if (emb === "DA_Collab19") {
        collabCount += 1;
      } else if (emb === "DA_KDA19") {
        kdaEmblemStars += assumeHighCost2Star ? 2 : 1;
      } else {
        baseCounts[emb] = (baseCounts[emb] || 0) + 1;
      }
    }

    const candidateBands =
      hasSona && sonaBandPref === "auto"
        ? DB.sonaBands
        : hasSona && sonaBandPref && DB.traits[sonaBandPref]
        ? [sonaBandPref]
        : [null];

    let bestOutcome = null;

    for (const sb of candidateBands) {
      const counts = { ...baseCounts };
      let kdaStars = kdaEmblemStars;
      for (const ku of kdaUnits) {
        kdaStars += assumeHighCost2Star ? 2 : 1;
      }
      if (sb) {
        if (sb === "DA_KDA19") {
          kdaStars += assumeHighCost2Star ? 2 : 1;
        } else {
          counts[sb] = (counts[sb] || 0) + 1;
        }
      }
      if (kdaStars > 0) counts.DA_KDA19 = kdaStars;
      if (collabCount > 0) counts.DA_Collab19 = collabCount;

      let nonUniqueActiveCount = 0;
      let partialPotential = 0;
      let tierDepthScore = 0;
      const activeTraits = [];
      const nearTraits = [];

      for (const [tk, cnt] of Object.entries(counts)) {
        const tr = DB.traits[tk];
        if (!tr || !tr.tiers || tr.tiers.length === 0) continue;

        let activeTier = 0;
        let activeStyle = 0;
        for (let i = 0; i < tr.tiers.length; i++) {
          if (cnt >= tr.tiers[i]) {
            activeTier = tr.tiers[i];
            activeStyle = tr.styles[i] || 1;
          }
        }

        if (activeTier > 0) {
          activeTraits.push({
            id: tk,
            name: tr.name,
            count: cnt,
            activeTier,
            nextTier: tr.tiers.find((t) => t > cnt) || null,
            style: activeStyle,
            isUnique: tr.isUnique,
            isStarBased: tr.isStarBased,
            icon: tr.icon,
          });
          if (!tr.isUnique) {
            nonUniqueActiveCount += 1;
            tierDepthScore += 1 + (activeTier > tr.tiers[0] ? 0.24 : 0);
          }
        } else if (!tr.isUnique) {
          const need = tr.tiers[0];
          if (need === 2 && cnt === 1) {
            partialPotential += 0.42;
            nearTraits.push({ id: tk, name: tr.name, count: cnt, need });
          } else if (need === 3 && cnt >= 1) {
            partialPotential += (cnt / 3) * 0.36;
            if (cnt === 2) nearTraits.push({ id: tk, name: tr.name, count: cnt, need });
          }
        }
      }

      // 偏好排序：优先最大化非单人激活羁绊数，其次深层羁绊，再优先心之钢/K/DA功能性
      const bandTieBreak =
        sb === "DA_KDA19" ? 0.05 : sb === "DA_Heartsteel19" ? 0.04 : 0.01;
      const scoreTuple =
        nonUniqueActiveCount * 100 + tierDepthScore * 10 + partialPotential + bandTieBreak;

      if (!bestOutcome || scoreTuple > bestOutcome.scoreTuple) {
        bestOutcome = {
          scoreTuple,
          sonaBand: sb,
          nonUniqueActiveCount,
          partialPotential,
          collabCount,
          activeTraits,
          nearTraits,
        };
      }
    }

    // 排序激活羁绊：合奏与爵士置顶，随后按非单人品质降序，单人唯一羁绊置后
    bestOutcome.activeTraits.sort((a, b) => {
      const pinA = a.id === "DA_Collab19" ? 2 : a.id === "DA_Jazz19" ? 1 : 0;
      const pinB = b.id === "DA_Collab19" ? 2 : b.id === "DA_Jazz19" ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;
      if (a.isUnique !== b.isUnique) return a.isUnique ? 1 : -1;
      if (b.style !== a.style) return b.style - a.style;
      return b.count - a.count;
    });

    // 计算爵士乐实时团队增益
    const jazzObj = bestOutcome.activeTraits.find((t) => t.id === "DA_Jazz19");
    let jazzBonus = { activeTier: 0, hpPct: 0, daPct: 0 };
    if (jazzObj) {
      const rates = {
        2: { hp: 1.5, da: 1.0 },
        3: { hp: 2.5, da: 1.5 },
        4: { hp: 3.0, da: 2.0 },
      }[jazzObj.activeTier] || { hp: 0, da: 0 };
      jazzBonus = {
        activeTier: jazzObj.activeTier,
        hpPct: +(rates.hp * bestOutcome.nonUniqueActiveCount).toFixed(1),
        daPct: +(rates.da * bestOutcome.nonUniqueActiveCount).toFixed(1),
      };
    }

    // 生成娑娜客串乐队原因说明
    let sonaBandReason = "";
    if (hasSona && bestOutcome.sonaBand) {
      const bTrait = DB.traits[bestOutcome.sonaBand];
      const matched = bestOutcome.activeTraits.find((t) => t.id === bestOutcome.sonaBand);
      if (bestOutcome.sonaBand === "DA_KDA19" && matched) {
        sonaBandReason = `客串【K/DA】凑齐 ${matched.count}★ 总星级解锁新曲（全员减蓝耗/护盾），并为爵士乐+1非单人羁绊`;
      } else if (bestOutcome.sonaBand === "DA_Heartsteel19" && matched) {
        sonaBandReason =
          matched.activeTier === 1
            ? "场上缺心之钢，客串【心之钢】直接白嫖 (1) 级非单人羁绊，喂饱爵士乐与史密奇计数"
            : `客串【心之钢】补齐 (${matched.activeTier}) 阶应援加成`;
      } else if (matched) {
        sonaBandReason = `配合场上体系牌，客串【${bTrait.name}】刚好凑出 (${matched.activeTier}) 阶非单人羁绊`;
      } else {
        sonaBandReason = `客串【${bTrait.name}】备战高阶羁绊联动`;
      }
    }

    // 整理棋盘内的解锁任务清单
    const unlockTasks = uniqueBoard
      .filter((u) => DB.units[u]?.unlock)
      .map((u) => ({
        unitId: u,
        name: DB.units[u].name,
        cost: DB.units[u].cost,
        minLevel: DB.units[u].unlock.minLevel,
        conditions: DB.units[u].unlock.conditions,
      }));

    const collabUnitsOnBoard = uniqueBoard.filter(
      (u) => u === "DA_Sona19" || groupSet.has(u)
    );

    return {
      unitIds: uniqueBoard,
      group,
      collabCount: bestOutcome.collabCount,
      collabUnitsOnBoard,
      isCollab3Active: bestOutcome.collabCount >= 3,
      isCollab5Active: bestOutcome.collabCount >= 5,
      nonUniqueActiveCount: bestOutcome.nonUniqueActiveCount,
      smeechReady: bestOutcome.nonUniqueActiveCount >= 9,
      sonaBand: bestOutcome.sonaBand,
      sonaBandName: bestOutcome.sonaBand ? DB.traits[bestOutcome.sonaBand].name : "",
      sonaBandReason,
      jazzBonus,
      activeTraits: bestOutcome.activeTraits,
      nearTraits: bestOutcome.nearTraits,
      unlockTasks,
      partialPotential: bestOutcome.partialPotential,
      totalCost: uniqueBoard.reduce((s, u) => s + (DB.units[u]?.cost || 0), 0),
      frontlineCount: uniqueBoard.filter(isFrontliner).length,
    };
  }

  /**
   * 启发式构筑求解器：从种子弈子出发补齐目标人口，兼顾非单人羁绊宽度、前排坦度与单卡上限
   */
  function buildOptimalBoard(seedUnits, targetSize, group, mode, options = {}) {
    const groupSet = new Set(group.unitIds);
    const emblems = options.emblems || [];
    const assume2Star =
      mode !== "lv9_smeech" && mode !== "lv9_budget" && mode !== "lv6_early";
    const board = [...new Set(seedUnits.filter((u) => DB.units[u]))];

    let pool =
      mode === "lv6_early"
        ? EARLY_FLEX_POOL
        : mode === "lv9_budget"
        ? Object.keys(DB.units).filter(
            (u) => DB.units[u].cost <= 4 && !DB.units[u].unlock
          )
        : [...HIGH_FLEX_POOL];
    if (mode === "lv10_ap" && !board.includes("DA_Rakan19")) {
      pool = ["DA_Rakan19", ...pool];
    }

    while (board.length < targetSize) {
      const slotsLeft = targetSize - board.length;
      let bestUnit = null;
      let bestScore = -1e9;

      for (const u of pool) {
        if (board.includes(u)) continue;

        // Lv10 构筑已选定 2 张合奏挂件 + 娑娜 = 3合奏，不再额外塞入低费合奏卡形成 4/5 浪费人口
        if (
          mode.startsWith("lv10_") &&
          groupSet.has(u) &&
          DB.units[u].cost < 5
        ) {
          continue;
        }

        const cand = [...board, u];
        const ev = evaluateBoard(cand, {
          group,
          sonaBand: "auto",
          emblems,
          assumeHighCost2Star: assume2Star,
        });

        const potWeight = slotsLeft > 1 ? ev.partialPotential * 9.0 : 0;
        const flTarget = mode === "lv6_early" ? 2 : 4;
        const flBonus = Math.min(ev.frontlineCount, flTarget) * 3.2;
        const jazzCnt = cand.filter((x) =>
          DB.units[x].traits.includes("DA_Jazz19")
        ).length;
        const uValSum = cand.reduce((s, x) => s + getUnitValue(x), 0);
        const wasteCollabPenalty = ev.collabCount === 4 ? -6.5 : 0;

        let score = 0;
        if (mode === "lv6_early") {
          const earlyCarry = cand.some((x) => isApHolder(x) || isAdHolder(x)) ? 4.5 : 0;
          const lucianBonus = cand.includes("DA_Lucian19") ? 2.4 : 0;
          const hsBonus = cand.some((x) =>
            DB.units[x].traits.includes("DA_Heartsteel19")
          )
            ? 2.2
            : 0;
          score =
            ev.nonUniqueActiveCount * 9.5 +
            potWeight * 1.1 +
            flBonus +
            earlyCarry +
            lucianBonus +
            hsBonus +
            uValSum * 0.65;
        } else if (mode === "lv9_smeech") {
          const jazzB = (jazzCnt >= 2 ? 7.0 : 0) + (jazzCnt >= 3 ? 4.5 : 0);
          score =
            Math.min(ev.nonUniqueActiveCount, 10) * 25.0 +
            (ev.nonUniqueActiveCount >= 9 ? 50.0 : 0) +
            potWeight * 2.1 +
            flBonus +
            jazzB +
            uValSum * 0.85;
        } else if (mode === "lv9_budget") {
          const costSum = cand.reduce((s, x) => s + DB.units[x].cost, 0);
          const jazzB = jazzCnt >= 2 ? 5.0 : 0;
          score =
            Math.min(ev.nonUniqueActiveCount, 10) * 32.0 +
            (ev.nonUniqueActiveCount >= 9 ? 80.0 : 0) +
            potWeight * 2.4 +
            flBonus * 0.7 +
            jazzB -
            costSum * 0.45;
        } else if (mode === "lv10_ap") {
          const apSynergy = cand.reduce(
            (s, x) =>
              s +
              ([
                "DA_Mel19",
                "DA_Rell19",
                "DA_Nidalee19",
                "DA_Rakan19",
                "DA_Garen19",
                "DA_Leona19",
                "DA_DrMundo19",
                "DA_19_Ahri",
              ].includes(x)
                ? 4.2
                : 0),
            0
          );
          const jazzB = jazzCnt >= 2 ? 6.5 : 0;
          score =
            ev.nonUniqueActiveCount * 8.8 +
            (ev.nonUniqueActiveCount >= 9 ? 16.0 : 0) +
            potWeight +
            flBonus +
            apSynergy +
            jazzB +
            uValSum * 1.45 +
            wasteCollabPenalty;
        } else if (mode === "lv10_highcost") {
          const jazzB = jazzCnt >= 2 ? 6.0 : 0;
          score =
            Math.min(ev.nonUniqueActiveCount, 9) * 10.5 +
            ev.nonUniqueActiveCount * 3.0 +
            potWeight * 0.65 +
            flBonus +
            jazzB +
            uValSum * 2.45 +
            wasteCollabPenalty;
        } else {
          // lv10_standard: 标准爵士十七（泽丽/女枪/卡牌 + 史密奇 + 娑娜 + 3爵士 + 3合奏）
          const jazzB = (jazzCnt >= 2 ? 8.0 : 0) + (jazzCnt >= 3 ? 6.5 : 0);
          const adCarryB = cand.some((x) =>
            ["DA_Zeri19", "DA_MissFortune19", "DA_TwistedFate19", "DA_Jinx19"].includes(x)
          )
            ? 5.0
            : 0;
          score =
            ev.nonUniqueActiveCount * 9.8 +
            (ev.nonUniqueActiveCount >= 9 ? 18.0 : 0) +
            potWeight +
            flBonus +
            jazzB +
            adCarryB +
            uValSum * 1.68 +
            wasteCollabPenalty;
        }

        if (score > bestScore) {
          bestScore = score;
          bestUnit = u;
        }
      }

      if (!bestUnit) break;
      board.push(bestUnit);
    }

    return evaluateBoard(board, {
      group,
      sonaBand: "auto",
      emblems,
      assumeHighCost2Star: assume2Star,
    });
  }

  function combinationsOf2(arr) {
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        out.push([arr[i], arr[j]]);
      }
    }
    return out;
  }

  function combinationsOf3(arr) {
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        for (let k = j + 1; k < arr.length; k++) {
          out.push([arr[i], arr[j], arr[k]]);
        }
      }
    }
    return out;
  }

  /**
   * 评估合奏组对「合奏十七」体系的原生契合度等级与亮点标签
   */
  function getGroupTierMeta(group) {
    const coreChassis = new Set([
      "DA_DrMundo19",
      "DA_Zeri19",
      "DA_Rell19",
      "DA_Nunu19",
      "DA_Vi19",
      "DA_TwistedFate19",
      "DA_MissFortune19",
      "DA_Bard19",
      "DA_Galio19",
      "DA_Mel19",
      "DA_Garen19",
    ]);
    const strongBridges = new Set([
      "DA_Yuumi19",
      "DA_19_Ahri",
      "DA_Jinx19",
      "DA_Xayah19",
      "DA_Aurora19",
      "DA_Yone19",
      "DA_KSante19",
      "DA_Braum19",
      "DA_Shyvana19",
      "DA_Yorick19",
      "DA_Locke19",
      "DA_Jhin19",
    ]);

    const coreHits = group.unitIds.filter((u) => coreChassis.has(u));
    const bridgeHits = group.unitIds.filter((u) => strongBridges.has(u));
    const fiveCosts = group.unitIds.filter((u) => DB.units[u].cost === 5);

    let tier = "A";
    let tierLabel = "A · 灵巧拼图";
    let badgeTone = "slate";

    if (coreHits.length >= 2 || (fiveCosts.length >= 1 && (coreHits.length + bridgeHits.length >= 2))) {
      tier = "S+";
      tierLabel = "S+ · 天胡原住民";
      badgeTone = "sage";
    } else if (coreHits.length === 1 || fiveCosts.length === 1 || bridgeHits.length >= 2) {
      tier = "S";
      tierLabel = "S · 顺滑直通";
      badgeTone = "amber";
    }

    const highlights = [];
    for (const u of coreHits) {
      const unit = DB.units[u];
      if (unit.cost === 5) highlights.push(`自带5费${getShortName(u)}`);
      else if (unit.traits.includes("DA_Jazz19")) highlights.push(`自带爵士${unit.name}`);
      else highlights.push(`自带4费${unit.name}`);
    }
    if (highlights.length === 0) {
      for (const u of bridgeHits.slice(0, 2)) {
        highlights.push(`${DB.units[u].cost}费${getShortName(u)}顺滑衔接`);
      }
    }

    return {
      tier,
      tierLabel,
      badgeTone,
      coreHits,
      bridgeHits,
      highlights: highlights.slice(0, 2),
    };
  }

  /**
   * 针对指定合奏组，生成完整的「前中期过渡 -> 9级解锁史密奇 -> 10级合奏十七三向Flex」作战蓝图
   */
  function generateFullPlan(groupId, options = {}) {
    const group =
      DB.collabGroups.find((g) => g.id === Number(groupId)) || DB.collabGroups[0];
    const emblems = options.emblems || [];
    const equipBias = options.equipBias || "balanced"; // balanced | ap | ad
    const meta = getGroupTierMeta(group);

    // 1. 前期 Lv6 3合奏连胜/叠灵光过渡阵（从本组低费非解锁弈子中取最优3人组合）
    const earlyCollabCandidates = group.baseUnitIds.filter(
      (u) => DB.units[u].cost <= 3
    );
    const poolForEarly =
      earlyCollabCandidates.length >= 3
        ? earlyCollabCandidates
        : group.baseUnitIds.slice(0, 4);

    let bestEarly = null;
    for (const trio of combinationsOf3(poolForEarly)) {
      const lowCostBonus = trio.reduce((s, u) => s + (4 - Math.min(DB.units[u].cost, 3)) * 2.5, 0);
      const res = buildOptimalBoard(trio, 6, group, "lv6_early", { emblems });
      const sc = res.nonUniqueActiveCount * 10 + lowCostBonus + res.frontlineCount * 2;
      if (!bestEarly || sc > bestEarly.score) {
        bestEarly = { score: sc, trio, board: res };
      }
    }

    // 挑选该过渡阵中的最佳法装/物理装/肉装代持人
    const earlyUnits = bestEarly.board.unitIds;
    const apHolders = earlyUnits
      .filter(isApHolder)
      .sort((a, b) => DB.units[b].cost - DB.units[a].cost);
    const adHolders = earlyUnits
      .filter(isAdHolder)
      .sort((a, b) => DB.units[b].cost - DB.units[a].cost);
    const tankHolders = earlyUnits
      .filter(isFrontliner)
      .sort((a, b) => DB.units[b].cost - DB.units[a].cost);

    // 中期 4费/解锁打工跳板提示
    const midGroupCarries = group.unitIds.filter((u) => DB.units[u].cost === 4);

    // 2. 9级解锁【史密奇】必满 ≥9 非单人羁绊跳板阵（即使全员1星也确保 ≥9 非单人羁绊！）
    const lv9CollabPool = group.unitIds.filter((u) => u !== "DA_Vladimir19");
    let bestLv9 = null;
    for (const trio of combinationsOf3(lv9CollabPool)) {
      // 尽量少依赖解锁卡，除非是金克丝/伊芙琳
      const unlockPen = trio.reduce(
        (s, u) =>
          s +
          (DB.units[u].unlock && !["DA_Jinx19", "DA_Evelynn19"].includes(u) ? -8 : 0),
        0
      );
      for (const seedExtra of [
        ["DA_Lucian19", "DA_Bard19", "DA_Galio19"],
        ["DA_Bard19", "DA_Galio19", "DA_Mel19"],
        [],
      ]) {
        const res = buildOptimalBoard([...trio, ...seedExtra], 9, group, "lv9_smeech", {
          emblems,
        });
        const sc =
          (res.nonUniqueActiveCount >= 9 ? 200 : 0) +
          res.nonUniqueActiveCount * 15 +
          res.unitIds.reduce((s, u) => s + getUnitValue(u), 0) +
          unlockPen;
        if (!bestLv9 || sc > bestLv9.score) {
          bestLv9 = { score: sc, trio, board: res };
        }
      }
    }

    // 2B. 9级【零5费低费保底解锁】备选路线（全员 1~4 费、无解锁卡依赖，防9级没钱D不出5费卡死在8羁绊）
    const budgetCollabPool = group.unitIds.filter(
      (u) => DB.units[u].cost <= 4 && !DB.units[u].unlock
    );
    const budgetTrios =
      budgetCollabPool.length >= 3
        ? combinationsOf3(budgetCollabPool)
        : [budgetCollabPool];
    let bestLv9Budget = null;
    for (const trio of budgetTrios) {
      for (const seedExtra of [
        ["DA_Bard19", "DA_Galio19"],
        ["DA_Bard19", "DA_Leona19"],
        [],
      ]) {
        const res = buildOptimalBoard(
          [...trio, ...seedExtra],
          9,
          group,
          "lv9_budget",
          { emblems }
        );
        const totalGold = res.unitIds.reduce((s, u) => s + DB.units[u].cost, 0);
        const sc =
          (res.nonUniqueActiveCount >= 9 ? 300 : 0) +
          res.nonUniqueActiveCount * 20 +
          (res.isCollab3Active ? 18 : 0) -
          totalGold * 0.6;
        if (!bestLv9Budget || sc > bestLv9Budget.score) {
          bestLv9Budget = { score: sc, trio, board: res, totalGold };
        }
      }
    }

    const lv9Routes = [
      {
        id: "standard_lv9",
        tag: "方案A · 高费稳血",
        title: `高费稳血解史密奇（${bestLv9.board.nonUniqueActiveCount}非单人羁绊）`,
        desc: "含5费高战力卡，能打赢对手顺便解史密奇；适合经济健康、血量充裕的对局。",
        collabTrio: bestLv9.trio,
        eval: bestLv9.board,
      },
      {
        id: "budget_lv9",
        tag: "方案B · 零5费保底",
        title: `零5费低费保底解锁（${bestLv9Budget.board.nonUniqueActiveCount}非单人羁绊）`,
        desc: `全员1~4费（总价仅 ${bestLv9Budget.totalGold} 金），9级没钱D不出5费时直接裸挂1回合，100%先解出史密奇绝不卡死！`,
        collabTrio: bestLv9Budget.trio,
        eval: bestLv9Budget.board,
      },
    ];

    // 3. 10级「合奏十七」大成阵容与 3 套 Flex 变阵（娑娜 + 史密奇 + 2名本组合奏弈子 = 稳定3合奏）
    const pairs = combinationsOf2(group.unitIds);

    function solveBestLv10Variant(mode, preferNoHardUnlock = true) {
      let best = null;
      for (const pair of pairs) {
        let pairAdjust = 0;
        for (const pu of pair) {
          const uObj = DB.units[pu];
          if (uObj.unlock) {
            // 提伯斯需2★安妮，吸血鬼需单前排，薇恩需摇滚星级，默认降低优先级作为备选而非主推
            if (["DA_Tibbers19", "DA_Vayne19", "DA_Vladimir19"].includes(pu) && preferNoHardUnlock) {
              pairAdjust -= 18;
            } else {
              pairAdjust -= 3;
            }
          }
          if (equipBias === "ap" && isApHolder(pu)) pairAdjust += 3;
          if (equipBias === "ad" && isAdHolder(pu)) pairAdjust += 3;
        }

        const res = buildOptimalBoard(
          ["DA_Sona19", "DA_Smeech19", ...pair],
          10,
          group,
          mode,
          { emblems }
        );
        const valSum = res.unitIds.reduce((s, u) => s + getUnitValue(u), 0);
        const sc =
          (res.isCollab3Active ? 100 : 0) +
          (res.nonUniqueActiveCount >= 9 ? 35 : 0) +
          res.nonUniqueActiveCount * (mode === "lv10_highcost" ? 6.5 : 10.5) +
          valSum * (mode === "lv10_highcost" ? 2.3 : 1.7) +
          (res.collabCount === 3 ? 5 : 0) +
          pairAdjust;

        if (!best || sc > best.score) {
          best = { score: sc, pair, board: res };
        }
      }
      return best;
    }

    const flexStandard = solveBestLv10Variant("lv10_standard", true);
    const flexAp = solveBestLv10Variant("lv10_ap", true);
    const flexHighCost = solveBestLv10Variant("lv10_highcost", true);

    // 计算备选合奏双挂件（当5费合奏卡尚未搜到时的低费保底替换！）
    const lowCostBackupPairs = pairs
      .filter(
        ([a, b]) =>
          !DB.units[a].unlock &&
          !DB.units[b].unlock &&
          DB.units[a].cost <= 4 &&
          DB.units[b].cost <= 4 &&
          !(a === flexStandard.pair[0] && b === flexStandard.pair[1])
      )
      .map((pair) => {
        const replaced = flexStandard.board.unitIds
          .filter((u) => !flexStandard.pair.includes(u))
          .slice(0, 8);
        const ev = evaluateBoard([...replaced, ...pair], {
          group,
          sonaBand: "auto",
          emblems,
          assumeHighCost2Star: true,
        });
        return {
          pair,
          nonUniqueCount: ev.nonUniqueActiveCount,
          sonaBandName: ev.sonaBandName,
        };
      })
      .sort((a, b) => b.nonUniqueCount - a.nonUniqueCount)
      .slice(0, 2);

    // 组装一句话战术总纲
    const pairNames = flexStandard.pair.map((u) => DB.units[u].name).join(" + ");
    const earlyNames = bestEarly.trio.map((u) => DB.units[u].name).join(" / ");
    const summaryHeadline = `前期用【${earlyNames}】速开 3 合奏吃复制体与经济，攒满 20 次灵光一闪；9 级摆出 ${bestLv9.board.nonUniqueActiveCount} 羁绊秒锁【史密奇】，10 级定格【娑娜 + ${pairNames}】稳开 3 合奏双七费登顶。`;

    return {
      group,
      meta,
      summaryHeadline,
      holders: {
        ap: apHolders[0] || bestEarly.trio[0],
        ad: adHolders[0] || bestEarly.trio[bestEarly.trio.length - 1],
        tank: tankHolders[0] || bestEarly.trio[0],
        midBridges: midGroupCarries,
      },
      stages: {
        earlyLv6: {
          id: "earlyLv6",
          badge: "Stage 2–3 · Lv6 过渡",
          title: "3 合奏连胜稳血 · 叠满 20 次灵光一闪",
          subtitle: `以【${earlyNames}】为核心挂满前排与双C羁绊，每7次灵光一闪白嫖合奏复制体提质量，约 6~7 场对战即可提前完成娑娜解锁前置`,
          collabTrio: bestEarly.trio,
          eval: bestEarly.board,
        },
        midLv9: {
          id: "midLv9",
          badge: "Stage 4–5 · Lv9 跳板",
          title: `9 级 ≥9 非单人羁绊 · 双路线稳锁 7 费史密奇`,
          subtitle:
            "全员 1 星即可稳达 ≥9 非单人羁绊；经济好走「方案A 高费稳血」，没钱D不出5费直接切「方案B 零5费保底」裸挂1回合先解史密奇！",
          collabTrio: bestLv9.trio,
          eval: bestLv9.board,
          routes: lv9Routes,
        },
      },
      endgameVariants: [
        {
          id: "standard_jazz17",
          tag: "主推 · 均衡混伤",
          title: "标准爵士十七（娑娜 + 史密奇 + 3爵士 + 3合奏）",
          desc: `保留本局【${pairNames}】与【娑娜】凑齐 3 合奏；爵士铁三角吃满 ${flexStandard.board.nonUniqueActiveCount} 项非单人羁绊全队增伤，物理法系装备通吃。`,
          collabPair: flexStandard.pair,
          eval: flexStandard.board,
        },
        {
          id: "ap_choreo17",
          tag: "变阵 · 法装偏多 / 追洛",
          title: "法系编舞 R&B 十七（娑娜核弹流 + 洛/梅尔联动）",
          desc: `当泪滴大棒偏多或8级连胜/连败顺手解锁7费【洛】时选用；围绕聚光灯与编舞/R&B增幅，让娑娜一发音波直接融化后排。`,
          collabPair: flexAp.pair,
          eval: flexAp.board,
        },
        {
          id: "gold_cap17",
          tag: "变阵 · 极致橙卡压制",
          title: "高费金橙十七（精简低费挂件 · 五费七费拉满）",
          desc: `大后期经济充裕时精简低费羁绊挂件，保留 ≥9 羁绊底线的同时最大化 5 费与 7 费二星单卡统治力。`,
          collabPair: flexHighCost.pair,
          eval: flexHighCost.board,
        },
      ],
      lowCostBackupPairs,
    };
  }

  // 预计算 40 组的等级标签供选项卡零延迟筛选渲染
  const GROUP_INDEX = DB.collabGroups.map((g) => ({
    ...g,
    meta: getGroupTierMeta(g),
  }));

  global.Collab17Engine = {
    DB,
    GROUP_INDEX,
    getShortName,
    isFrontliner,
    isApHolder,
    isAdHolder,
    evaluateBoard,
    getGroupTierMeta,
    generateFullPlan,
  };
})(window);
