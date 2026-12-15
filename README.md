# SkillTrends

> 发现、追踪、探索 GitHub 上最热门的 Agent Skills 仓库。
> Discover, track, and explore the most popular Agent Skills repositories on GitHub.

[English](#english) | [中文](#中文)

---

## 中文

### 简介

SkillTrends 是一个专门用于追踪 GitHub 上 Agent Skills 生态的开源项目。自动采集、排名、展示 Claude Skills、MCP Servers、AI Agent 工具等相关仓库的数据，帮助开发者快速发现优质 Skills 资源。

### 功能特性

- **综合分排名** — 四维加权（星数 0.45 / 日增 0.25 / Fork 0.20 / 新鲜度 0.10），同时保留 Stars、Forks、日增三维切换
- **解决什么问题** — 每个 skill 用 1–3 句说清它解决什么问题（基于 README 原文抽取，可查看依据片段与置信度）
- **全文搜索** — 支持按仓库名、描述、Topic 搜索
- **分类浏览** — 10 大分类（Coding & Dev / AI & ML / DevOps / Web / Mobile 等）
- **趋势可视化** — Canvas 绘制的 30 天 Stars 增长曲线
- **仓库详情** — 指标卡片 + 趋势图 + 同类推荐 + README 预览
- **双语支持** — 中文 / English 一键切换，全站 i18n
- **管理后台** — 查看数据状态、触发更新、管理 GitHub Actions 定时任务
- **零外部依赖** — 纯 HTML/CSS/JS，无 CDN，无框架，离线可用

### 技术栈

| 层面 | 技术 |
|---|---|
| 前端 | 纯 HTML5 + CSS3 + Vanilla JS（零依赖） |
| 图表 | Canvas API 自绘（无 Chart.js） |
| 数据 | GitHub Search API（免 Token 60次/h，认证后 5000次/h） |
| 部署 | 静态站点，Vercel / GitHub Pages / 任意静态托管 |
| 自动化 | GitHub Actions，每 2 小时（UTC 整点）自动采集 |

### 本地运行

```bash
# 克隆仓库
git clone https://github.com/tomatolei/skills-trending.git
cd skills-trending

# 采集最新数据（需要网络，GitHub API 有速率限制）
node scripts/fetch-skills.js

# 启动本地预览（任意静态服务器均可）
npx serve docs
# 或
python3 -m http.server 3000 -d docs
```

### 数据结构

```
docs/data/skills.json
{
  "meta": { "updatedAt": "...", "version": "1.1", "compositeWeights": {...} },
  "stats": { "totalSkills": 450, "totalStars": 4788595, ... },
  "categories": [ { "name": "Coding & Dev", "count": 323, ... } ],
  "comprehensive": [ ... ],   // Top 50 by compositeScore（默认排序）
  "mostStarred": [ ... ],   // Top 50 by stars
  "mostDownloaded": [ ... ],  // Top 50 by forks
  "risingFast": [ ... ],      // Top 50 by starsPerDay
  "allSkills": [ ... ]        // 全量仓库数据
}
```

每个仓库对象除原有字段外，还包含 `problemSolved` 四个字段：

| 字段 | 含义 |
|---|---|
| `problemSolved` | 1–3 句、≤120 字，回答"这个 skill 解决什么问题" |
| `problemSolvedSource` | `ai_summary`（由 README 原文抽取）或 `description_fallback`（回退到仓库描述） |
| `sourceSnippet` | 生成摘要所依据的 README 原文片段，≤300 字 |
| `confidence` | 0–1，抽取置信度；低于阈值时回退 |

**抽取原则：只从 README 原文抽句，不做自由生成。** 优先取 What / Why / Features / Use cases 等章节里的句子，并对定义句（`X is a ...`）加权。README 不可用、为空、或置信度低于 `0.35` 时，回退为仓库 `description` 原文并标记 `description_fallback`，绝不编造。

> 说明：`ai_summary` 是字段命名约定（表示"由 README 内容得出"），实现为**零依赖的规则抽取**，不调用任何大模型。抽取结果会缓存到 `data/problem-cache.json`，以 `pushedAt` 判断失效，README 未更新时不重复请求，节省 API 额度。

### 综合分口径

```
compositeScore = 0.45×norm(log10(stars+1))
               + 0.25×norm(starsPerDay)
               + 0.20×norm(log10(forks+1))
               + 0.10×recencyScore
```

| 字段 | 含义 |
|---|---|
| `compositeScore` | 0–1，四维加权综合分 |
| `compositeUnknown` | 缺失的维度名数组，如 `["starsPerDay"]` |

**两个关键处理：**

1. **各维度先做 min-max 归一化。** 若直接相加，`log10(1M)≈6` 而 `log10(100)≈2`，光 stars 一项就能拉开 1.8 分，其余三项加起来不到 1，"四维"会退化成"单维 stars 榜"。
2. **缺失指标降权，不填 0。** 公式实际为 `Σ(w_i × norm_i) / Σ(有效 w_i)`，即剔除缺失维度后对剩余权重重新归一，缺一项不会把总分直接砍掉 25%。

`recencyScore` 用 `pushedAt`（最后一次 push，代表代码还活着）而非 `updatedAt`（会被 star 变化触发），一年内线性衰减到 0。

算法有 6 条单元测试覆盖（`scripts/composite-score.test.mjs`），跑法：`node --test scripts/composite-score.test.mjs`。

### 自动采集

项目已配置 GitHub Actions（`.github/workflows/fetch-skills.yml`），每 2 小时自动运行采集脚本，并把更新后的数据 commit 回仓库。

手动触发：进入仓库 **Actions** 标签页 → 选择 **Skill Data Fetch (every 2 hours)** → **Run workflow**

#### 关于定时，有三件事要知道

1. **cron 用 UTC，不认本地时区。** 配置写的是 `0 */2 * * *`，即 UTC 的 00:00、02:00、04:00…… 北京时间是 UTC+8，所以对应北京时间的 08:00、10:00、12:00……（偶数整点）。
2. **GitHub 不保证准点。** 高峰期普遍延迟 5–30 分钟，偶发延迟更久；被延迟的任务不会补跑，也不会累计。所以"每 2 小时"是平均节奏，不是精确到分的承诺。
3. **日内历史快照只保留最后一次。** `data/history/` 按日期命名（`YYYY-MM-DD.json`），一天内跑 12 次会互相覆盖，只留下当天最后一轮。增长率仍是"今天 vs 昨天"的口径，日内波动不单独留存。

### 部署

#### Vercel（推荐）

1. 导入仓库 `tomatolei/skills-trending`
2. 设置 **Output Directory** 为 `docs`
3. 点击 Deploy

#### GitHub Pages

1. 进入仓库 **Settings** → **Pages**
2. **Source**: Deploy from a branch
3. **Branch**: `main`，目录选 `/docs`
4. 保存后访问 `https://tomatolei.github.io/skills-trending`

---

## English

### Introduction

SkillTrends is an open-source project dedicated to tracking the Agent Skills ecosystem on GitHub. It automatically collects, ranks, and displays data from repositories related to Claude Skills, MCP Servers, AI Agent tools, and more — helping developers quickly discover high-quality Skills resources.

### Features

- **Multi-dimensional Rankings** — Real-time rankings by Stars, Forks, and daily growth rate
- **Full-text Search** — Search by repo name, description, or topics
- **Category Browsing** — 10 categories (Coding & Dev / AI & ML / DevOps / Web / Mobile, etc.)
- **Trend Visualization** — 30-day Stars growth chart drawn with Canvas API
- **Repository Details** — Metrics cards + trend chart + similar recommendations + README preview
- **Bilingual** — One-click switch between Chinese / English, full-site i18n
- **Admin Dashboard** — View data status, trigger updates, manage GitHub Actions schedules
- **Zero Dependencies** — Pure HTML/CSS/JS, no CDN, no frameworks, works offline

### Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Vanilla HTML5 + CSS3 + JS (zero dependencies) |
| Charts | Canvas API (no Chart.js) |
| Data | GitHub Search API (60 req/h unauthenticated, 5000 req/h authenticated) |
| Deployment | Static site — Vercel / GitHub Pages / any static host |
| Automation | GitHub Actions, every 2 hours at UTC |

### Run Locally

```bash
# Clone the repo
git clone https://github.com/tomatolei/skills-trending.git
cd skills-trending

# Collect latest data (requires network, GitHub API rate limited)
node scripts/fetch-skills.js

# Start local preview (any static server works)
npx serve docs
# or
python3 -m http.server 3000 -d docs
```

### Data Structure

```
docs/data/skills.json
{
  "meta": { "updatedAt": "...", "version": "1.0" },
  "stats": { "totalSkills": 450, "totalStars": 4788595, ... },
  "categories": [ { "name": "Coding & Dev", "count": 323, ... } ],
  "mostStarred": [ ... ],   // Top 50 by stars
  "mostDownloaded": [ ... ],  // Top 50 by forks
  "risingFast": [ ... ],      // Top 50 by starsPerDay
  "allSkills": [ ... ]        // Full repository data
}
```

### Automated Data Collection

The project includes a GitHub Actions workflow (`.github/workflows/fetch-skills.yml`) that runs every 2 hours to collect fresh data and auto-commit the results back to the repository.

Manual trigger: Go to the **Actions** tab → select **Skill Data Fetch (every 2 hours)** → **Run workflow**

#### Three things to know about the schedule

1. **Cron is UTC, not local time.** The schedule is `0 */2 * * *`, i.e. UTC 00:00, 02:00, 04:00… Beijing time is UTC+8, so these land at 08:00, 10:00, 12:00… local time.
2. **GitHub does not guarantee on-time execution.** Delays of 5–30 minutes are normal at peak, occasionally longer. Delayed runs are not back-filled or accumulated, so "every 2 hours" describes the average cadence, not a minute-accurate promise.
3. **Only the last intraday snapshot survives.** `data/history/` is named by date (`YYYY-MM-DD.json`), so the 12 runs per day overwrite each other and only the final run of the day is kept. Growth rate stays a day-over-day comparison; intraday movement is not retained separately.

### Deployment

#### Vercel (Recommended)

1. Import repo `tomatolei/skills-trending`
2. Set **Output Directory** to `docs`
3. Click Deploy

#### GitHub Pages

1. Go to repo **Settings** → **Pages**
2. **Source**: Deploy from a branch
3. **Branch**: `main`, select `/docs` folder
4. Save, then visit `https://tomatolei.github.io/skills-trending`

---

## 项目结构 / Project Structure

```
skills-trending/
├── docs/
│   ├── index.html          # 首页 / Home
│   ├── ranking.html        # 排行榜 / Rankings
│   ├── detail.html        # 仓库详情 / Repository Detail
│   ├── admin.html         # 管理后台 / Admin Dashboard
│   └── data/
│       └── skills.json    # 采集数据 / Collected Data
├── scripts/
│   ├── fetch-skills.js   # 数据采集脚本 / Data Collection Script
│   └── inject-superpowers.cjs  # 手动注入脚本 / Manual Injection Script
├── data/
│   ├── skills.json        # 源数据（同 docs/data/）/ Source Data
│   └── history/         # 每日快照 / Daily Snapshots
└── .github/
    └── workflows/
        └── fetch-skills.yml  # 自动采集定时任务 / Auto-collection Cron
```

## 许可证 / License

MIT © 2026 SkillTrends Contributors

## 贡献 / Contributing

欢迎提交 Issue 和 PR！/ Issues and PRs are welcome!

- 报告 Bug：请附上截图和数据 / Report bugs with screenshots and data
- 新增数据源：修改 `scripts/fetch-skills.js` 的 `SEARCH_QUERIES` / Add data sources via `SEARCH_QUERIES`
- 新功能建议：开 Issue 讨论 / New feature? Open an Issue first

---

<p align="center">
  SkillTrends © 2026 · Data from <a href="https://github.com">GitHub API</a>
</p>
