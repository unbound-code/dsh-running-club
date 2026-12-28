import {route,allowed} from './phase.js';
import { athleteTools } from "./athlete.js";
// @module dsh-running-coach
// 跑步训练科学知识库工具（DeepSeek Harness 插件）
//
// 本插件完全自包含（零外部依赖），也不做任何网络请求：它只负责对本地知识库做
// 确定性检索与结构化累积。联网检索由模型使用宿主自带的 web_search / web_fetch 完成，
// 再用 running_kb_add 把核实过的结论落库（带来源与日期）。这样"随关键词更新"的
// 写入路径可控、可审计，且不依赖任何搜索 API 密钥。
//
// 注册以下五个知识库工具，另由 athlete.js 注册六个档案工具：
//   1. running_kb_index   —— 知识库总览：主题、文件、最近复审日期、更新条目数
//   2. running_kb_search  —— 关键词检索（CJK 二元切分 + IDF 加权），返回片段与来源标注
//   3. running_kb_read    —— 读取某个知识库文件（可按小节读取）
//   4. running_kb_stale   —— 列出超过时效阈值、需要联网复审的主题
//   5. running_kb_add     —— 把联网核实过的结论写入 kb/updates/，并更新主题复审日期
//
// 所有路径访问都被限制在 kbRoot 目录内；kbRoot 可用插件 config.kbRoot 覆盖。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSkillProvider } from "./skill-provider.js";

const name = "dsh-running-coach";
// 只声明 tools 为必需依赖：skills 是可选服务（用 ctx.inject 做作用域注入），
// 这样在没有技能服务的 profile 里插件依然能提供检索工具。
const inject = ["tools"];

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(HERE, "..");

const EVIDENCE_LEVELS = [
  "专家共识",
  "教材框架",
  "教练经验",
  "强证据",
  "中等证据",
  "争议/弱证据",
  "未核实",
];

const VOLATILITY_DEFAULT_DAYS = { high: 90, medium: 180, low: 365 };
const MAX_SNIPPET = 460;

// ---------------------------------------------------------------------------
// 路径与基础工具
// ---------------------------------------------------------------------------

/** 解析知识库根目录：config.kbRoot > 环境变量 > 包内 kb/ > 工作区约定路径。 */
function resolveKbRoot(config) {
  const candidates = [];
  if (config && typeof config.kbRoot === "string" && config.kbRoot.trim() !== "") {
    candidates.push(config.kbRoot.trim());
  }
  if (process.env.DSH_RUNNING_KB_ROOT) candidates.push(process.env.DSH_RUNNING_KB_ROOT);
  candidates.push(path.join(PACKAGE_ROOT, "kb"));
  candidates.push(path.join(process.cwd(), "dsh-running-coach", "kb"));
  for (const candidate of candidates) {
    const absolute = path.resolve(candidate);
    if (fs.existsSync(absolute) && fs.statSync(absolute).isDirectory()) return absolute;
  }
  return path.resolve(candidates[candidates.length - 1]);
}

/** 把用户给的相对路径解析到 kbRoot 内，越界即抛错。 */
function resolveInside(kbRoot, relative) {
  if (typeof relative !== "string" || relative.trim() === "") {
    throw new Error("file 必须是非空的相对路径，例如 \"03-daniels.md\"");
  }
  if (path.isAbsolute(relative)) throw new Error("file 必须是相对知识库根目录的路径");
  const target = path.resolve(kbRoot, relative);
  const rootWithSep = kbRoot.endsWith(path.sep) ? kbRoot : kbRoot + path.sep;
  if (target !== kbRoot && !target.startsWith(rootWithSep)) {
    throw new Error(`路径越界：${relative} 不在知识库目录内`);
  }
  return target;
}

/** 递归列出 kbRoot 下的 Markdown 文件（相对路径，posix 分隔符）。 */
function listMarkdown(kbRoot) {
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        found.push(path.relative(kbRoot, full).split(path.sep).join("/"));
      }
    }
  };
  walk(kbRoot);
  return found.sort();
}

function readText(file) {
  return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
}

function collapse(text) {
  return text.replace(/\s+/g, " ").trim();
}

function truncate(text, max) {
  const flat = collapse(text);
  return flat.length <= max ? flat : flat.slice(0, max - 1) + "…";
}

function todayIso() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function daysBetween(fromIso, toIso) {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round((to - from) / 86400000);
}

// ---------------------------------------------------------------------------
// Markdown 解析
// ---------------------------------------------------------------------------

/**
 * 把 Markdown 拆成带章节信息的块。
 * 返回 { title, blocks: [{ file?, heading, level, text }] }
 */
function parseDocument(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let title = "";
  const stack = [];
  let buffer = [];
  let bufferHeading = "";

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (body !== "") blocks.push({ heading: bufferHeading, level: stack.length, text: body });
  };

  for (const line of lines) {
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line);
    if (headingMatch) {
      flush();
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      stack.length = level - 1;
      stack.push(headingText);
      if (level === 1 && title === "") title = headingText;
      bufferHeading = stack.slice(1).filter(Boolean).join(" > ") || headingText;
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    if (buffer.length === 0) bufferHeading = stack.slice(1).filter(Boolean).join(" > ") || stack[0] || title;
    buffer.push(line);
  }
  flush();
  return { title, blocks };
}

