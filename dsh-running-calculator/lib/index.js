import {analysisTools} from "./analysis.js";
// @module dsh-running-calculator
// 跑步数据计算工具（DeepSeek Harness 插件）
//
// 本插件完全自包含（零外部依赖），通过 ctx.tools.register() 注册八个工具（下列为基础五项，另有对账、日历、比赛卡）：
//   1. running_vdot          —— VDOT 计算 + 训练配速 + 速度标记 + 比赛时间预测（Jack Daniels 模型）
//   2. running_racepace      —— 跑力指数 + 各距离比赛配速预测（本地 VDOT 模型，与设备口径分开）
//   3. running_hr_zones      —— 心率区间（%最大心率 或 %储备心率 Karvonen）
//   4. running_pace_convert  —— 配速转换（min/km ↔ min/mile ↔ km/h ↔ mph ↔ m/s）
//
// 所有计算均采用广泛使用的 Jack Daniels《跑步方程式》公式，结果四舍五入到可读精度。

const name = "dsh-running-calculator";
const inject = ["tools"];

// ---------------------------------------------------------------------------
// 基础工具函数
// ---------------------------------------------------------------------------

/** 把时间字符串（"ss"、"mm:ss"、"hh:mm:ss"）或数字（秒）解析为秒。 */
function parseTime(input, label = "time") {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) throw new Error(`${label} 必须是正数（秒）`);
    return input;
  }
  if (typeof input === "string") {
    const s = input.trim().replaceAll("：", ":");
    if (!/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(s) || !/[1-9]/.test(s)) throw new Error(label+" 应为正用时，如 40:00");
    if (/^\d+(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`${label} 必须是正数（秒）`);
      return n;
    }
    const parts = s.split(":").map((p) => p.trim());
    if (parts.length === 2) {
      const m = Number(parts[0]);
      const sec = Number(parts[1]);
      if (!Number.isFinite(m) || !Number.isFinite(sec) || m < 0 || sec < 0 || sec >= 60)
        throw new Error(`${label} 格式应为 "mm:ss"`);
      return m * 60 + sec;
    }
    if (parts.length === 3) {
      const h = Number(parts[0]);
      const m = Number(parts[1]);
      const sec = Number(parts[2]);
      if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(sec) || h < 0 || m < 0 || sec < 0 || m >= 60 || sec >= 60)
        throw new Error(`${label} 格式应为 "hh:mm:ss"`);
      return h * 3600 + m * 60 + sec;
    }
    throw new Error(`${label} 格式应为 "ss"、"mm:ss" 或 "hh:mm:ss"`);
  }
  throw new Error(`${label} 必须是字符串或数字（秒）`);
}

