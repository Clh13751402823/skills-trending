/**
 * 中文翻译覆盖率检查
 *
 * 检查站点实际使用的 docs/data/skills.json 里，每个仓库是否都在
 * docs/data/zh-translations.json 有中文（description 或 problemSolved）。
 * 自动采集每 2 小时会加新仓库，但不会自动翻译；此脚本把缺口列出来，
 * 缺翻译时以非 0 退出，供 CI 报红 / 本地自检。
 *
 * 用法:
 *   node scripts/check-translations.js          # 缺就 exit 1，并打印清单
 *   node scripts/check-translations.js --json   # 机器可读 JSON
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_FILE = path.join(ROOT, "docs/data/skills.json");
const ZH_FILE = path.join(ROOT, "docs/data/zh-translations.json");

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (e) {
    console.error("读取失败: " + p + " — " + e.message);
    process.exit(2);
  }
}

const data = readJson(DATA_FILE);
const zh = readJson(ZH_FILE);
const all = Array.isArray(data.allSkills) ? data.allSkills : [];

const missing = all
  .filter((s) => {
    const e = zh[s.fullName];
    return !(e && (e.description || e.problemSolved));
  })
  .map((s) => s.fullName);

const total = all.length;
const covered = total - missing.length;

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ total, covered, missing }, null, 2));
} else {
  if (!missing.length) {
    console.log("中文覆盖: " + covered + "/" + total + "（完整）");
  } else {
    console.log("中文覆盖: " + covered + "/" + total + "，缺 " + missing.length + " 个");
    console.log("待翻译仓库：");
    missing.forEach((n) => console.log("  - " + n));
  }
}

process.exit(missing.length ? 1 : 0);