/** 从块文本里抽出证据等级与来源链接。 */
function extractMeta(text) {
  const evidence = [];
  // 优先采用【...】里作者原写的等级（例如"中等—强证据"），避免子串匹配把它读成"强证据"。
  const bracketPattern = /【([^】]{1,24})】/g;
  let bracket;
  while ((bracket = bracketPattern.exec(text)) !== null) {
    const inner = bracket[1].trim();
    if (EVIDENCE_LEVELS.some((level) => inner.includes(level)) && !evidence.includes(inner)) {
      evidence.push(inner);
    }
  }
  if (evidence.length === 0) {
    for (const level of EVIDENCE_LEVELS) {
      if (text.includes(level)) evidence.push(level);
    }
  }
  const linkPattern = /\[([^\]]{2,120})\]\((https?:\/\/[^\s)]+)\)/g;
  const sources = [];
  let match;
  while ((match = linkPattern.exec(text)) !== null) {
    sources.push(`${match[1]} <${match[2]}>`);
  }
  return { evidence, sources };
}

// ---------------------------------------------------------------------------
// 检索：CJK 二元切分 + IDF 加权
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "not", "but",
  "的", "了", "是", "在", "和", "与", "或", "有", "也", "就", "都", "而", "及", "等", "很",
  "我", "你", "他", "她", "它", "们", "这", "那", "什么", "怎么", "如何", "可以", "需要",
]);

/** 把查询串切成检索词：ASCII 单词 + CJK 单字/二元组。 */
function tokenize(query) {
  const normalized = String(query ?? "").toLowerCase();
  const terms = new Set();
  const runs = normalized.match(/[a-z0-9][a-z0-9+./-]*|[\u4e00-\u9fff]+/g) ?? [];
  for (const run of runs) {
    if (/^[a-z0-9]/.test(run)) {
      if (run.length >= 2 && !STOPWORDS.has(run)) terms.add(run);
      continue;
    }
    if (run.length === 1) {
      if (!STOPWORDS.has(run)) terms.add(run);
      continue;
    }
    if (run.length <= 8 && !STOPWORDS.has(run)) terms.add(run);
    for (let i = 0; i < run.length - 1; i++) {
      const bigram = run.slice(i, i + 2);
      if (!STOPWORDS.has(bigram)) terms.add(bigram);
    }
  }
  return [...terms];
}

