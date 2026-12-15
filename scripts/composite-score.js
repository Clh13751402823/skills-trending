/**
 * 综合分（compositeScore）计算模块（零依赖）
 *
 * 公式（需求给定）：
 *   raw = 0.45×log10(stars+1) + 0.25×normalized(starsPerDay)
 *       + 0.20×log10(forks+1) + 0.10×recencyScore
 *
 * 两个工程决策（需求里没写死，必须解释清楚）：
 *
 * 1. log10 必须做归一化。
 *    若直接相加，log10(1M)≈6 而 log10(100)≈2，仅 stars 一项就能拉开 1.8 分，
 *    其余三项加起来不到 1，"四维"会退化成"单维 stars 榜"。
 *    因此对 log10(stars+1)、log10(forks+1)、starsPerDay 都做 min-max 归一化，
 *    让四项落在同一量纲 [0,1]。
 *
 * 2. 缺失指标降权，不填 0。
 *    score = Σ(w_i × norm_i) / Σ(有效 w_i)
 *    即把缺失维度的权重剔除，剩余权重按比例重新归一。
 *    这样缺一项不会把总分直接砍掉 25%，而是"只看它有的那几项"。
 *
 * recencyScore：用 pushedAt（最后一次 push），不是 updatedAt。
 * updatedAt 会被 star 数变化触发，pushedAt 才是"代码还活着"的信号。
 * 一年未 push 归零，线性衰减。
 */

export const WEIGHTS = {
  stars: 0.45,
  starsPerDay: 0.25,
  forks: 0.2,
  recencyScore: 0.1,
};

/** 新鲜度：一年内线性衰减到 0 */
export function recencyFromPushedAt(pushedAt, now = new Date()) {
  if (!pushedAt) return null;
  const t = new Date(pushedAt).getTime();
  if (!Number.isFinite(t)) return null;
  const days = (now.getTime() - t) / 86400000;
  if (days <= 0) return 1;
  const ONE_YEAR = 365;
  if (days >= ONE_YEAR) return 0;
  return 1 - days / ONE_YEAR;
}

function log10p1(v) {
  return Math.log10(Math.max(0, Number(v) || 0) + 1);
}

/** min-max 归一化到 [0,1]；全体无区分度（max===min）时记 0，避免白送分 */
function normalize(values) {
  const nums = values.map((v) => (Number.isFinite(v) ? v : null));
  const valid = nums.filter((v) => v !== null);
  if (valid.length === 0) return nums.map(() => null);
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  if (max === min) return nums.map((v) => (v === null ? null : 0));
  return nums.map((v) => (v === null ? null : (v - min) / (max - min)));
}

/**
 * 计算全部仓库的综合分（需要全体参与归一化，所以是批量接口）。
 * @param {Array} skills 每个元素至少含 fullName / stars / forks / starsPerDay / pushedAt
 * @param {Date}  now
 * @returns 原数组副本，附加 compositeScore(0–1) / compositeUnknown(string[])
 */
export function computeAllComposite(skills, now = new Date()) {
  if (!Array.isArray(skills) || skills.length === 0) return [];

  const starsLog = skills.map((s) => log10p1Safe(s.stars));
  const forksLog = skills.map((s) => log10p1Safe(s.forks));
  const spdRaw = skills.map((s) => (Number.isFinite(s.starsPerDay) ? s.starsPerDay : null));
  const recency = skills.map((s) => recencyFromPushedAt(s.pushedAt, now));

  const starsNorm = normalize(starsLog);
  const forksNorm = normalize(forksLog);
  const spdNorm = normalize(spdRaw);

  return skills.map((s, i) => {
    const dims = {
      stars: { w: WEIGHTS.stars, n: starsNorm[i] },
      starsPerDay: { w: WEIGHTS.starsPerDay, n: spdNorm[i] },
      forks: { w: WEIGHTS.forks, n: forksNorm[i] },
      recencyScore: { w: WEIGHTS.recencyScore, n: recency[i] },
    };

    let weightedSum = 0;
    let effectiveWeight = 0;
    const unknown = [];
    for (const [key, d] of Object.entries(dims)) {
      if (d.n === null || d.n === undefined || !Number.isFinite(d.n)) {
        unknown.push(key);
        continue;
      }
      weightedSum += d.w * d.n;
      effectiveWeight += d.w;
    }

    const score = effectiveWeight > 0 ? weightedSum / effectiveWeight : 0;
    return {
      ...s,
      compositeScore: Number(score.toFixed(4)),
      compositeUnknown: unknown,
    };
  });
}

function log10p1Safe(v) {
  return log10p1(v);
}
