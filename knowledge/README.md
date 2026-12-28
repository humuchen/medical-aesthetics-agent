# 医美领域知识库（静态）

> 本目录是**静态领域知识**（指标口径、领域模型、合规规则、行业基准、机构配置），与每日变化的业务数据（`data/`）分离。分析前先读本文件确定要加载哪些知识，再按需读取对应详情，避免一次性载入全部内容。

## 目录索引

| 路径 | 内容 | 何时读 | 置信度 |
|------|------|--------|--------|
| `metrics/metric-dictionary.md` | 指标定义、公式、数据来源字段与口径注意事项 | 涉及任何指标计算/口径争议 | high |
| `metrics/funnel-model.md` | 曝光→留资→到店→成交→复购漏斗模型与流失诊断方法 | 涉及转化漏斗、流失分析 | high |
| `metrics/segmentation.md` | 客户分层模型（RFM/新客/沉睡/高价值）与分层策略 | 涉及客户分层、唤醒/复购策略 | high |
| `metrics/campaign-review.md` | 活动复盘与增量归因 SOP（基线对比、ROI 口径、成本完整性） | 涉及活动效果评估、投放复盘 | high |
| `domain/project-catalog.json` | 项目分类、价格带、毛利假设、恢复期、适用客群 | 涉及项目结构、毛利、定价分析 | medium |
| `domain/channel-playbook.md` | 各获客渠道特性、线索质量与打法 | 涉及渠道分析、投放建议 | medium |
| `compliance/ad-compliance-rules.md` | 医美广告合规规则（表述红线、资质与价格要求） | 任何对外话术/文案/报告输出前 | high |
| `compliance/risk-lexicon.json` | 风险词表（severity 分级），输出前逐条自检 | 任何对外话术/文案/报告输出前 | high |
| `benchmark/industry-benchmark.json` | 行业基准参考值 | 需要对比行业水平时 | **low** |
| `benchmark/qingdao-market.md` | 青岛区域市场调研（占位，待补） | 涉及青岛区域分析时 | **low** |
| `org/org-config.json` | 本机构门店/咨询师映射、成本假设、沉睡阈值、财年口径 | 涉及本机构内部口径时 | high |

## 使用规则（务必遵循）

1. **置信度**：MD 文件看 frontmatter 的 `confidence` 字段；JSON 文件看顶层 `confidence` 字段。凡 `confidence: low` 的知识，引用时必须提示用户"这是参考值，需结合本机构真实数据核实"，不得当作事实直接引用。
2. **业务数据不在本目录**：会员/订单/渠道等业务数据在 `data/`，用文件工具 + pandas/SQL 查询，不要到知识库找。
3. **口径冲突时**：以 `org/org-config.json`（本机构口径）> `metrics/`（通用定义）> `benchmark/`（外部参考）的顺序取用，并在输出中注明采用口径。
4. **输出合规自检**：对外表述输出前，必读 `compliance/ad-compliance-rules.md`，并用 `compliance/risk-lexicon.json` 逐条自检；`severity=high` 的命中必须替换或删除。
5. **更新约定**：本目录内容为静态知识，业务数据变化不会自动更新这里；发现口径与实际业务不符时，向用户确认后修订对应文件并更新置信度。
