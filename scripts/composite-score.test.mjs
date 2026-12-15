/**
 * 综合分（compositeScore）测试 — TDD 红阶段
 *
 * 口径定义（需求 + 工程判断）：
 *   raw = 0.45×norm(log10(stars+1)) + 0.25×norm(starsPerDay)
 *       + 0.20×norm(log10(forks+1)) + 0.10×recencyScore
 *
 * 两个关键决策：
 *  1. log10 结果必须在全体内做 min-max 归一化，否则 stars 项会压倒其余三项，
 *     "四维排序"会退化成"单维 stars 排序"。
 *  2. 缺失指标不填 0，而是把该维度权重剔除后对剩余有效权重重新归一：
 *     score = Σ(w_i × norm_i) / Σ(有效 w_i)
 */
import { test } from "node:test";
import assert from "node:assert";
import { computeAllComposite, recencyFromPushedAt } from "../scripts/composite-score.js";

test("全指标齐全时，分数落在 0–1 且 stars 高的分更高", () => {
  const skills = [
    { fullName: "a/big", stars: 100000, forks: 10000, starsPerDay: 50, pushedAt: "2026-12-14T00:00:00Z" },
    { fullName: "c/small", stars: 100, forks: 10, starsPerDay: 0.1, pushedAt: "2026-12-14T00:00:00Z" },
  ];
  const out = computeAllComposite(skills);
  const big = out.find((s) => s.fullName === "a/big");
  const small = out.find((s) => s.fullName === "c/small");
  assert.ok(big.compositeScore > small.compositeScore, "大仓库综合分应更高");
  assert.ok(big.compositeScore <= 1 && big.compositeScore >= 0);
  assert.equal(big.compositeUnknown.length, 0, "指标齐全不应有未知标记");
});

test("starsPerDay 缺失 → 降权而非填 0，分数不被拉低到 0", () => {
  const skills = [
    { fullName: "x/a", stars: 50000, forks: 5000, starsPerDay: null, pushedAt: "2026-12-14T00:00:00Z" },
    { fullName: "y/b", stars: 1000, forks: 100, starsPerDay: 5, pushedAt: "2026-12-14T00:00:00Z" },
  ];
  const out = computeAllComposite(skills);
  const missing = out.find((s) => s.fullName === "x/a");
  assert.ok(missing.compositeScore > 0, "缺失指标不应导致 0 分");
  assert.ok(Array.isArray(missing.compositeUnknown), "应标记未知维度");
  assert.ok(missing.compositeUnknown.includes("starsPerDay"), "未知维度应包含 starsPerDay");
});

test("pushedAt 缺失 → recencyScore 记为未知", () => {
  const skills = [
    { fullName: "p/q", stars: 1000, forks: 100, starsPerDay: 1, pushedAt: null },
    { fullName: "r/s", stars: 2000, forks: 200, starsPerDay: 2, pushedAt: "2026-12-14T00:00:00Z" },
  ];
  const out = computeAllComposite(skills);
  const noPush = out.find((s) => s.fullName === "p/q");
  assert.ok(noPush.compositeUnknown.includes("recencyScore"), "应标记 recencyScore 未知");
});

test("recencyFromPushedAt：越新越高，一年前归零", () => {
  const now = new Date("2026-12-15T00:00:00Z");
  const fresh = recencyFromPushedAt("2026-12-15T00:00:00Z", now);
  const monthAgo = recencyFromPushedAt("2026-11-15T00:00:00Z", now);
  const yearAgo = recencyFromPushedAt("2025-12-15T00:00:00Z", now);
  assert.ok(fresh > monthAgo && monthAgo > yearAgo, "新鲜度应单调递减");
  assert.equal(yearAgo, 0, "一年前应为 0");
  assert.ok(fresh <= 1 && fresh >= 0);
});

test("值为 0 不算缺失；只有真正缺的维度才计入未知", () => {
  // stars:0 / forks:0 是「已知但为零」，不是缺失；
  // 只有 starsPerDay 与 pushedAt 为 null，才是真缺失。
  const skills = [{ fullName: "n/z", stars: 0, forks: 0, starsPerDay: null, pushedAt: null }];
  const out = computeAllComposite(skills);
  assert.equal(out[0].compositeScore, 0);
  assert.equal(out[0].compositeUnknown.length, 2);
  assert.ok(out[0].compositeUnknown.includes("starsPerDay"));
  assert.ok(out[0].compositeUnknown.includes("recencyScore"));
});

test("空数组不崩", () => {
  assert.deepEqual(computeAllComposite([]), []);
});
