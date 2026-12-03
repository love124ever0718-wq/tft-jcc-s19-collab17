/**
 * Life OS · Auto Chess — S19【棱彩音乐盛典】领域预设与隽永词典
 */

window.LIFE_OS_S19 = {
  season: {
    code: "S19",
    name: "棱彩音乐盛典",
    launchDate: "2026-12-03",
    motto: "珍视流逝的辰光，让每一局博弈沉淀为自己的回响。",
  },

  // S19 核心音乐厂牌与常见流派（点击即选，支持随时补充个人常用称呼）
  lineupGroups: [
    {
      group: "核心厂牌",
      items: [
        { name: "K/DA", hint: "总星级解锁新曲" },
        { name: "真实伤害", hint: "黑胶 A/B 面切换" },
        { name: "心之钢", hint: "本命角色应援" },
        { name: "五杀乐队", hint: "重金属处决 / 棱彩" },
      ],
    },
    {
      group: "雅乐曲风",
      items: [
        { name: "古典乐", hint: "沉醉递增伤害" },
        { name: "爵士乐", hint: "多羁绊混音增益" },
        { name: "国风", hint: "四级绘卷 / 十一级" },
        { name: "海之歌", hint: "乐器落位共鸣" },
      ],
    },
    {
      group: "构筑流派",
      items: [
        { name: "花式射手", hint: "弹射清场" },
        { name: "编舞师", hint: "阿狸 / 拉露恩体系" },
        { name: "地狱火", hint: "高爆发节奏" },
        { name: "高费九五", hint: "后期混音上限" },
        { name: "随心混音", hint: "顺牌灵活拼多多" },
      ],
    },
  ],

  // 心境气象：关照对局时的自我状态，而非冰冷的电竞评分
  moods: [
    {
      id: "clear",
      label: "澄明 · 从容",
      short: "澄明",
      desc: "思路清楚，顺势而为，进退有据",
      tone: "sage",
      positive: true,
    },
    {
      id: "flow",
      label: "尽兴 · 沉浸",
      short: "尽兴",
      desc: "听曲赏局，享受混音与博弈之趣",
      tone: "amber",
      positive: true,
    },
    {
      id: "explore",
      label: "求索 · 试阵",
      short: "求索",
      desc: "摸索新季机制与隐藏解锁，不计一时名次",
      tone: "slate",
      positive: true,
    },
    {
      id: "wavering",
      label: "微澜 · 犹疑",
      short: "微澜",
      desc: "方向摇摆或搜牌略急，节奏偶有凌乱",
      tone: "ochre",
      positive: false,
    },
    {
      id: "fatigued",
      label: "倦怠 · 勉强",
      short: "倦怠",
      desc: "神思疲乏仍惯性开局，宜阖枰小憩",
      tone: "terracotta",
      positive: false,
    },
  ],

  // S19 舞台印记（选填，一键点选，省去长篇打字）
  stageTags: [
    { label: "解锁隐藏弈子", type: "highlight" },
    { label: "达成棱彩任务", type: "highlight" },
    { label: "A/B面灵动切换", type: "highlight" },
    { label: "绘卷节奏顺畅", type: "highlight" },
    { label: "灵机变阵", type: "highlight" },
    { label: "站位奏效", type: "highlight" },
    { label: "三星高光", type: "highlight" },
    { label: "同行拥挤", type: "reflect" },
    { label: "搜牌执念", type: "reflect" },
    { label: "过渡失血", type: "reflect" },
    { label: "强玩硬凑", type: "reflect" },
  ],

  modes: ["排位", "匹配", "双人作战", "娱乐模式"],

  majorTiers: [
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
  ],

  subTiers: ["IV", "III", "II", "I"],

  // 根据顺位智能估算单局时长（分钟），减少手动输入负担
  durationByPlacement: {
    1: 38,
    2: 36,
    3: 34,
    4: 32,
    5: 29,
    6: 27,
    7: 24,
    8: 21,
  },

  // 四时划分
  getTimePeriod(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    const h = isNaN(d.getTime()) ? 20 : d.getHours();
    if (h >= 5 && h < 12) return { id: "morning", label: "晨光", range: "05:00–12:00" };
    if (h >= 12 && h < 18) return { id: "afternoon", label: "午后", range: "12:00–18:00" };
    if (h >= 18 && h < 23) return { id: "evening", label: "灯下", range: "18:00–23:00" };
    return { id: "latenight", label: "夜深", range: "23:00–05:00" };
  },

  // 非侵入式示例预览数据（不写入磁盘，仅用于初次打开时直观感受观澜视图，随时一键隐去）
  sampleEntries: [
    {
      id: "demo-1",
      playedAt: "2026-12-03T10:15",
      placement: 3,
      lineup: "K/DA",
      secondaryTrait: "编舞师",
      mood: "explore",
      durationMinutes: 34,
      mode: "排位",
      tierSnapshot: "黄金 I",
      lpDelta: 24,
      tags: ["解锁隐藏弈子"],
      note: "S19 首局初探，K/DA 按总星级解锁新曲的混音转场很惊艳，二星阿狸稳住血量。",
    },
    {
      id: "demo-2",
      playedAt: "2026-12-03T11:02",
      placement: 1,
      lineup: "爵士乐",
      secondaryTrait: "高费九五",
      mood: "flow",
      durationMinutes: 39,
      mode: "排位",
      tierSnapshot: "铂金 IV",
      lpDelta: 56,
      tags: ["灵机变阵", "解锁隐藏弈子"],
      note: "前期顺牌开出五羁绊爵士过渡，八级自然转入高费混音，全场弦乐与铜管层次极佳。",
    },
    {
      id: "demo-3",
      playedAt: "2026-12-03T14:20",
      placement: 6,
      lineup: "五杀乐队",
      secondaryTrait: "",
      mood: "wavering",
      durationMinutes: 27,
      mode: "排位",
      tierSnapshot: "铂金 IV",
      lpDelta: -18,
      tags: ["同行拥挤", "搜牌执念"],
      note: "两家同行撞车时仍执意在七级深搜，莫德凯撒解锁节奏偏慢，下次当及时转曲。",
    },
    {
      id: "demo-4",
      playedAt: "2026-12-03T15:05",
      placement: 2,
      lineup: "真实伤害",
      secondaryTrait: "花式射手",
      mood: "clear",
      durationMinutes: 36,
      mode: "排位",
      tierSnapshot: "铂金 IV",
      lpDelta: 38,
      tags: ["A/B面灵动切换", "站位奏效"],
      note: "三阶段切 B 面精致连败收菜，四阶段转 A 面锁血北伐，收放有度的一局。",
    },
    {
      id: "demo-5",
      playedAt: "2026-12-03T19:40",
      placement: 2,
      lineup: "古典乐",
      secondaryTrait: "爵士乐",
      mood: "clear",
      durationMinutes: 35,
      mode: "排位",
      tierSnapshot: "铂金 III",
      lpDelta: 36,
      tags: ["站位奏效"],
      note: "晚饭后神清气爽，古典烬慢热叠加伤害，前排扎实便足以静待终章。",
    },
    {
      id: "demo-6",
      playedAt: "2026-12-03T20:30",
      placement: 1,
      lineup: "国风",
      secondaryTrait: "高费九五",
      mood: "flow",
      durationMinutes: 41,
      mode: "排位",
      tierSnapshot: "铂金 II",
      lpDelta: 52,
      tags: ["绘卷节奏顺畅", "达成棱彩任务"],
      note: "四级选到成长绘卷一路连胜，大成后丝竹声起，今日最尽兴的一局。",
    },
    {
      id: "demo-7",
      playedAt: "2026-12-03T23:45",
      placement: 7,
      lineup: "心之钢",
      secondaryTrait: "",
      mood: "fatigued",
      durationMinutes: 23,
      mode: "排位",
      tierSnapshot: "铂金 II",
      lpDelta: -32,
      tags: ["过渡失血", "强玩硬凑"],
      note: "近子夜已有些困倦仍多开了一局，操作明显迟缓。谨记：尽兴即止，不熬夜恋战。",
    },
  ],
};