/** 把秒格式化为 "m:ss" 或 "h:mm:ss"。 */
function formatTime(sec) {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = Math.floor(s % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

/** 把每公里秒数格式化为配速字符串 "m:ss"（无单位，由调用方附加）。 */
function formatPace(secPerKm) {
  return formatTime(secPerKm);
}

/** 数字四舍五入到指定小数位。 */
function round(n, digits = 2) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

// ---------------------------------------------------------------------------
// Jack Daniels VDOT 模型
// ---------------------------------------------------------------------------

const METERS_PER_MILE = 1609.344;

/** 速度（m/min）→ 摄氧量 VO2（ml/kg/min）。 */
function vo2FromVelocity(v) {
  return -4.6 + 0.182258 * v + 0.000104 * v * v;
}

/** 持续时间（分钟）→ 可维持的 %VO2max。 */
function percentMaxFromTime(tMin) {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin);
}

/** VO2 → 速度（m/min），解二次方程 0.000104·v² + 0.182258·v − (4.6 + VO2) = 0。 */
function velocityFromVo2(vo2) {
  const a = 0.000104;
  const b = 0.182258;
  const c = -(4.6 + vo2);
  const v = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return v;
}

/** 比赛成绩（距离 m + 时间 s）→ VDOT。 */
function vdotFromPerformance(distanceMeters, timeSeconds) {
  const tMin = timeSeconds / 60;
  const v = distanceMeters / tMin;
  return vo2FromVelocity(v) / percentMaxFromTime(tMin);
}

/** 速度（m/min）→ 每公里秒数。 */
function secPerKmFromVelocity(v) {
  return 60000 / v;
}

/** 速度（m/min）→ 每英里秒数。 */
function secPerMileFromVelocity(v) {
  return (METERS_PER_MILE * 60) / v;
}

/** 速度（m/min）→ km/h。 */
function kmhFromVelocity(v) {
  return v * 0.06;
}

/** VDOT + 距离（m）→ 预测时间（秒），二分法求解。 */
function timeForDistance(vdot, distanceMeters) {
  let lo = 20; // 秒
  let hi = 48 * 3600;
  for (let i = 0; i < 90; i++) {
    const mid = (lo + hi) / 2;
    const tMin = mid / 60;
    const v = distanceMeters / tMin;
    const vd = vo2FromVelocity(v) / percentMaxFromTime(tMin);
    if (vd < vdot) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** 训练强度区间（%VO2max）。R（重复跑）取约 105%，为经验近似值。 */
const TRAINING_ZONES = [
  { zone: "E", name: "轻松跑 Easy", lo: 59, hi: 74 },
  { zone: "M", name: "马拉松配速 Marathon", lo: 75, hi: 84 },
  { zone: "T", name: "乳酸阈值 Threshold", lo: 83, hi: 88 },
  { zone: "I", name: "间歇 Interval", lo: 95, hi: 100 },
  { zone: "R", name: "重复跑 Repetition", lo: 105, hi: 105 },
];

/** 标准比赛距离。 */
const RACE_DISTANCES = [
  { label: "400m", meters: 400 },
  { label: "800m", meters: 800 },
  { label: "1500m", meters: 1500 },
  { label: "1英里", meters: METERS_PER_MILE },
  { label: "3K", meters: 3000 },
  { label: "5K", meters: 5000 },
  { label: "10K", meters: 10000 },
  { label: "15K", meters: 15000 },
  { label: "半程马拉松", meters: 21097.5 },
  { label: "马拉松", meters: 42195 },
];

/**
 * 本地比赛预测距离集。
 * 保留原有 predictedTimes 键名。
 * km1 / km3 / km5 / km10 / halfMarathon / marathon（秒）。
 */
const PREDICTION_DISTANCES = [
  { key: "km1", label: "1K", meters: 1000 },
  { key: "km3", label: "3K", meters: 3000 },
  { key: "km5", label: "5K", meters: 5000 },
  { key: "km10", label: "10K", meters: 10000 },
  { key: "halfMarathon", label: "半马", meters: 21097.5 },
  { key: "marathon", label: "全马", meters: 42195 },
];

/** 给定 VDOT 与强度百分比 → 每公里秒数。 */
function secPerKmAtIntensity(vdot, pct) {
  const vo2 = vdot * (pct / 100);
  return secPerKmFromVelocity(velocityFromVo2(vo2));
}

// ---------------------------------------------------------------------------
// 心率区间
// ---------------------------------------------------------------------------

/** 五区间模型（% 最大心率，也用于 Karvonen %储备心率）。 */
const HR_ZONES = [
  { zone: 1, name: "恢复 / 轻松 Zone 1", lo: 50, hi: 60 },
  { zone: 2, name: "有氧耐力 Zone 2", lo: 60, hi: 70 },
  { zone: 3, name: "节奏跑 Zone 3", lo: 70, hi: 80 },
  { zone: 4, name: "乳酸阈值 Zone 4", lo: 80, hi: 90 },
  { zone: 5, name: "无氧 / VO2max Zone 5", lo: 90, hi: 100 },
];

// ---------------------------------------------------------------------------
// JSON Schema（已编译的受支持子集：type/properties/required/additionalProperties/items/enum/const + description）
// ---------------------------------------------------------------------------

/** 构造一个字符串属性节点。 */
function str(description, opts = {}) {
  const node = { type: "string", description };
  if (opts.enum) node.enum = opts.enum;
  return node;
}

/** 构造一个数字属性节点。 */
function num(description) {
  return { type: "number", description };
}

/** 构造一个整数属性节点。 */
function int(description) {
  return { type: "integer", description };
}

// --- running_vdot 参数 schema ---
const vdotParameters = {
  type: "object",
  properties: {
    vdot: num("已知的 VDOT 值（约 30–85）。提供后优先使用，无需再给比赛成绩。"),
    raceDistance: num("最近一次比赛的距离（米）。例如 5K=5000、10K=10000、半马=21097.5、全马=42195。"),
    raceTime: str("对应的比赛用时，格式 \"mm:ss\" 或 \"hh:mm:ss\"，也可直接给秒数。"),
  },
  required: [],
  additionalProperties: false,
};

// --- running_vdot 输出 schema ---
const vdotOutputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    vdot: num("VDOT 值（有效摄氧量当量）"),
    trainingPaces: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          zone: str("区间代号（E/M/T/I/R）"),
          name: str("区间中文名"),
          intensity: str("强度区间（%VO2max）"),
          paceMinPerKm: str("配速区间，单位 分:秒/公里"),
          paceMinPerMile: str("配速区间，单位 分:秒/英里"),
          speedKmh: str("速度区间，单位 公里/小时"),
        },
        required: ["zone", "name", "intensity", "paceMinPerKm", "paceMinPerMile", "speedKmh"],
      },
    },
    speedMarkers: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          zone: str("区间代号（E/M/T/I/R）"),
          name: str("区间中文名"),
          paceMinPerKm: str("代表配速，单位 分:秒/公里"),
          speedKmh: num("代表速度，单位 公里/小时"),
        },
        required: ["zone", "name", "paceMinPerKm", "speedKmh"],
      },
    },
    racePredictions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          distance: str("比赛距离标签"),
          meters: num("比赛距离（米）"),
          time: str("预测用时"),
          paceMinPerKm: str("平均配速，单位 分:秒/公里"),
          paceMinPerMile: str("平均配速，单位 分:秒/英里"),
        },
        required: ["distance", "meters", "time", "paceMinPerKm", "paceMinPerMile"],
      },
    },
  },
  required: ["vdot", "trainingPaces", "speedMarkers", "racePredictions"],
};

