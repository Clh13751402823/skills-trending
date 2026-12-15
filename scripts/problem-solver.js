/**
 * problemSolved 抽取模块（零依赖 · v2）
 *
 * 设计原则（对应需求约束）：
 *  1. 只从 README 原文抽「原句」，最多做清洗与轻微拼接，不做自由改写 → 杜绝编造。
 *  2. README 不可用 / 为空 / 置信度低于阈值时，回退为仓库 description 原文。
 *  3. 输出：problemSolved(≤120字) / problemSolvedSource / sourceSnippet(≤300字) / confidence。
 *
 * v2 相对 v1 的修正（基于真实 README 测试）：
 *  - 增加「定义句」识别：`X is a ... that ...` 这类自我介绍句权重最高，
 *    因为 README 的第一段几乎总是"这是什么、解决什么"。
 *  - 段首优先：每段只取前 2 句，避免抽到中段的技术细节。
 *  - 强负向过滤：维护声明（no longer maintained）、导航栏（Discord/Docs/Join）、
 *    徽章残留、分隔线、IMPORTANT 提示块。
 *  - 清洗加强：跨行 HTML、badge 行、分隔线一并清除。
 */

export const CONFIDENCE_THRESHOLD = 0.35;
const MAX_SOLVED_LEN = 120;
const MAX_SNIPPET_LEN = 300;
const MAX_SENTENCES = 3;

// ------------------------------------------------------------
// 清洗
// ------------------------------------------------------------

