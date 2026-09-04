# Git.Top 竞品分析与 90 天优化计划

日期：2026-09-02
范围：开源项目发现、MCP 目录、Agent-native 选型、质量与信任工具

## 一、结论先行

Git.Top 不应与 GitHub 比仓库数量，也不应与 Glama 比 MCP server 数量。最有价值的定位是：

> **开源项目的决策层：在添加依赖、选择框架或开始写代码前，帮助 Agent 找到项目、评估适配性、比较替代品，并给出带证据的推荐。**

一句话区分：

> GitHub 告诉你有什么；MCP 目录告诉你能接什么；Git.Top 告诉你该选什么、为什么，以及证据在哪里。

## 二、当前基线

截至 2026-09-02，Git.Top 的公开生产基线为：

| 指标 | 当前值 | 解读 |
| --- | ---: | --- |
| D1-backed 项目 | 1,205 | 覆盖 13 个分类，适合高意图选型，不追求全 GitHub 覆盖 |
| MCP server 项目 | 340 | 另有 59 个 collection，collection 不应当被当成可直接安装的运行时 |
| MCP full/core 工具 | 21 / 5 | core profile 适合首次接入，full profile 适合深度图谱和治理 |
| Release score | 100 | 发布闸门健康，不等于项目质量 |
| Data trust score | 96 | 当前数据可信度较高，但仍受长尾 freshness 和分类复核影响 |
| 热门项目 48h freshness | 120/120 | 热门层达到目标，应继续保护 |
| 全量 corpus freshness | 约 83.7% | 低于 95% 目标，约 199 个项目需要处理 |
| 推荐评测 | top-1 92.9%，top-3 100% | coding-agent 与 prompt-tooling 存在已知 top-1 miss |
| GitHub 仓库采用信号 | 0 stars / 0 forks | 不能把仓库热度当成产品采用率 |

这些指标必须继续通过 `/api/trust`、`/api/benchmark`、`/api/quality` 和 `/api/sync/status` 读取；文档中的静态数字只用于本次决策快照。

## 三、竞品分层

### 1. 数据与入口层

| 竞品 | 主要强项 | Git.Top 不应正面竞争的点 | Git.Top 可切入的空位 |
| --- | --- | --- | --- |
| GitHub | 最大代码、Issue、PR、工作流和生态流量；有官方 GitHub MCP Server | 仓库规模、原始协作数据和默认入口 | 在 GitHub 数据之上提供跨项目决策、替代品、部署和信任解释 |
| OSSInsight | GitHub 生态分析和趋势 | 数据广度、历史分析和品牌认知 | 面向 Agent 的项目选择、约束匹配和下一步动作 |
| Ecosyste.ms | 多生态包、仓库、依赖和事件数据 | 跨生态覆盖和底层数据规模 | 将 GitHub 项目知识整理成可执行的选型工作流 |
| Hugging Face | 模型、数据集和 Spaces 的垂直发现 | 模型资产数量和社区心智 | AI 工程项目、MCP、部署目标和替代关系 |

### 2. MCP 目录与分发层

| 竞品 | 公开信号 | 对 Git.Top 的启示 |
| --- | --- | --- |
| Glama | 约 81,662 个 MCP server，强调安全、兼容性、易用性扫描 | 数量和扫描是目录优势；Git.Top 应把 MCP 作为项目决策的一部分，并补安装/健康证据 |
| MCP Market | 约 45,820 个 server | 需要更清楚地解释“目录条目”与“可采用项目”的差异 |
| MCP.directory | 2,303 servers、9,291 skills、1,907 publishers、12 clients，一键安装 | 分发入口和客户端安装是 P1，不应只提供 API 文档 |
| 官方 MCP Registry | 官方命名、版本和远程 server 分发 | 保持 Registry、Smithery、Glama 等渠道的统一版本和审计记录 |
| MCP.so / MCP Market 等 | 搜索、分类、配置复制 | Git.Top 应输出带来源和风险的配置，而不是只复制 server 名称 |

### 3. 项目目录与替代品层