// --- running_hr_zones 参数 schema ---
const hrParameters = {
  type: "object",
  properties: {
    maxHr: int("最大心率（次/分）。例如 220 − 年龄，或实测值。"),
    restingHr: int("静息心率（次/分）。给出后默认按储备心率（Karvonen）计算。"),
    method: str("计算方法：hrr=储备心率（Karvonen，需静息心率），max=最大心率百分比。", {
      enum: ["hrr", "max"],
    }),
  },
  required: ["maxHr"],
  additionalProperties: false,
};

// --- running_hr_zones 输出 schema ---
const hrOutputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    method: str("使用的计算方法"),
    maxHr: int("最大心率"),
    restingHr: int("静息心率（max 法为 0）"),
    zones: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          zone: int("区间编号（1–5）"),
          name: str("区间名称"),
          percentRange: str("强度区间（%最大心率 或 %储备心率）"),
          hrLow: int("心率下限（次/分）"),
          hrHigh: int("心率上限（次/分）"),
        },
        required: ["zone", "name", "percentRange", "hrLow", "hrHigh"],
      },
    },
  },
  required: ["method", "maxHr", "restingHr", "zones"],
};

// --- running_pace_convert 参数 schema ---
const paceParameters = {
  type: "object",
  properties: {
    pace: str("配速，格式 \"mm:ss\" 或 \"ss\"（每公里/英里用时）。"),
    paceUnit: str("配速单位。", { enum: ["min/km", "min/mile"] }),
    speedMph: num("英里/小时"),
    speedMs: num("米/秒"),
    speedKmh: num("速度（公里/小时）。"),
    distance: num("跑步距离（米）。"),
    time: str("跑步用时，格式 \"mm:ss\"、\"hh:mm:ss\" 或秒数。"),
  },
  required: [],
  additionalProperties: false,
};