/** 单行清洗：去掉行内 markdown / HTML */
function cleanLine(line) {
  let s = line;
  s = s.replace(/`[^`\n]*`/g, " ");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  s = s.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, " ");
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  s = s.replace(/<[^<>]*>/g, " ");
  s = s.replace(/^#{1,6}\s*/gm, "");
  s = s.replace(/^\s*[-*+]\s+/gm, "");
  s = s.replace(/^\s*\d+\.\s+/gm, "");
  s = s.replace(/^\s*>\s?/gm, "");
  s = s.replace(/[*_~]/g, "");
  s = s.replace(/\|/g, " ");
  return s.trim();
}

/** 判断整行是否属于"噪音行"（徽章、分隔线、纯链接） */
function isNoiseLine(line) {
  const t = line.trim();
  if (!t) return true;
  if (/^([-*_=]\s*){3,}$/.test(t)) return true;                    // 分隔线
  if (/^\[!\[/.test(t)) return true;                                // 徽章
  if (/^!\[/.test(t)) return true;                                  // 图片
  if (/^<[^>]+>$/.test(t)) return true;                             // 纯标签
  if (/^\|.*\|$/.test(t)) return true;                              // 表格行
  if (/shields\.io|badge\.svg|img\.shields/i.test(t)) return true;
  if (/^<(img|source|p|div|br|a|picture|table|tr|td|h[1-6])\b/i.test(t)) return true; // 行首 HTML 标签（含跨行未闭合）
  // 纯链接行（如 "Docs · Discord · Join us"）
  const stripped = t.replace(/\[[^\]]*\]\([^)]*\)/g, "").replace(/[·|/\s\-–—•]/g, "");
  if (stripped.length === 0) return true;
  return false;
}

/** 最终闸门：结果里只要还残留 HTML / URL / 链接语法，就判废 */
function isGarbageOutput(text) {
  if (!text) return true;
  if (/[<>]/.test(text)) return true;                    // HTML 标签残片
  if (/https?:\/\//i.test(text)) return true;            // URL
  if (/!\[|\]\(/.test(text)) return true;                // markdown 链接/图片残片
  if (/\bsrc\s*=|\bhref\s*=|width=|height=/i.test(text)) return true;
  if (/^[a-z]/.test(text)) return true;                  // 小写开头 → 多半是句子碎片
  if (/^\s*[-*|#]/.test(text)) return true;              // 列表/表格残片
  return false;
}

/** 清洗整段：去围栏代码块 + 逐行过滤噪音 */
function cleanBody(raw) {
  if (!raw) return "";
  let s = String(raw);
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/```[\s\S]*?```/g, " ");
  s = s.replace(/~~~[\s\S]*?~~~/g, " ");
  const out = [];
  for (const line of s.split(/\r?\n/)) {
    if (isNoiseLine(line)) continue;
    const c = cleanLine(line);
    if (c) out.push(c);
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/** 按标题切章节 */
function splitSections(readme) {
  const lines = readme.split(/\r?\n/);
  const sections = [];
  let cur = { title: "", lines: [], order: 0 };
  let order = 0;
  for (const line of lines) {
    const m = line.match(/^(#{1,6})\s+(.*\S)\s*$/);
    if (m) {
      sections.push(cur);
      cur = { title: m[2].trim(), lines: [], order: ++order };
    } else {
      cur.lines.push(line);
    }
  }
  sections.push(cur);
  return sections.filter((s) => cleanBody(s.lines.join("\n")).length >= 20);
}

// ------------------------------------------------------------
// 章节权重
// ------------------------------------------------------------

const SECTION_RULES = [
  { re: /\bwhat\s*(is|are)\b|what'?s\s+this|about\b|overview|introduction|简介|是什么|介绍|概述/i, weight: 1.15 },
  { re: /\bwhy\b|motivation|the\s+problem|problem\b|background|为什么|动机|背景|问题|痛点/i, weight: 1.1 },
  { re: /\buse\s*cases?\b|when\s+to\s+use|scenarios?\b|用例|场景/i, weight: 0.9 },
  { re: /\bfeatures?\b|capabilities|功能|特性|能力/i, weight: 0.6 },
  { re: /\bkey\s+features?\b|highlights?\b|亮点/i, weight: 0.55 },
];

function scoreSectionTitle(title) {
  if (!title) return 0;
  let best = 0;
  for (const r of SECTION_RULES) if (r.re.test(title)) best = Math.max(best, r.weight);
  return best;
}

// ------------------------------------------------------------
// 句子切分与打分
// ------------------------------------------------------------

function splitSentences(text) {
  const out = [];
  let buf = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    buf += ch;
    if ("。！？!?".includes(ch)) { out.push(buf); buf = ""; }
    else if (ch === "." && (i + 1 >= text.length || /\s/.test(text[i + 1]))) { out.push(buf); buf = ""; }
  }
  if (buf.trim()) out.push(buf);
  return out.map((s) => s.trim()).filter(Boolean);
}

// 「定义句」：X is a/an ... / X are ... —— README 自我介绍的标准句式
const DEF_RE = /^[A-Za-z0-9_.\-]+\s+(is|are)\s+(a|an|the)?\s*\w/i;
const DEF_ALT_RE = /\b(is|are)\s+(a|an|the)\s+(powerful|simple|lightweight|fast|open[- ]source|free|complete|minimal|modular|modern|unified)?\s*\w+/i;

const VALUE_RE =
  /solve|solves|help(s)?\s+(you|me|teams?|developers?|users?)|enable(s)?\s+(you|developers?)|lets?\s+you|allows?\s+you|makes?\s+it\s+easy|without\s+(needing|having|writing)|automate|simplif|streamlin|reduce|avoid|eliminat|speed\s+up|save\s+(you\s+)?time|so\s+you\s+can|you\s+can\s+now|no\s+(more|longer)\s+need|解决|帮助|让|无需|不用|自动|避免|减少|简化|提升|省去|告别|再也不|可以/g;

// 强负向：这些句子一定不是"解决什么问题"
const HARD_NOISE = [
  /no\s+longer\s+(actively\s+)?maintained|read-only|deprecated|archived|unmaintained/i,
  /^(note|important|warning|disclaimer|tip)\b/i,
  /^\[!\[?/i,
  /^impor?tant\]/i,
  /^(docs?|discord|join\s+us|feature\s+requests|changelog|license|sponsors?|contributing|table\s+of\s+contents)\b/i,
  /^(npm|pip|yarn|pnpm|brew|git|docker|go|curl|cargo)\s+(i|install|add|get|run|clone)/i,
  /^(install|usage|quick\s*start|getting\s+started)\b/i,
  /discord\.gg|r\/\w+|slack\.com/i,
  /^\s*(see|read)\s+(the\s+)?(docs|documentation|wiki)/i,
  // 第一人称个人叙述：不是产品定位
  /^(i|we)\s+(have\s+been|was|am|built|created|wrote|used|think|believe|found)/i,
  /^(i'?ve|we'?ve|my|our)\s+\w+/i,
  // 功能列表式碎片：`Search: xxx Scrape: xxx Interact: xxx`
  /^[A-Z][a-z]+\s*:\s*\S+.*\s[A-Z][a-z]+\s*:\s*\S+/,
  // 无信息量的口语/感叹
  /^.{0,18}[.!?。！？]$/,
  /^\s*$/, // 空
];

function isHardNoise(sentence) {
  for (const re of HARD_NOISE) if (re.test(sentence)) return true;
  // 全是链接/符号
  const stripped = sentence.replace(/[·|/\-–—•\s]/g, "");
  if (stripped.length < 6) return true;
  return false;
}

function scoreSentence(sentence, sectionWeight, isFirstSentence) {
  let score = sectionWeight;
  const len = sentence.length;

  // 长度
  if (len < 25) score -= 0.6;
  else if (len < 40) score -= 0.1;
  else if (len <= 190) score += 0.25;
  else if (len <= 300) score += 0.1;
  else score -= 0.3;

  // 定义句加分（最强信号）
  if (DEF_RE.test(sentence) || DEF_ALT_RE.test(sentence)) score += 0.55;
  // 段首句加分
  if (isFirstSentence) score += 0.2;
  // 价值词
  const hits = (sentence.match(VALUE_RE) || []).length;
  score += Math.min(hits, 3) * 0.16;

  if (isHardNoise(sentence)) score -= 2.0;
  if (/^[A-Z0-9\s&!.,'"]+$/.test(sentence)) score -= 0.8;   // 全大写标题
  if (/[<>]/.test(sentence)) score -= 0.5;                  // 残留 HTML
  if (sentence.includes("---")) score -= 0.6;

  return score;
}

// ------------------------------------------------------------
// 截断
// ------------------------------------------------------------

function truncate(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastPunct = Math.max(
    cut.lastIndexOf("。"), cut.lastIndexOf("."), cut.lastIndexOf("！"),
    cut.lastIndexOf("？"), cut.lastIndexOf("；"), cut.lastIndexOf(";")
  );
  if (lastPunct >= Math.floor(max * 0.45)) return cut.slice(0, lastPunct + 1);
  return cut.slice(0, max - 1).replace(/[,，;；、\s]+$/, "") + "…";
}

// ------------------------------------------------------------
// 主函数
// ------------------------------------------------------------

export function solveProblem(readme, description) {
  const fallback = {
    problemSolved: truncate(String(description || "").trim(), MAX_SOLVED_LEN),
    problemSolvedSource: "description_fallback",
    sourceSnippet: "",
    confidence: 0,
  };

  if (!readme || readme.trim().length < 50) return fallback;

  const sections = splitSections(readme);
  const candidates = [];
  const firstSectionOrder = sections.length ? Math.min(...sections.map((s) => s.order)) : 0;

  for (const sec of sections) {
    const titleW = scoreSectionTitle(sec.title);
    const isFirstSection = sec.order === firstSectionOrder;
    const body = cleanBody(sec.lines.join("\n"));
    if (!body) continue;

    // 章节基础权重：明确命中标题规则 → 用规则权重；
    // 第一个章节即使无标题也给 0.9（README 开头通常就是自我介绍）
    let base = titleW > 0 ? titleW : (isFirstSection ? 0.9 : 0);
    if (base <= 0) continue;

    const sentences = splitSentences(body).slice(0, 4); // 每章只看前 4 句
    sentences.forEach((s, idx) => {
      if (isHardNoise(s)) return;
      candidates.push({
        text: s,
        score: scoreSentence(s, base, idx === 0),
        section: sec,
      });
    });
  }

  if (candidates.length === 0) return fallback;

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  if (top.score < 0.7) return fallback;

  // 拼接 1–3 句，总长 ≤120
  let problemSolved = top.text;
  for (const c of candidates) {
    if (c.text === top.text) continue;
    if (problemSolved.split(/(?<=[.!?。！？])\s+/).length >= MAX_SENTENCES) break;
    if (c.score < top.score - 0.5) break;
    const joined = problemSolved + " " + c.text;
    if (joined.length <= MAX_SOLVED_LEN) problemSolved = joined;
    else break;
  }
  problemSolved = truncate(problemSolved, MAX_SOLVED_LEN);
  if (!problemSolved || problemSolved.length < 12) return fallback;
  // 最终闸门：残留 HTML / URL / 链接残片 → 判废回退
  if (isGarbageOutput(problemSolved)) return fallback;

  // sourceSnippet：包含 top 句的连续原文，≤300
  let sourceSnippet = "";
  if (top.section) {
    const bodyClean = cleanBody(top.section.lines.join("\n"));
    const idx = bodyClean.indexOf(top.text);
    if (idx >= 0) {
      const start = Math.max(0, idx - 30);
      sourceSnippet = truncate(bodyClean.slice(start, idx + top.text.length + 100), MAX_SNIPPET_LEN);
    } else {
      sourceSnippet = truncate(bodyClean, MAX_SNIPPET_LEN);
    }
  }
  if (!sourceSnippet) sourceSnippet = truncate(cleanBody(readme.slice(0, 700)), MAX_SNIPPET_LEN);

  // 置信度
  let confidence = 0.25;
  confidence += Math.min(Math.max(top.score, 0), 2.0) * 0.28;   // 0 ~ 0.56
  if (DEF_RE.test(top.text) || DEF_ALT_RE.test(top.text)) confidence += 0.12;
  if ((top.text.match(VALUE_RE) || []).length > 0) confidence += 0.1;
  if (problemSolved.length >= 35 && problemSolved.length <= MAX_SOLVED_LEN) confidence += 0.07;
  if (sourceSnippet.length >= 50) confidence += 0.05;
  confidence = Math.min(0.95, Math.max(0, Number(confidence.toFixed(2))));

  if (confidence < CONFIDENCE_THRESHOLD) return fallback;

  return {
    problemSolved,
    problemSolvedSource: "ai_summary",
    sourceSnippet,
    confidence,
  };
}