| 竞品 | 主要强项 | Git.Top 的差异化 |
| --- | --- | --- |
| AgentIndex | 精选工具、比较、替代品、CLI 安装 | Git.Top 的 REST/MCP/GRP、Trust Gate、图谱和 Cloudflare 适配更完整 |
| opensource.builders | 开源项目目录和发现 | Git.Top 面向 AI 工程选型，提供分类证据和部署约束 |
| Open Source Alternatives / LibHunt | 替代品、相似项目和生态导航 | Git.Top 需要说明迁移缺口、成本和验证步骤，不能只给相似度 |

### 4. Agent-native 决策工具

| 竞品 | 主要能力 | Git.Top 应吸收的能力 |
| --- | --- | --- |
| wheel-hub | popularity、momentum、maintenance、trust 评分，并给 adopt/adapt/inspect/avoid | 让分数对应明确的采用动作，并保留证据边界 |
| reuse-before-generate | Agent 开始构建前搜索 GitHub、GitLab、npm、PyPI、crates.io、Hacker News | 把“先查已有项目”变成写代码前的默认工作流 |
| AI Open Source Radar | 排名、趋势、需求匹配、比较、替代品、技术栈组合，区分 verified/unknowns/risks | 继续强化未知项、风险和组合决策，而不是只优化排名 |
| MCPExplorer / disvr | MCP 审查、风险标签、信任评分、语义匹配、成本效率、可靠性排序 | 把健康、成本、可用性和运行时结果纳入后续独立验证层 |

### 5. 健康与信任评分层

| 竞品 | 主要能力 | Git.Top 的差距 |
| --- | --- | --- |
| deps.dev | 包依赖、版本和供应链信息 | Git.Top 目前没有独立依赖健康信号 |
| Snyk | 漏洞、依赖和安全风险 | Git.Top 目前仅有 GitHub 元数据和规则推导，不应声称完成安全扫描 |
| OpenSSF Scorecard | 开源供应链安全实践评分 | 需要后续接入外部安全证据，并保留来源和更新时间 |

## 四、SWOT

### Strengths

- REST、OpenAPI、MCP、GRP、Agent Map、Trust Gate 和人类页面在同一个 Cloudflare Worker 中统一提供。
- 推荐、项目详情、替代品、比较、图谱、部署和 Cloudflare readiness 已形成连续决策链。
- `metadata.source`、`require_d1`、`snapshot_id`、证据、风险、置信度和更新时间字段较完整。
- 跨项目关系、部署目标、依赖、use case 和 Cloudflare 适配有机会形成长期数据资产。

### Weaknesses

- 覆盖规模显著小于 GitHub、Ecosyste.ms 和大型 MCP 目录。
- 全量 corpus freshness 仍低于 95% 目标，热门层与长尾层之间存在落差。
- 当前评分主要来自 GitHub 数据和 Git.Top 规则，尚未系统加入安装成功、MCP liveness、延迟、运行时兼容和真实采用结果。
- 图谱与替代品以启发式推导为主，迁移证据和成本说明不足。
- 公开采用率、自然流量和客户端分发仍弱，不能只依赖技术表面完整度。

### Opportunities

- 抢占“写代码前先查已有开源项目”的 Agent 默认动作。
- 以 Cloudflare Workers、MCP、coding-agent 和 RAG 作为高意图切入口，而不是做通用目录。
- 通过独立验证信号、维护者认领和反馈闭环建立可信度护城河。
- 将图谱转成迁移路径，说明约束、缺口、迁移成本和验证顺序。

### Threats

- GitHub 直接把仓库数据和 MCP 能力整合，可能压缩通用项目发现空间。
- Glama、MCP.directory 等目录拥有更大条目数和分发流量。
- 评分若没有独立证据，容易被用户视为另一种不可解释的排名。
- 外部目录和客户端发布受身份、审核和平台政策影响，无法完全由 Worker 控制。

## 五、优化原则