// --- running_pace_convert 输出 schema ---
const paceOutputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    paceMinPerKm: str("配速，单位 分:秒/公里"),
    paceMinPerMile: str("配速，单位 分:秒/英里"),
    speedKmh: num("速度，单位 公里/小时"),
    speedMph: num("速度，单位 英里/小时"),
    speedMs: num("速度，单位 米/秒"),
    paceSecondsPerKm: num("每公里秒数"),
    paceSecondsPerMile: num("每英里秒数"),
  },
  required: ["paceMinPerKm", "paceMinPerMile", "speedKmh", "speedMph", "speedMs", "paceSecondsPerKm", "paceSecondsPerMile"],
};

// --- running_racepace 参数 schema ---
const racepaceParameters = {
  type: "object",
  properties: {
    vdot: num("已知的 VDOT 值（跑力开放等价，约 30–85）。提供后优先使用。"),
    raceDistance: num("最近一次比赛的距离（米）。例如 5K=5000、10K=10000、半马=21097.5、全马=42195。"),
    raceTime: str("对应的比赛用时，格式 \"mm:ss\" 或 \"hh:mm:ss\"，也可直接给秒数。"),
  },
  required: [],
  additionalProperties: false,
};

// --- running_racepace 输出 schema ---
const racepaceOutputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    runningAbility: num("本地 VDOT 估算值"),
    predictedTimes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          distance: str("比赛距离标签"),
          meters: num("比赛距离（米）"),
          time: str("预测用时"),
          paceMinPerKm: str("比赛配速，单位 分:秒/公里"),
          paceMinPerMile: str("比赛配速，单位 分:秒/英里"),
        },
        required: ["distance", "meters", "time", "paceMinPerKm", "paceMinPerMile"],
      },
    },
    note: str("预测口径与数据来源"),
  },
  required: ["runningAbility", "predictedTimes", "note"],
};

// ---------------------------------------------------------------------------
// 业务计算
// ---------------------------------------------------------------------------

/** 由每公里秒数计算全部配速/速度表示。 */
function buildPaceResult(secPerKm) {
  const secPerMile = secPerKm * (METERS_PER_MILE / 1000);
  const speedKmh = 3600 / secPerKm;
  return {
    paceMinPerKm: formatPace(secPerKm),
    paceMinPerMile: formatPace(secPerMile),
    speedKmh: round(speedKmh, 2),
    speedMph: round(speedKmh / 1.609344, 2),
    speedMs: round(speedKmh / 3.6, 2),
    paceSecondsPerKm: round(secPerKm, 1),
    paceSecondsPerMile: round(secPerMile, 1),
  };
}