function countOccurrences(haystack, needle) {
  if (needle === "" || haystack === "") return 0;
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count++;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

/** 载入整个知识库并建立检索语料。 */
function buildCorpus(kbRoot) {
  const files = listMarkdown(kbRoot).filter(f=>f!=="updates/README.md");
  const chunks = [];
  for (const file of files) {
    const absolute = path.join(kbRoot, file.split("/").join(path.sep));
    let text;
    try {
      text = readText(absolute);
    } catch {
      continue;
    }
    const parsed = parseDocument(text);
    for (const block of parsed.blocks) {
      if(file.startsWith("updates/") && !block.heading) continue;
      const meta = extractMeta(file.startsWith("updates/") ? text : block.heading+"\n"+block.text);
      chunks.push({
        file,
        title: parsed.title,
        heading: block.heading,
        headingText: block.heading.toLowerCase(),
        text: block.text,
        lower: block.text.replace(/https?:\/\/[^\s)]+/g, "").toLowerCase(),
        evidence: meta.evidence,
        sources: meta.sources,
      });
    }
  }
  const df = new Map();
  for (const chunk of chunks) {
    const seen = new Set();
    for (const term of tokenize(`${chunk.heading} ${chunk.text}`)) {
      if (seen.has(term)) continue;
      seen.add(term);
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }
  return { chunks, df, files };
}

/** 文件角色权重：导航与元数据文件不应压过正文。 */
function fileWeight(file) {
  if (file === "10-training-decisions.md") return 1.45;
  if (file === "07-current-evidence.md" || file === "09-recovery-load.md") return 1.65;
  if (file.endsWith("00-index.md") || file.endsWith("99-sources.md")) return 0.35;
  return 1;
}

function searchCorpus(corpus, query, limit, includeUpdates, fileFilter, gate) {
    if(String(query).length>500) throw new Error("检索词请限制在500字内");
  const terms = tokenize(query);
  if(gate.focus) terms.push(gate.focus);
  const aliases=[["熬夜","睡眠不足","缺觉"],["长距离","单次长跑","跑距"],["考试周","学业压力","备考"],["碳水补给","能量胶","补给"],["复跑","恢复跑步"],["hrv","心率变异性"],["心率储备","储备心率","hrr"],["双阈值","挪威法","double threshold"],["赛前减量","taper"],["中段减载","deload","减载周"],["vo₂max","vo2max","最大摄氧量"],["跑步方程式","daniels","丹尼尔斯"],["zone 2","二区","zone2"],["静息心率","安静心率"]];
  for(const group of aliases) if(group.some(w=>String(query).toLowerCase().includes(w))) for(const word of group) if(!terms.includes(word))terms.push(word);
  if (terms.length === 0) throw new Error("query 至少要包含一个可检索的词");
  const total = corpus.chunks.length || 1;
  const scored = [];
  for (const chunk of corpus.chunks) {
    if (!includeUpdates && chunk.file.startsWith("updates/")) continue;
    if (fileFilter && chunk.file !== fileFilter) continue;
    if (!allowed(chunk, gate)) continue;
    let score = 0;
    for (const term of terms) {
      const inText = countOccurrences(chunk.lower, term);
      const inHeading = countOccurrences(chunk.headingText, term);
      if (inText === 0 && inHeading === 0) continue;
      const idf = Math.log(1 + total / (1 + (corpus.df.get(term) ?? 0)));
      const weight = 1 + Math.min(term.length, 4) * 0.25;
      score += (Math.log1p(inText) + Math.min(inHeading,1)*1.6) * idf * weight;
    }
    score *= fileWeight(chunk.file);
    if (score > 0) scored.push({ chunk, score });
  }
  scored.sort((a, b) => b.score - a.score || a.chunk.file.localeCompare(b.chunk.file));
    const seen=new Set(), hits=[], more=[];
  for(const item of scored){
    const key=item.chunk.file+"#"+item.chunk.heading;
    (seen.has(key)?more:hits).push(item);
    seen.add(key);
  }
  return {terms,hits:hits.concat(more).slice(0,limit)};
}

// ---------------------------------------------------------------------------
// topics.json —— 主题登记表（时效性复审台账）
// ---------------------------------------------------------------------------

const TOPICS_FILE = "topics.json";

function readTopics(kbRoot) {
  const file = path.join(kbRoot, TOPICS_FILE);
  if (!fs.existsSync(file)) return { version: 1, topics: [] };
  try {
    const parsed = JSON.parse(readText(file));
    return {
      version: typeof parsed.version === "number" ? parsed.version : 1,
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
    };
  } catch (error) {
    throw new Error(`topics.json 解析失败：${error.message}`);
  }
}

function writeTopics(kbRoot, document) {
  const file = path.join(kbRoot, TOPICS_FILE);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

function thresholdFor(topic, override) {
  if (typeof override === "number" && Number.isFinite(override)) return override;
  const volatility = typeof topic.volatility === "string" ? topic.volatility : "medium";
  return VOLATILITY_DEFAULT_DAYS[volatility] ?? VOLATILITY_DEFAULT_DAYS.medium;
}

function countUpdates(kbRoot) {
  const dir = path.join(kbRoot, "updates");
  if (!fs.existsSync(dir)) return [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const rows = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
    if (entry.name.toLowerCase() === "readme.md") continue; // 目录说明不是更新条目
    const relative = `updates/${entry.name}`;
    let text = "";
    try {
      text = readText(path.join(dir, entry.name));
    } catch {
      continue;
    }
    const parsed = parseDocument(text);
    const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(entry.name);
    const meta = extractMeta(text);
    rows.push({
      file: relative,
      title: parsed.title,
      date: dateMatch ? dateMatch[1] : "",
      evidence: meta.evidence[0] ?? "",
      sourceCount: meta.sources.length,
    });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.file.localeCompare(a.file));
}

// ---------------------------------------------------------------------------
// JSON Schema 构造辅助（受支持子集：type/properties/required/additionalProperties/items/enum/const）
// ---------------------------------------------------------------------------

function str(description) {
  return { type: "string", description };
}

function num(description) {
  return { type: "number", description };
}

function bool(description) {
  return { type: "boolean", description };
}

function arrayOf(description, items) {
  return { type: "array", description, items };
}

function objectOf(description, properties, required) {
  return {
    type: "object",
    description,
    additionalProperties: false,
    properties,
    required,
  };
}

// ---------------------------------------------------------------------------
// 业务实现
// ---------------------------------------------------------------------------

function doIndex(kbRoot) {
  const topicsDoc = readTopics(kbRoot);
  const files = listMarkdown(kbRoot).filter((file) => !file.startsWith("updates/"));
  const updates = countUpdates(kbRoot);
  const today = todayIso();

  const topicRows = topicsDoc.topics.map((topic) => {
    const file = typeof topic.file === "string" ? topic.file : "";
    const absolute = file === "" ? null : path.join(kbRoot, file.split("/").join(path.sep));
    const exists = absolute !== null && fs.existsSync(absolute);
    let sections = 0;
    if (exists) {
      try {
        sections = parseDocument(readText(absolute)).blocks.length;
      } catch {
        sections = 0;
      }
    }
    const lastReviewed = typeof topic.lastReviewed === "string" ? topic.lastReviewed : "";
    const age = lastReviewed === "" ? null : daysBetween(lastReviewed, today);
    const threshold = thresholdFor(topic, undefined);
    return {
      id: typeof topic.id === "string" ? topic.id : "",
      title: typeof topic.title === "string" ? topic.title : "",
      file: file === "" ? "" : file,
      volatility: typeof topic.volatility === "string" ? topic.volatility : "medium",
      lastReviewed: lastReviewed === "" ? "未记录" : lastReviewed,
      ageDays: age === null ? -1 : age,
      staleAfterDays: threshold,
      needsReview: age === null ? true : age > threshold,
      evidence: typeof topic.evidence === "string" ? topic.evidence : "",
      keywords: Array.isArray(topic.keywords) ? topic.keywords.join("、") : "",
      fileExists: exists,
      sections,
    };
  });

  const updateRows = updates.slice(0, 30).map((row) => ({
    file: row.file,
    title: row.title === "" ? row.file : row.title,
    date: row.date === "" ? "未标注" : row.date,
    evidence: row.evidence,
    sourceCount: row.sourceCount,
  }));

  const known = new Set([...files, ...updates.map((row) => row.file)]);
  const orphans = files.filter(
    (file) =>
      // 00-index.md 是检索入口，不属于任何单一主题
      !file.endsWith("00-index.md") && !topicsDoc.topics.some((topic) => topic.file === file),
  );

  return {
    kbRoot,
    today,
    fileCount: files.length,
    updateCount: updates.length,
    topicCount: topicRows.length,
    topics: topicRows,
    updates: updateRows,
    filesNotInTopics: orphans.join(", "),
    untrackedFileCount: orphans.length,
    knownFileCount: known.size,
  };
}

function doSearch(kbRoot, args) {
  const limit = typeof args.limit === "number" ? args.limit : 5;
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw new Error("limit 必须在 1–25 之间");
  const includeUpdates = args.includeUpdates !== false;
  const corpus = buildCorpus(kbRoot);
  const fileFilter = typeof args.file === "string" && args.file.trim() !== ""
    ? args.file.trim().replace(/\\/g, "/")
    : "";
  const gate=route(args);
  const { terms, hits } = searchCorpus(corpus, args.query, limit, includeUpdates, fileFilter, gate);

  const results = hits.map((hit) => ({
    file: hit.chunk.file,
    heading: hit.chunk.heading === "" ? hit.chunk.title : hit.chunk.heading,
    score: Math.round(hit.score * 100) / 100,
    evidence: gate.safe?"教材框架/实践惯例":gate.race?"中等证据":hit.chunk.evidence.join("、"),
    snippet: truncate(hit.chunk.text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1"), MAX_SNIPPET),
    sources: hit.chunk.sources.slice(0, 4).join(" | ") || "本段未附链接，请回读本章来源或 99-sources.md 核对",
  }));

  return {
    query: String(args.query),
    terms: terms.join(" "),
    searchedFiles: corpus.files.filter(f=>(includeUpdates||!f.startsWith("updates/"))&&(!fileFilter||fileFilter===f)).length,
    resultCount: results.length,
    results,
    note: gate.note || (
      results.length === 0
        ? "知识库中没有命中内容：请按 SKILL.md 第 4 节联网检索 ≥3 个独立来源，核实后用 running_kb_add 落库，再回答用户。"
        : "片段仅为检索线索；给出结论前请用 running_kb_read 读取对应文件原文，确保不曲解上下文。"),
  };
}

function doRead(kbRoot, args) {
  const relative = String(args.file).replace(/\\/g, "/");
  const absolute = resolveInside(kbRoot, relative);
  if(!listMarkdown(kbRoot).includes(relative)) throw new Error("仅支持知识库内已索引的 Markdown 文件");
  if (!fs.existsSync(absolute)) {
    const available = listMarkdown(kbRoot).join(", ");
    throw new Error(`文件不存在：${relative}。可用文件：${available}`);
  }
  const text = readText(absolute);
  const parsed = parseDocument(text);
  const section = typeof args.section === "string" ? args.section.trim() : "";

  if (section === "") {
    return {
      file: relative,
      title: parsed.title,
      section: "（全文）",
      blockCount: parsed.blocks.length,
      bytes: Buffer.byteLength(text, "utf8"),
      content: text.trim(),
    };
  }

  const wanted = section.toLowerCase();
  const lines = text.split(/\r?\n/);
  const headings = [], levels=[];
  for (let i = 0; i < lines.length; i++) {
    const match = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
        if (match) {
      levels.length=match[1].length-1;
      levels.push(match[2].trim());
      headings.push({line:i,level:levels.length,text:match[2].trim(),full:(levels.slice(1).filter(Boolean).join(" > ") || levels[0]).toLowerCase()});
    }
  }
  let index=headings.findIndex(h=>h.full===wanted);
  if(index<0) index=headings.findIndex(h=>h.text.toLowerCase()===wanted);
  if(index<0) index=headings.findIndex(h=>h.text.toLowerCase().includes(wanted));
  if (index === -1) {
    throw new Error(
      `未找到小节「${section}」。该文件小节：${headings.map((h) => h.text).join(" / ")}`,
    );
  }
  const start = headings[index];
  let end = lines.length;
  for (let i = index + 1; i < headings.length; i++) {
    if (headings[i].level <= start.level) {
      end = headings[i].line;
      break;
    }
  }
  const content = lines.slice(start.line, end).join("\n").trim();
  return {
    file: relative,
    title: parsed.title,
    section: start.text,
    blockCount: parseDocument(content).blocks.length,
    bytes: Buffer.byteLength(content, "utf8"),
    content,
  };
}

function doStale(kbRoot, args) {
  const topicsDoc = readTopics(kbRoot);
  const override = typeof args.maxAgeDays === "number" ? args.maxAgeDays : undefined;
  if (override !== undefined && (!Number.isInteger(override) || override < 1)) {
    throw new Error("maxAgeDays 必须是正整数");
  }
  const today = todayIso();
  const rows = topicsDoc.topics.map((topic) => {
    const lastReviewed = typeof topic.lastReviewed === "string" ? topic.lastReviewed : "";
    const age = lastReviewed === "" ? null : daysBetween(lastReviewed, today);
    const threshold = thresholdFor(topic, override);
    return {
      id: typeof topic.id === "string" ? topic.id : "",
      title: typeof topic.title === "string" ? topic.title : "",
      file: typeof topic.file === "string" ? topic.file : "",
      lastReviewed: lastReviewed === "" ? "未记录" : lastReviewed,
      ageDays: age === null ? -1 : age,
      staleAfterDays: threshold,
      overdueDays: age === null ? -1 : age - threshold,
      stale: age === null ? true : age > threshold,
      keywords: Array.isArray(topic.keywords) ? topic.keywords.join("、") : "",
      volatility: typeof topic.volatility === "string" ? topic.volatility : "medium",
    };
  });
  const stale = rows.filter((row) => row.stale).sort((a, b) => b.overdueDays - a.overdueDays);
  return {
    today,
    topicCount: rows.length,
    staleCount: stale.length,
    staleTopics: stale.map((row) => ({
      id: row.id,
      title: row.title,
      file: row.file,
      lastReviewed: row.lastReviewed,
      ageDays: row.ageDays,
      staleAfterDays: row.staleAfterDays,
      overdueDays: row.overdueDays,
      volatility: row.volatility,
      keywords: row.keywords,
    })),
    freshCount: rows.length - stale.length,
  };
}

function slugify(input) {
  const base = String(input ?? "")
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base === "" ? "entry" : base;
}

function doAdd(kbRoot,args){
  const lock=path.join(kbRoot,".kb-write.lock");
  const fd=fs.openSync(lock,"wx");
  try{return appendUpdate(kbRoot,args)}finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
function appendUpdate(kbRoot,args){
  const title = String(args.title ?? "").trim();
  const summary = String(args.summary ?? "").trim();
  if (title === "") throw new Error("title 不能为空");
  if (summary.length < 40) throw new Error("summary 太短：请写至少 40 字、可独立阅读的结论摘要");
  const evidence = String(args.evidence ?? "").trim();
  if (!EVIDENCE_LEVELS.includes(evidence)) {
    throw new Error(`evidence 必须是以下之一：${EVIDENCE_LEVELS.join(" / ")}`);
  }
  const rawSources = Array.isArray(args.sources) ? args.sources : [];
  if (rawSources.length === 0) throw new Error("sources 不能为空：至少给出 3 个独立来源");
  const sources = rawSources.map((source) => {
    const sourceTitle = String(source?.title ?? "").trim();
    const url = String(source?.url ?? "").trim();
    const accessed = String(source?.accessed ?? todayIso()).trim();
    if (sourceTitle === "") throw new Error("每个来源都要有 title");
    if (!/^https?:\/\/\S+$/i.test(url)) throw new Error(`来源 URL 不合法：${url}`);
        const link=new URL(url);
    if(link.username||link.password||/[\r\n]/.test(sourceTitle)) throw new Error("请检查来源标题或网址");
    link.hash="";
    if(!/^\d{4}-\d{2}-\d{2}$/.test(accessed)||!Number.isFinite(Date.parse(accessed))||new Date(accessed).toISOString().slice(0,10)!==accessed||accessed>todayIso()) throw new Error("访问日期须为有效的 YYYY-MM-DD 且不能晚于今天");
    return {title:sourceTitle,url:link.href,accessed};
  });

  const topicId = String(args.topicId ?? "").trim() || slugify(title);
  const keywords = Array.isArray(args.keywords)
    ? args.keywords.map((keyword) => String(keyword).trim()).filter((keyword) => keyword !== "")
    : [];
  const replaces = String(args.replaces ?? "").trim();
  const date = todayIso();

    if([title,topicId,replaces,...keywords].some(v=>/[\r\n]/.test(v))) throw new Error("元数据不能换行");
  if(evidence==="未核实" || new Set(sources.map(s=>s.url.split("?")[0])).size<3) throw new Error("仅收录已核实结论，至少需要三个不同来源，独立性须人工或由模型复核");
  const updatesDir = path.join(kbRoot, "updates");
  if(fs.existsSync(updatesDir)&&fs.lstatSync(updatesDir).isSymbolicLink()) throw new Error("updates 不能是链接");
  fs.mkdirSync(updatesDir, { recursive: true });

  const baseName = `${date}-${slugify(topicId)}`;
  let fileName = `${baseName}.md`;
  let counter = 2;
  while (fs.existsSync(path.join(updatesDir, fileName))) {
    fileName = `${baseName}-${counter}.md`;
    counter++;
  }
  const relative = `updates/${fileName}`;

  const front = [
    "---",
    `topic: ${topicId}`,
    `title: ${title}`,
    `date: ${date}`,
    `evidence: ${evidence}`,
    keywords.length > 0 ? `keywords: ${keywords.join(", ")}` : "keywords:",
    replaces === "" ? null : `replaces: ${replaces}`,
    "---",
    "",
  ].filter((line) => line !== null);

  const body = [
    `## ${title}`,
    "",
    summary,
    "",
    `**证据等级**：${evidence}　**信息日期**：${date}${replaces === "" ? "" : `　**修正对象**：${replaces}`}`,
    "",
    "### 来源",
    ...sources.map((source, index) => `${index + 1}. [${source.title}](${source.url}) — 访问日期 ${source.accessed}`),
    "",
  ];

  const fileText = `${front.join("\n")}\n${body.join("\n")}`;


  const topicsDoc = readTopics(kbRoot);
  const existing = topicsDoc.topics.find((topic) => topic.id === topicId);
  if (existing) {
    existing.lastReviewed = date;
    existing.updatedBy = "online-update";
    // 并集而非覆盖：更新只"补充"主题的检索词表，绝不冲掉既有词表。
    // （曾经是直接替换，导致 physiology / current-evidence 的原始词表被一次更新冲掉。）
    if (keywords.length > 0) {
      const current = Array.isArray(existing.keywords) ? existing.keywords : [];
      const merged = [...current];
      for (const keyword of keywords) {
        if (!merged.includes(keyword)) merged.push(keyword);
      }
      existing.keywords = merged;
    }
    if (replaces !== "") existing.lastCorrection = replaces;
  } else {
    topicsDoc.topics.push({
      id: topicId,
      title,
      file: relative,
      keywords,
      evidence,
      volatility: "medium",
      lastReviewed: date,
      updatedBy: "online-update",
      origin: "联网更新（仅存在于 updates/）",
    });
  }
    for(const entry of fs.readdirSync(updatesDir,{withFileTypes:true})){
    if(entry.isFile()&&entry.name.endsWith(".md")&&readText(path.join(updatesDir,entry.name)).replaceAll("\r","").includes("\n"+summary+"\n")) throw new Error("已收录相同摘要："+entry.name);
  }
  const saved=path.join(updatesDir,fileName);
  fs.writeFileSync(saved,fileText,{flag:"wx",encoding:"utf8"});
  try {writeTopics(kbRoot, topicsDoc)} catch(err){fs.unlinkSync(saved);throw err}

  return {
    file: relative,
    topicId,
    title,
    date,
    evidence,
    sourceCount: sources.length,
    updatedExistingTopic: Boolean(existing),
    keywords: keywords.join("、"),
    bytes: Buffer.byteLength(fileText, "utf8"),
  };
}

// ---------------------------------------------------------------------------
// 渲染
// ---------------------------------------------------------------------------

function renderIndex(args, value) {
  const lines = [];
  lines.push(`知识库：${value.kbRoot}`);
  lines.push(`主题 ${value.topicCount} 个 · 正文文件 ${value.fileCount} 个 · 联网更新条目 ${value.updateCount} 条 · 基准日 ${value.today}`);
  lines.push("");
  lines.push("主题台账：");
  for (const topic of value.topics) {
    const flag = topic.needsReview ? "⚠需联网复审" : "✓新鲜";
    lines.push(
      `- [${topic.id}] ${topic.title}｜${topic.file}${topic.fileExists ? "" : "（文件缺失）"}｜复审 ${topic.lastReviewed}（${topic.ageDays < 0 ? "无记录" : `${topic.ageDays} 天前`}，阈值 ${topic.staleAfterDays} 天）${flag}｜证据 ${topic.evidence}`,
    );
    if (topic.keywords !== "") lines.push(`  关键词：${topic.keywords}`);
  }
  if (value.untrackedFileCount > 0) {
    lines.push("");
    lines.push(`未登记进 topics.json 的文件（${value.untrackedFileCount}）：${value.filesNotInTopics}`);
  }
  if (value.updates.length > 0) {
    lines.push("");
    lines.push("最近联网更新：");
    for (const row of value.updates) {
      lines.push(`- ${row.date} ${row.title}（${row.file}，来源 ${row.sourceCount} 条，证据 ${row.evidence}）`);
    }
  }
  return [{ type: "text", text: lines.join("\n") }];
}

function renderSearch(args, value) {
  const lines = [];
  lines.push(`检索「${value.query}」——切词：${value.terms}`);
  lines.push(`命中 ${value.resultCount} 段（语料 ${value.searchedFiles} 个文件）`);
  lines.push("");
  if (value.resultCount === 0) {
    lines.push(value.note);
    return [{ type: "text", text: lines.join("\n") }];
  }
  for (const [index, result] of value.results.entries()) {
    lines.push(`${index + 1}. ${result.file} › ${result.heading}（相关度 ${result.score}）`);
    if (result.evidence !== "") lines.push(`   证据等级：${result.evidence}`);
    lines.push(`   ${result.snippet}`);
    if (result.sources !== "") lines.push(`   来源：${result.sources}`);
    lines.push("");
  }
  lines.push(value.note);
  return [{ type: "text", text: lines.join("\n") }];
}

function renderRead(args, value) {
  return [{ type: "text", text: value.content }];
}

function renderStale(args, value) {
  const lines = [];
  lines.push(`时效检查（基准日 ${value.today}）：${value.topicCount} 个主题中 ${value.staleCount} 个需要联网复审`);
  lines.push("");
  if (value.staleCount === 0) {
    lines.push("全部主题都在时效阈值内。");
    return [{ type: "text", text: lines.join("\n") }];
  }
  for (const topic of value.staleTopics) {
    lines.push(`- [${topic.id}] ${topic.title}（${topic.file}）`);
    lines.push(`  复审日期 ${topic.lastReviewed}｜${topic.ageDays < 0 ? "无记录" : `${topic.ageDays} 天`}｜阈值 ${topic.staleAfterDays} 天｜超期 ${topic.overdueDays < 0 ? "-" : `${topic.overdueDays} 天`}｜波动性 ${topic.volatility}`);
    if (topic.keywords !== "") lines.push(`  检索关键词：${topic.keywords}`);
  }
  lines.push("");
  lines.push("下一步：对每个主题用 web_search / web_fetch 检索 ≥3 个独立来源核实，再用 running_kb_add 落库并刷新复审日期。");
  return [{ type: "text", text: lines.join("\n") }];
}

function renderAdd(args, value) {
  const lines = [];
  lines.push(`已写入知识库更新条目：${value.file}`);
  lines.push(`主题 ${value.topicId}｜${value.title}｜${value.date}｜证据等级 ${value.evidence}｜来源 ${value.sourceCount} 条`);
  if (value.keywords !== "") lines.push(`关键词：${value.keywords}`);
  lines.push(
    value.updatedExistingTopic
      ? "已刷新该主题的复审日期（topics.json）。"
      : "已登记为仅存在于 updates/ 的新主题（topics.json）。",
  );
  return [{ type: "text", text: lines.join("\n") }];
}

// ---------------------------------------------------------------------------
// 工具定义（与 running-calculator 完全同构的手工构造形式）
// ---------------------------------------------------------------------------

const indexOutput = objectOf(
  "知识库总览",
  {
    kbRoot: str("知识库根目录绝对路径"),
    today: str("基准日期（YYYY-MM-DD）"),
    fileCount: num("正文 Markdown 文件数（不含 updates/）"),
    updateCount: num("联网更新条目数"),
    topicCount: num("主题台账条目数"),
    topics: arrayOf(
      "主题台账",
      objectOf(
        "单个主题",
        {
          id: str("主题 id"),
          title: str("主题标题"),
          file: str("对应文件（相对知识库根）"),
          volatility: str("内容波动性：high/medium/low"),
          lastReviewed: str("最近复审日期，或“未记录”"),
          ageDays: num("距今天数，-1 表示无记录"),
          staleAfterDays: num("时效阈值天数"),
          needsReview: bool("是否已过时效阈值"),
          evidence: str("证据等级"),
          keywords: str("检索关键词（顿号分隔）"),
          fileExists: bool("文件是否存在"),
          sections: num("正文块数量"),
        },
        ["id", "title", "file", "volatility", "lastReviewed", "ageDays", "staleAfterDays", "needsReview", "evidence", "keywords", "fileExists", "sections"],
      ),
    ),
    updates: arrayOf(
      "最近的联网更新条目",
      objectOf(
        "单条更新",
        {
          file: str("更新条目文件"),
          title: str("标题"),
          date: str("日期"),
          evidence: str("证据等级"),
          sourceCount: num("来源数量"),
        },
        ["file", "title", "date", "evidence", "sourceCount"],
      ),
    ),
    filesNotInTopics: str("未登记进 topics.json 的文件（逗号分隔）"),
    untrackedFileCount: num("未登记文件数"),
    knownFileCount: num("已知文件总数"),
  },
  ["kbRoot", "today", "fileCount", "updateCount", "topicCount", "topics", "updates", "filesNotInTopics", "untrackedFileCount", "knownFileCount"],
);

const searchOutput = objectOf(
  "检索结果",
  {
    query: str("原始查询"),
    terms: str("实际使用的检索词"),
    searchedFiles: num("参与检索的文件数"),
    resultCount: num("命中片段数"),
    results: arrayOf(
      "命中片段",
      objectOf(
        "单个片段",
        {
          file: str("文件（相对知识库根）"),
          heading: str("所在小节路径"),
          score: num("相关度分数"),
          evidence: str("片段中出现的证据等级标记"),
          snippet: str("片段内容摘录"),
          sources: str("片段中的来源链接"),
        },
        ["file", "heading", "score", "evidence", "snippet", "sources"],
      ),
    ),
    note: str("使用提示与无命中时的联网更新指引"),
  },
  ["query", "terms", "searchedFiles", "resultCount", "results", "note"],
);

const readOutput = objectOf(
  "文件内容",
  {
    file: str("文件（相对知识库根）"),
    title: str("文档标题"),
    section: str("读取的小节，全文时为“（全文）”"),
    blockCount: num("块数量"),
    bytes: num("字节数"),
    content: str("Markdown 内容"),
  },
  ["file", "title", "section", "blockCount", "bytes", "content"],
);

const staleOutput = objectOf(
  "时效检查结果",
  {
    today: str("基准日期"),
    topicCount: num("主题总数"),
    staleCount: num("需要复审的主题数"),
    staleTopics: arrayOf(
      "需要复审的主题",
      objectOf(
        "单个主题",
        {
          id: str("主题 id"),
          title: str("主题标题"),
          file: str("文件"),
          lastReviewed: str("最近复审日期"),
          ageDays: num("距今天数，-1 表示无记录"),
          staleAfterDays: num("时效阈值天数"),
          overdueDays: num("超期天数，-1 表示无记录"),
          volatility: str("内容波动性"),
          keywords: str("检索关键词"),
        },
        ["id", "title", "file", "lastReviewed", "ageDays", "staleAfterDays", "overdueDays", "volatility", "keywords"],
      ),
    ),
    freshCount: num("仍在时效内的主题数"),
  },
  ["today", "topicCount", "staleCount", "staleTopics", "freshCount"],
);

const addOutput = objectOf(
  "写入结果",
  {
    file: str("新写入的更新条目文件"),
    topicId: str("主题 id"),
    title: str("标题"),
    date: str("日期"),
    evidence: str("证据等级"),
    sourceCount: num("来源数量"),
    updatedExistingTopic: bool("是否刷新了已有主题的复审日期"),
    keywords: str("关键词"),
    bytes: num("写入字节数"),
  },
  ["file", "topicId", "title", "date", "evidence", "sourceCount", "updatedExistingTopic", "keywords", "bytes"],
);

const indexTool = {
  name: "running_kb_index",
  description:
    "跑步训练科学知识库总览：列出全部主题（周期化、生理学、Daniels、Canova、挪威法、Science of Running、最新证据等）、对应文件、最近复审日期、时效阈值、证据等级，以及最近的联网更新条目。开始回答跑步问题前先调用它，确认知识库覆盖范围与新鲜度。",
  parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
  output: { schema: indexOutput, render: renderIndex },
  execute(args, ctx) {
    return doIndex(ctx.kbRoot);
  },
  presentCall: (args) => ({ card: "generic", title: "跑步知识库总览", kind: "other", rawInput: args }),
};

const searchParameters = {
  type: "object",
  properties: {
    phase: str("个人课表先传 base 基础、specific 专项、conversion 转换、race 比赛或 unknown 未知"),
    daysToRace: num("距目标赛的天数，未知省略，禁止猜测"),
    query: str("检索关键词或问题片段，例如“乳酸阈 双阈值”“长距离跑 配速”“赛前7天 taper”。支持中文与英文。"),
    limit: num("返回片段数，1–25，默认 5。"),
    includeUpdates: bool("是否包含 updates/ 下的联网更新条目，默认 true。"),
    file: str("可选：只在指定文件内检索，例如 \"04-canova.md\"。"),
  },
  required: ["query"],
  additionalProperties: false,
};

const searchTool = {
  name: "running_kb_search",
  description:
    "在本地跑步训练科学知识库中做确定性关键词检索（中文二元切分 + IDF 加权），返回命中片段、所在小节、相关度、证据等级与来源链接。用于回答跑步训练问题前的取证。调整课表先传阶段和已知赛期，遵守 note 的适用性限制。",
  parameters: searchParameters,
  output: { schema: searchOutput, render: renderSearch },
  execute(args, ctx) {
    return doSearch(ctx.kbRoot, args);
  },
  presentCall: (args) => ({ card: "generic", title: "跑步知识库检索", kind: "other", rawInput: args }),
};

const readParameters = {
  type: "object",
  properties: {
    file: str("知识库内的相对路径，例如 \"03-daniels.md\"、\"updates/2026-02-20-xxx.md\"。"),
    section: str("可选：小节标题（模糊匹配）。省略则返回全文。"),
  },
  required: ["file"],
  additionalProperties: false,
};

const readTool = {
  name: "running_kb_read",
  description:
    "读取知识库文件原文（可只读某个小节）。检索命中后用它在完整上下文中核对结论，避免断章取义。文件路径被限制在知识库根目录内。",
  parameters: readParameters,
  output: { schema: readOutput, render: renderRead },
  execute(args, ctx) {
    return doRead(ctx.kbRoot, args);
  },
  presentCall: (args) => ({ card: "generic", title: "读取跑步知识库", kind: "other", rawInput: args }),
};

const staleParameters = {
  type: "object",
  properties: {
    maxAgeDays: num("可选：覆盖默认时效阈值（天）。默认按主题波动性取值：high=90、medium=180、low=365。"),
  },
  required: [],
  additionalProperties: false,
};

const staleTool = {
  name: "running_kb_stale",
  description:
    "列出已超过时效阈值、需要用联网检索复审的知识库主题（按超期天数排序），并给出每个主题的检索关键词。用于执行“知识库随关键词更新”的维护流程。",
  parameters: staleParameters,
  output: { schema: staleOutput, render: renderStale },
  execute(args, ctx) {
    return doStale(ctx.kbRoot, args);
  },
  presentCall: (args) => ({ card: "generic", title: "知识库时效检查", kind: "other", rawInput: args }),
};

const addParameters = {
  type: "object",
  properties: {
    title: str("本次更新条目的标题（一句话）。"),
    summary: str("核实后的结论摘要（≥40 字），要能独立阅读，包含可操作参数与适用条件。"),
    evidence: str(`证据等级，必须是：${EVIDENCE_LEVELS.join(" / ")}。`),
    sources: arrayOf(
      "可核实来源，至少 3 条独立来源。",
      objectOf(
        "单个来源",
        {
          title: str("来源标题"),
          url: str("来源 URL（http/https）"),
          accessed: str("访问日期 YYYY-MM-DD，默认今天。"),
        },
        ["title", "url"],
      ),
    ),
    topicId: str("可选：主题 id（与 topics.json 中已有 id 一致时刷新其复审日期），省略则由标题生成。"),
    keywords: arrayOf("检索关键词，便于日后命中。", str("关键词")),
    replaces: str("可选：本条目修正/推翻的既有结论（文件或描述），用于标注“旧说法 vs 最新证据”。"),
  },
  required: ["title", "summary", "evidence", "sources"],
  additionalProperties: false,
};

const addTool = {
  name: "running_kb_add",
  description:
    "仅用户授权保存时，把无个人信息的已核实结论写入知识库 kb/updates/（append-only，带日期、证据等级与来源清单），并刷新对应主题的复审日期。用于“知识库随关键词更新”：先 web_search/web_fetch 交叉核实 ≥3 个独立来源，再调用本工具落库。需自行核实证据等级和来源独立性。",
  parameters: addParameters,
  output: { schema: addOutput, render: renderAdd },
  execute(args, ctx) {
    return doAdd(ctx.kbRoot, args);
  },
  presentCall: (args) => ({ card: "generic", title: "知识库联网更新", kind: "other", rawInput: args }),
};

// ---------------------------------------------------------------------------
// 插件入口
// ---------------------------------------------------------------------------

/** 插件自带技能的目录（可用 config.skillsDir 覆盖）。 */
function resolveSkillsDir(config) {
  if (config && typeof config.skillsDir === "string" && config.skillsDir.trim() !== "") {
    return path.resolve(config.skillsDir.trim());
  }
  return path.join(PACKAGE_ROOT, "skills");
}

/**
 * 注册插件自带的技能，使"安装插件 = 知识库 + 工具 + 回答协议"一次到位。
 * 技能服务缺席、或宿主 API 版本有差异时，都不应影响工具注册，
 * 因此这里独立兜底：失败只记录告警。
 */
function registerBundleSkills(ctx, config) {
  const skillsDir = resolveSkillsDir(config);
  if (!fs.existsSync(skillsDir)) return;
  const create = () => createSkillProvider({ skillsDir, logger: ctx.logger });
  const warn = (message) => {
    if (ctx.logger !== undefined && typeof ctx.logger.warn === "function") ctx.logger.warn(message);
  };
  try {
    if (typeof ctx.inject === "function") {
      // 作用域注入：skills 服务可用时才注册 provider。
      ctx.inject(["skills"], (scopedCtx) => {
        scopedCtx.skills.registerProvider(create);
      });
      return;
    }
    if (ctx.skills !== undefined && typeof ctx.skills.registerProvider === "function") {
      ctx.skills.registerProvider(create);
    }
  } catch (error) {
    warn(`running-coach: 自带技能注册失败（检索工具不受影响）：${error.message}`);
  }
}

function apply(ctx, config) {
  const kbRoot = resolveKbRoot(config);
  const scoped = { kbRoot };
  for (const tool of [indexTool, searchTool, readTool, staleTool, addTool]) {
    ctx.tools.register({ ...tool, execute: (args) => tool.execute(args, scoped) });
  }
  for (const t of athleteTools(config)) ctx.tools.register(t);
  registerBundleSkills(ctx, config);
}

export { apply, inject, name };