1. **Trust Gate 先行**：所有高置信度路径先检查来源、D1、同步、hot/whole corpus freshness、release score、data trust 和风险级别。
2. **证据优先于文案**：每个推荐结论都要能指出来源字段、验证时间、未知项和下一步验证动作。
3. **精确意图与浏览分离**：不要为了扩大召回而破坏 owner/repo、项目名和明确约束的精确排名。
4. **把未知写出来**：没有执行安装、安全或 MCP 健康探针时，返回 `not_run`，不返回“已验证”。
5. **图谱服务迁移**：替代关系必须进一步表达共享能力、缺口、风险、成本和验证步骤。
6. **保持 Worker 单一运行时**：新增能力优先复用现有 D1、GitHub sync、REST、MCP 和治理任务。

## 六、90 天执行计划

### P0：证据护城河（第 1-30 天）

目标：让 Agent 能区分 GitHub 观察值、Git.Top 推导值和尚未运行的独立探针。

本轮已落地：

- 项目响应新增统一 `verification` 包，包含 license、documentation、activity、runtime、install、security、MCP 信号。
- 每个信号带 `status`、`evidence`、`source`；安装、安全和 MCP 运行探针没有执行时明确为 `not_run`。
- `verification.coverage` 和 `next_steps` 让 Agent 能直接知道证据覆盖率和下一步动作。
- 项目、推荐、替代品、评分和图谱的 normalized evidence 继续引用该包。

后续工作：

- 增加受控的安装/构建 smoke probe，记录命令、运行时、耗时、退出码和验证时间。
- 对 MCP 项目增加 liveness、工具发现、首个调用和错误行为探针。
- 接入许可证文件、依赖风险和 OpenSSF/deps.dev 等外部证据，所有外部证据必须带 URL、时间和来源。

验收指标：

- 100% 项目响应含 verification contract。
- 0 个响应把未运行的安装、安全或 MCP 探针标记为 verified。
- 独立探针覆盖的项目必须能通过 `source` 和 `last_verified_at` 回溯。

### P0：新鲜度分层（第 1-30 天）

目标：把热门项目保护和全量 corpus 修复拆开管理。

当前实现：

- `/api/trust` 和 `/api/sync/status` 已分别公开 hot-project 与 whole-corpus SLO。
- hot tier 目标为 48 小时内至少 95% 新鲜；whole corpus 按 tier policy 计算。
- 同步调度已支持 hot/warm/cold 优先级、容量和 headroom。

下一步：

- 公开两套 SLO 的周趋势，而非只看单次快照。
- 将约 199 个 stale 长尾项目按影响分数、分类重要性和访问量分批清理。
- 为搜索和推荐结果显示候选集 freshness scope，避免把候选子集误读成全库 freshness。

验收指标：

- hot freshness 持续 `>=95%`，热门项目不因长尾修复回退。
- whole corpus 在 30 天内从约 83.7% 提升到 `>=95%`。
- stale 高可见项目 review queue 为 0，失败同步有可追踪任务。

### P1：图谱到迁移路径（第 15-45 天）

本轮已落地：

- focused graph 新增 `migration_paths`，逐条说明共享信号、缺口、迁移风险、估计成本和验证步骤。
- 路径使用启发式标签，并在 evidence/caveats 中明确“不是 drop-in compatibility 证明”。

下一步：

- 从 README/API 示例、包名、配置格式和真实安装探针中提取迁移证据。
- 对常见组合提供迁移 recipe，例如 LangChain -> LangGraph、MCP server -> Cloudflare Workers、Python -> TypeScript。
- 记录维护者或用户反馈的迁移成功/失败结果，作为独立 adoption signal。

验收指标：

- 重点替代关系 80% 有至少一条可执行验证步骤。
- 高风险迁移不会被渲染为低风险默认推荐。
- 图谱、替代品和 compare 的风险字段含义一致。

### P1：分发与首次价值（第 30-60 天）

- 保持官方 MCP Registry、Smithery、Glama 和 Claude Code marketplace 的版本一致。
- 增加 Cursor、VS Code、Codex、Claude Code 的可复制安装片段，但只标记有真实客户端证据的状态。
- 提供 `npx`、TypeScript 和 Python SDK/薄客户端，首个调用默认走 core profile。
- 在 `/connect` 和 `/distribution.json` 记录渠道、版本、验证时间、listing URL 和失败原因。

验收指标：