/** 计算 VDOT 主结果（训练配速 + 速度标记 + 比赛预测）。 */
function computeVdot(vdot) {
  const trainingPaces = TRAINING_ZONES.map((z) => {
    const fast = secPerKmAtIntensity(vdot, z.hi); // 上限百分比 = 更快
    const slow = secPerKmAtIntensity(vdot, z.lo); // 下限百分比 = 更慢
    const fastMile = secPerMileFromVelocity(velocityFromVo2(vdot * (z.hi / 100)));
    const slowMile = secPerMileFromVelocity(velocityFromVo2(vdot * (z.lo / 100)));
    const single = z.lo === z.hi;
    const paceKm = single
      ? formatPace(fast)
      : `${formatPace(fast)} - ${formatPace(slow)}`;
    const paceMile = single
      ? formatPace(fastMile)
      : `${formatPace(fastMile)} - ${formatPace(slowMile)}`;
    const speedKmh = single
      ? `${round(kmhFromVelocity(velocityFromVo2(vdot * (z.hi / 100))), 1)}`
      : `${round(kmhFromVelocity(velocityFromVo2(vdot * (z.hi / 100))), 1)} - ${round(kmhFromVelocity(velocityFromVo2(vdot * (z.lo / 100))), 1)}`;
    return {
      zone: z.zone,
      name: z.name,
      intensity: single ? `≈${z.lo}% VO2max` : `${z.lo}%–${z.hi}% VO2max`,
      paceMinPerKm: paceKm,
      paceMinPerMile: paceMile,
      speedKmh,
    };
  });

  const speedMarkers = TRAINING_ZONES.map((z) => {
    const pct = z.lo === z.hi ? z.hi : (z.lo + z.hi) / 2;
    const v = velocityFromVo2(vdot * (pct / 100));
    return {
      zone: z.zone,
      name: z.name,
      paceMinPerKm: formatPace(secPerKmFromVelocity(v)),
      speedKmh: round(kmhFromVelocity(v), 1),
    };
  });

  const racePredictions = RACE_DISTANCES.map((d) => {
    const t = timeForDistance(vdot, d.meters);
    const v = d.meters / (t / 60);
    return {
      distance: d.label,
      meters: d.meters,
      time: formatTime(t),
      paceMinPerKm: formatPace(secPerKmFromVelocity(v)),
      paceMinPerMile: formatPace(secPerMileFromVelocity(v)),
    };
  });

  return { vdot: round(vdot, 1), trainingPaces, speedMarkers, racePredictions };
}

/** 计算心率区间。 */
function computeHrZones(maxHr, restingHr, method) {
  const useHrr = method === "hrr" && typeof restingHr === "number";
  const hrReserve = useHrr ? maxHr - restingHr : 0;
  const zones = HR_ZONES.map((z) => {
    const lo = useHrr
      ? Math.round(restingHr + (z.lo / 100) * hrReserve)
      : Math.round((z.lo / 100) * maxHr);
    const hi = useHrr
      ? Math.round(restingHr + (z.hi / 100) * hrReserve)
      : Math.round((z.hi / 100) * maxHr);
    return {
      zone: z.zone,
      name: z.name,
      percentRange: `${z.lo}–${z.hi}%`,
      hrLow: lo,
      hrHigh: z.zone === 5 ? hi : hi - 1,
    };
  });
  return {
    method: useHrr ? "hrr" : "max",
    maxHr: Math.round(maxHr),
    restingHr: useHrr ? Math.round(restingHr) : 0,
    zones,
  };
}

/** 用 VDOT 估算常见距离的成绩与配速。 */
function computeRacepace(vdot) {
  const predictedTimes = PREDICTION_DISTANCES.map((d) => {
    const t = timeForDistance(vdot, d.meters);
    const v = d.meters / (t / 60);
    return {
      distance: d.label,
      meters: d.meters,
      time: formatTime(t),
      paceMinPerKm: formatPace(secPerKmFromVelocity(v)),
      paceMinPerMile: formatPace(secPerMileFromVelocity(v)),
    };
  });
  return {
    runningAbility: round(vdot, 1),
    predictedTimes,
    note: "runningAbility 为本地 VDOT 估算，设备跑力与预测请按来源单独列示。",
  };
}

// ---------------------------------------------------------------------------
// 渲染辅助
// ---------------------------------------------------------------------------

