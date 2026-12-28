// @module dsh-running-coach/skill-provider
//
// 把插件包内 skills/ 目录下的技能通过 `ctx.skills.registerProvider()` 提供给 Harness，
// 使"安装插件 = 同时获得知识库 + 检索工具 + 回答协议技能"，无需再手工往
// 工作区或用户目录里放技能文件。
//
// 这是 `@deepseek-ai/dsh-skill` 公开的 provider 扩展点（`dsh-skill-filesystem` 只是它的
// 一个实现），契约要求：
//   provider.name                     —— 该 provider 在层内的唯一名，不能是保留名 "runtime"
//   provider.list(options)            —— 返回候选数组，或 { candidates, complete }
//   provider.get(candidate, options)  —— 用发现阶段的 locator 返回完整技能定义
// 候选必需字段：name / description / source / provider / rank / locator（name 必须匹配
// /^[a-z0-9]+(?:-[a-z0-9]+)*$/，provider 必须等于 provider.name，description 不能为空）
// 定义必需字段：name / description / source / provider / content
//
// invocation（调用策略）必须由 provider 自己给全：dsh-skill 只对 `skills.register()` 的
// 运行时技能补默认值，provider 候选缺 invocation 时会被原样透传到 summary，而
// dsh-tool-skill 发布目录时直接读 `skill.invocation.modelInvocable`——缺了就抛
// "Cannot read properties of undefined (reading 'modelInvocable')"，整轮直接失败。

import fs from "node:fs";
import path from "node:path";

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * 插件自带技能的优先级。
 * 与 `@deepseek-ai/dsh-skill` 的 BUNDLED_SKILL_RANK 一致（数字越大优先级越低）：
 * 项目 .dsh/skills(100) → runtime(250) → custom(300) → 用户目录(400/500) → 包内(600)。
 * 这样用户自己写的同名技能总能覆盖插件自带的版本。
 */
const BUNDLED_SKILL_RANK = 600;

/**
 * 插件自带技能的调用策略：既能被模型按目录/描述主动加载，也能被用户显式调用。
 * dsh-skill 不会给 provider 候选补这个默认值（只给 `skills.register()` 补），必须显式带上。
 */
const INVOCATION = Object.freeze({ modelInvocable: true, userInvocable: true });

/** 解析 SKILL.md 的 YAML frontmatter（只支持 `key: value` 单行子集，够用且不引入依赖）。 */
function parseSkillFile(text) {
  const normalized = text.replace(/^\uFEFF/, "");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(normalized);
  if (match === null) return undefined;
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(line);
    if (pair === null) continue;
    let value = pair[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    data[pair[1]] = value;
  }
  return { data, body: normalized.slice(match[0].length) };
}

/** 列出技能根目录下的候选文件：支持 `<name>/SKILL.md` 目录式与 `<name>.md` 扁平式。 */
function listSkillFiles(skillsDir) {
  let entries;
  try {
    entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) {
      const file = path.join(skillsDir, entry.name, "SKILL.md");
      if (fs.existsSync(file)) files.push(file);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      files.push(path.join(skillsDir, entry.name));
    }
  }
  return files;
}

/**
 * 创建技能 provider。
 * @param options.skillsDir 包内技能根目录的绝对路径。
 * @param options.providerName provider 名（必须唯一，不能是 "runtime"）。
 * @param options.source 候选的 source 标签，用于展示与排查。
 * @param options.rank 优先级，默认 BUNDLED_SKILL_RANK。
 * @param options.logger 可选日志器（ctx.logger）。
 */
function createSkillProvider(options) {
  const skillsDir = path.resolve(options.skillsDir);
  const providerName = options.providerName ?? "dsh-running-coach";
  const source = options.source ?? "dsh-running-coach";
  const rank = Number.isFinite(options.rank) ? options.rank : BUNDLED_SKILL_RANK;
  const logger = options.logger;

  const warn = (message) => {
    if (logger !== undefined && typeof logger.warn === "function") logger.warn(message);
  };

  /** 读取一个技能文件并转成候选；不合格则返回 undefined。 */
  const candidateFrom = (file) => {
    let parsed;
    try {
      parsed = parseSkillFile(fs.readFileSync(file, "utf8"));
    } catch (error) {
      warn(`running-coach: 无法读取技能文件 ${file}：${error.message}`);
      return undefined;
    }
    if (parsed === undefined) {
      warn(`running-coach: 技能文件缺少 frontmatter，已跳过：${file}`);
      return undefined;
    }
    const name = parsed.data.name;
    const description = parsed.data.description;
    if (typeof name !== "string" || !SKILL_NAME.test(name)) {
      warn(`running-coach: 技能名不合法（需为 kebab-case），已跳过：${file}`);
      return undefined;
    }
    if (typeof description !== "string" || description.trim() === "") {
      warn(`running-coach: 技能缺少 description，已跳过：${file}`);
      return undefined;
    }
    const candidate = {
      name,
      description,
      ...(typeof parsed.data.whenToUse === "string" && parsed.data.whenToUse.trim() !== ""
        ? { whenToUse: parsed.data.whenToUse }
        : {}),
      source,
      provider: providerName,
      invocation: INVOCATION,
      rank,
      locator: { path: file },
      path: file,
      resourceBase: { kind: "directory", path: path.dirname(file) },
    };
    return candidate;
  };

  return {
    name: providerName,

    list() {
      const candidates = [];
      for (const file of listSkillFiles(skillsDir)) {
        const candidate = candidateFrom(file);
        if (candidate !== undefined) candidates.push(candidate);
      }
      return { candidates, complete: true };
    },

    get(candidate) {
      const file = candidate?.locator?.path;
      if (typeof file !== "string") return undefined;
      // locator 由本 provider 生成，这里再确认没有越出技能目录。
      const resolved = path.resolve(file);
      const rootWithSep = skillsDir.endsWith(path.sep) ? skillsDir : skillsDir + path.sep;
      if (resolved !== skillsDir && !resolved.startsWith(rootWithSep)) {
        warn(`running-coach: 技能路径越界，已拒绝：${file}`);
        return undefined;
      }
      const parsed = parseSkillFile(fs.readFileSync(resolved, "utf8"));
      if (parsed === undefined) return undefined;
      const name = parsed.data.name;
      const description = parsed.data.description;
      if (typeof name !== "string" || !SKILL_NAME.test(name) || name !== candidate.name) return undefined;
      if (typeof description !== "string" || description.trim() === "") return undefined;
      return {
        name,
        description,
        ...(typeof parsed.data.whenToUse === "string" && parsed.data.whenToUse.trim() !== ""
          ? { whenToUse: parsed.data.whenToUse }
          : {}),
        source,
        provider: providerName,
        invocation: INVOCATION,
        content: parsed.body.trim(),
        path: resolved,
        resourceBase: { kind: "directory", path: path.dirname(resolved) },
      };
    },

    dispose() {},
  };
}

export { createSkillProvider, BUNDLED_SKILL_RANK, parseSkillFile, listSkillFiles };