- 至少 5 个客户端拥有初始化、工具发现、首个调用和错误行为的 dated evidence。
- 首次连接到第一个有用结果的成功率可由 adoption analytics 读取。
- 任何外部目录条目都能回链 `/connect` 并保留来源归因。

### P2：维护者反馈与商业化边界（第 60-90 天）

- 推出项目认领和维护者反馈，但所有变更先进入 proposal/review 队列。
- 允许维护者补充安装方式、运行时、许可证和替代关系证据。
- 商业化优先考虑私有索引、团队选型报告、API 配额和审计导出，不做付费排名。

验收指标：

- 反馈提案可审计、可回滚，不直接覆盖生成数据。
- 项目认领不会改变公开排名，除非经过统一证据规则和评测。

## 七、对外 API 契约

### 项目验证包

项目卡和 normalized evidence 暴露：

```json
{
  "verification": {
    "schema_version": "git-top.verification.v1",
    "overall_status": "partial",
    "observed_at": "2026-09-02T00:00:00.000Z",
    "signals": {
      "license": { "status": "observed", "source": "github_metadata", "evidence": ["project.license"] },
      "documentation": { "status": "observed", "source": "github_metadata", "evidence": ["project.description"] },
      "activity": { "status": "observed", "source": "github_metadata", "evidence": ["project.pushed_at", "metrics.recent_push_days"] },
      "runtime": { "status": "inferred", "source": "git_top_heuristic", "evidence": ["agent_card.deployment"] },
      "install": { "status": "not_run", "source": "git_top_runtime", "evidence": ["installation probe is not enabled"] },
      "security": { "status": "not_run", "source": "git_top_runtime", "evidence": ["dependency/security scan is not enabled"] },
      "mcp": { "status": "not_applicable", "source": "git_top_runtime", "evidence": ["project is not classified as mcp_server"] }
    },
    "coverage": { "observed": 3, "inferred": 1, "not_run": 2, "unknown": 0 },
    "next_steps": ["Run an installation/build probe before production adoption."]
  }
}
```

状态含义：

- `observed`：来自 GitHub 元数据或已记录的直接观察值。
- `inferred`：Git.Top 根据分类、部署和项目文本推导，不能当作独立验证。
- `not_run`：能力适用，但当前没有执行独立探针。
- `not_applicable`：该信号不适用于当前项目。
- `unknown`：所需输入缺失或无法判断。

### 图谱迁移路径

focused graph 的 `migration_paths` 是启发式决策辅助，不是兼容性承诺：

```json
{
  "migration_paths": [
    {
      "from": "cloudflare/agents",
      "to": "langchain-ai/langgraph",
      "compatibility": "medium",
      "estimated_cost": "medium",
      "shared_signals": ["category:agent_framework", "use_case:stateful agents"],
      "gaps": ["Deployment targets not listed by target: cloudflare."],
      "validation_steps": [
        "Compare runtime and language requirements.",
        "Run the target project's minimal example.",
        "Verify tool execution and deployment behavior."
      ],
      "evidence": ["agent_card.category", "agent_card.deployment", "agent_card.use_cases"]
    }
  ]
}
```

## 八、决策与非目标

- 不做全 GitHub 镜像，不以项目数量作为北极星指标。
- 不把 Git.Top Score、data trust score 和安全扫描分数合并成一个模糊总分。
- 不在没有真实客户端验证时宣称“支持” Cursor、VS Code、Codex 或其他目录。
- 不把 collection、awesome list 或 server directory 当成可直接安装的项目。
- 不以付费提高排名作为商业模式。

## 九、持续复盘

每周检查：

1. `/api/trust`：决策、hot/whole freshness、release、data trust 和风险级别。
2. `/api/benchmark`：top-1/top-3、解释覆盖率、review queue 和已知限制。
3. `/api/sync/status?detail=full`：stale 分层、容量、失败同步和 derived freshness。
4. `/api/quality/review`：高影响低置信度分类、collection 语义和缺失信号。
5. adoption analytics：发现、初始化、首个有用调用、完成工作流和返回率。

本文件是决策快照；运行时返回的 `metadata.snapshot_id`、`last_verified_at`、`verification` 和 freshness SLO 才是 Agent 引用时的事实来源。