function renderVdot(args, value) {
  const lines = [];
  lines.push(`VDOT ≈ ${value.vdot}`);
  lines.push("");
  lines.push("训练配速（配速区间为 分:秒/公里，速度区间为 km/h）：");
  for (const p of value.trainingPaces) {
    lines.push(`- ${p.zone} ${p.name}（${p.intensity}）：${p.paceMinPerKm}/km（${p.paceMinPerMile}/mi），${p.speedKmh} km/h`);
  }
  lines.push("");
  lines.push("速度标记（各区间代表速度）：");
  for (const m of value.speedMarkers) {
    lines.push(`- ${m.zone} ${m.name}：${m.paceMinPerKm}/km ≈ ${m.speedKmh} km/h`);
  }
  lines.push("");
  lines.push("比赛时间预测：");
  for (const r of value.racePredictions) {
    lines.push(`- ${r.distance}：${r.time}（${r.paceMinPerKm}/km）`);
  }
  return [{ type: "text", text: lines.join("\n") }];
}

function renderHr(args, value) {
  const lines = [];
  const methodName = value.method === "hrr" ? "储备心率 Karvonen" : "最大心率百分比";
  lines.push(`心率区间（${methodName}，最大心率 ${value.maxHr}${value.method === "hrr" ? `，静息心率 ${value.restingHr}` : ""}）：`);
  for (const z of value.zones) {
    lines.push(`- Zone ${z.zone} ${z.name}（${z.percentRange}）：${z.hrLow}–${z.hrHigh} 次/分`);
  }
  return [{ type: "text", text: lines.join("\n") }];
}

function renderPace(args, value) {
  const lines = [];
  lines.push(`配速 ${value.paceMinPerKm}/km = ${value.paceMinPerMile}/mi`);
  lines.push(`速度 ${value.speedKmh} km/h = ${value.speedMph} mph = ${value.speedMs} m/s`);
  lines.push(`每公里 ${value.paceSecondsPerKm} 秒，每英里 ${value.paceSecondsPerMile} 秒`);
  return [{ type: "text", text: lines.join("\n") }];
}

function renderRacepace(args, value) {
  const lines = [];
  lines.push(`跑力指数（VDOT 等价）≈ ${value.runningAbility}`);
  lines.push("");
  lines.push("各距离比赛配速预测（VDOT 模型估算，跨距离存在误差）：");
  for (const r of value.predictedTimes) {
    lines.push(`- ${r.distance}：${r.time}（${r.paceMinPerKm}/km，${r.paceMinPerMile}/mi）`);
  }
  lines.push("");
  lines.push(`注：${value.note}`);
  return [{ type: "text", text: lines.join("\n") }];
}

// ---------------------------------------------------------------------------
// 工具定义（手工构造，等价于 defineTool 的编译产物）
// ---------------------------------------------------------------------------

const runningVdotTool = {
  name: "running_vdot",
  description:
    "计算 VDOT（Jack Daniels 有效摄氧量），并给出训练配速、速度标记和各距离比赛时间预测。输入最近一次比赛的距离+用时，或直接给已知 VDOT。",
  parameters: vdotParameters,
  output: {
    schema: vdotOutputSchema,
    render: renderVdot,
  },
  execute(args) {
    if (args.vdot !== undefined && (args.raceTime !== undefined || args.raceDistance !== undefined)) throw new Error("请选择 VDOT 或比赛成绩其一");
    let vdot;
    if (typeof args.vdot === "number" && Number.isFinite(args.vdot)) {
      vdot = args.vdot;
    } else if (typeof args.raceDistance === "number" && args.raceTime !== undefined) {
      const meters = args.raceDistance;
      const seconds = parseTime(args.raceTime, "raceTime");
      if (!(meters > 0)) throw new Error("raceDistance 必须是正数（米）");
      vdot = vdotFromPerformance(meters, seconds);
    } else {
      throw new Error("请提供 vdot，或同时提供 raceDistance 与 raceTime");
    }
    if (!(vdot > 0) || vdot > 120) throw new Error(`VDOT 取值不合理：${vdot}（合理范围约 25–90）`);
    return computeVdot(vdot);
  },
  presentCall: (args) => ({
    card: "generic",
    title: "VDOT 跑步计算",
    kind: "other",
    rawInput: args,
  }),
};

const runningHrZonesTool = {
  name: "running_hr_zones",
  description:
    "计算五区间心率区间。可选用最大心率百分比法，或给出静息心率后按储备心率（Karvonen）法计算。",
  parameters: hrParameters,
  output: {
    schema: hrOutputSchema,
    render: renderHr,
  },
  execute(args) {
    const maxHr = args.maxHr;
    if (!Number.isInteger(maxHr) || maxHr < 10 || maxHr > 240)
      throw new Error("maxHr 必须是 10–240 之间的整数");
    let restingHr;
    if (typeof args.restingHr === "number") {
      if (!Number.isInteger(args.restingHr) || args.restingHr <= 0 || args.restingHr >= maxHr)
        throw new Error("restingHr 必须是正整数且小于 maxHr");
      restingHr = args.restingHr;
    }
    let method = args.method;
    if (method === undefined) method = restingHr !== undefined ? "hrr" : "max";
    if (method !== "hrr" && method !== "max") throw new Error("method 必须是 hrr 或 max");
    if (method === "hrr" && restingHr === undefined)
      throw new Error("hrr 法需要 restingHr");
    if(method==="hrr" && maxHr-restingHr<10) throw new Error("储备心率不足以分五区，请核对数值");
    return computeHrZones(maxHr, restingHr, method);
  },
  presentCall: (args) => ({
    card: "generic",
    title: "心率区间计算",
    kind: "other",
    rawInput: args,
  }),
};

const runningPaceConvertTool = {
  name: "running_pace_convert",
  description:
    "配速与速度互转：min/km ↔ min/mile ↔ km/h ↔ mph ↔ m/s。可输入配速、速度，或距离+用时。",
  parameters: paceParameters,
  output: {
    schema: paceOutputSchema,
    render: renderPace,
  },
  execute(args) {

    const modes = [args.pace !== undefined || args.paceUnit !== undefined, args.distance !== undefined || args.time !== undefined, ...["speedKmh","speedMph","speedMs"].map(k=>args[k]!==undefined)];
    if (modes.filter(Boolean).length !== 1) throw new Error("请选择一种输入方式：配速、速度或距离加时间");
    if (args.speedMph !== undefined) args = {...args, speedKmh:args.speedMph*1.609344};
    if (args.speedMs !== undefined) args = {...args, speedKmh:args.speedMs*3.6};
    let secPerKm;
    if (args.pace !== undefined && args.paceUnit !== undefined) {
      const secPerUnit = parseTime(args.pace, "pace");
      if (args.paceUnit === "min/km") secPerKm = secPerUnit;
      else if (args.paceUnit === "min/mile") secPerKm = secPerUnit / (METERS_PER_MILE / 1000);
      else throw new Error("paceUnit 必须是 min/km 或 min/mile");
    } else if (typeof args.speedKmh === "number") {
      if (!(args.speedKmh > 0)) throw new Error("speedKmh 必须是正数");
      secPerKm = 3600 / args.speedKmh;
    } else if (typeof args.distance === "number" && args.time !== undefined) {
      if (!(args.distance > 0)) throw new Error("distance 必须是正数（米）");
      const seconds = parseTime(args.time, "time");
      secPerKm = seconds / (args.distance / 1000);
    } else {
      throw new Error("请提供 pace+paceUnit、speedKmh，或 distance+time 三者之一");
    }
    if (!(secPerKm >= 1) || secPerKm > 3600)
      throw new Error(`配速不合理：${formatPace(secPerKm)}/km`);
    return buildPaceResult(secPerKm);
  },
  presentCall: (args) => ({
    card: "generic",
    title: "配速转换",
    kind: "other",
    rawInput: args,
  }),
};

const runningRacepaceTool = {
  name: "running_racepace",
  description:
    "用 VDOT 估算 1K/3K/5K/10K/半马/全马成绩与比赛配速。",
  parameters: racepaceParameters,
  output: {
    schema: racepaceOutputSchema,
    render: renderRacepace,
  },
  execute(args) {
    if (args.vdot !== undefined && (args.raceTime !== undefined || args.raceDistance !== undefined)) throw new Error("请选择 VDOT 或比赛成绩其一");
    let vdot;
    if (typeof args.vdot === "number" && Number.isFinite(args.vdot)) {
      vdot = args.vdot;
    } else if (typeof args.raceDistance === "number" && args.raceTime !== undefined) {
      const meters = args.raceDistance;
      const seconds = parseTime(args.raceTime, "raceTime");
      if (!(meters > 0)) throw new Error("raceDistance 必须是正数（米）");
      vdot = vdotFromPerformance(meters, seconds);
    } else {
      throw new Error("请提供 vdot，或同时提供 raceDistance 与 raceTime");
    }
    if (!(vdot > 0) || vdot > 120) throw new Error(`跑力取值不合理：${vdot}（VDOT 合理范围约 25–90）`);
    return computeRacepace(vdot);
  },
  presentCall: (args) => ({
    card: "generic",
    title: "跑力 / 比赛配速（RacePace）",
    kind: "other",
    rawInput: args,
  }),
};

// ---------------------------------------------------------------------------
// 插件入口
// ---------------------------------------------------------------------------


const splitFields = {meters:num("累计距离（米）"), segment:str("本段时间"), elapsed:str("累计时间")};
const splitTool = {
  name:"running_splits",
  description:"按目标完赛用时或每公里配速计算等速分段和累计过点时间，支持400米圈、5公里分段与不足整段的终点。",
  parameters:{type:"object",properties:{distance:num("总距离米，如半马21097.5"),splitMeters:num("每段米数，默认1000"),time:str("目标用时 h:mm:ss 或 mm:ss"),pace:str("每公里配速 m:ss")},required:["distance"],additionalProperties:false},
  output:{
    schema:{type:"object",properties:{pace:str("每公里配速"),total:str("完赛用时"),splits:{type:"array",items:{type:"object",properties:splitFields,required:Object.keys(splitFields),additionalProperties:false}}},required:["pace","total","splits"],additionalProperties:false},
    render(_,v){return [{type:"text",text:["均速 "+v.pace+"/km，完赛 "+v.total,"累计米数 | 本段 | 累计",...v.splits.map(r=>[r.meters,r.segment,r.elapsed].join(" | "))].join("\n")}]}
  },
  execute({distance,splitMeters=1000,time,pace}){
    if(!Number.isFinite(distance)||!Number.isFinite(splitMeters)||distance<=0||splitMeters<=0||distance>200000||distance/splitMeters>200) throw new Error("距离与分段须为正，最多200公里、200段");
    if((time===undefined)===(pace===undefined)) throw new Error("time 和 pace 请选择其一");
    const total=time===undefined?parseTime(pace)*distance/1000:parseTime(time);
    const perKm=total*1000/distance;
    if(!(perKm>=1 && perKm<=3600) || total<1) throw new Error("请核对米数和用时");
    const splits=[];
    let prev=0;
    for(let i=1;i<=Math.ceil(distance/splitMeters);i++){
      const meters=Math.min(i*splitMeters,distance), end=Math.round(total*(meters/distance));
      splits.push({meters,segment:formatTime(end-prev),elapsed:formatTime(end)});
      prev=end;
    }
    return {pace:formatPace(perKm),total:formatTime(total),splits};
  }
};
function apply(ctx) {
  for(const item of analysisTools) ctx.tools.register(item);
  ctx.tools.register(splitTool);
  ctx.tools.register(runningVdotTool);
  ctx.tools.register(runningRacepaceTool);
  ctx.tools.register(runningHrZonesTool);
  ctx.tools.register(runningPaceConvertTool);
}

export { apply, inject, name };
