# 真实数据接入操作手册（DATA-ONBOARDING）

> 目标：不改一行代码，把机构真实业务数据接入本系统并跑通「分析 → 报告 → 决策」全链路。
> 适用版本：2026-12-28（三阶段落地后）。核心原则：**文件先行、口径对齐、知识库同步、工具自动可用**。

## 〇、基础：当前系统能力（已确认的结论）

| 层 | 已就绪的能力 |
|---|---|
| 数据层 | `data/` 四张表：members（会员档案，含 store_id）/ orders（订单，含 store_id）/ channels（渠道投放，机构级）/ campaigns（活动登记，机构级）；口径约定在 `data/README.md` |
| 接入通道 | `data/inbox/` 暂存目录 + 设置页一键导入（必需字段校验、同名覆盖前自动备份到 `data/backup/`） |
| 知识层 | `knowledge/` 静态知识库（置信度分级）；口径优先级：org-config > metrics > benchmark；合规词表输出自检 |
| 自动化 | 定时日报/周报（调度器 + last-run 防重）落盘 `reports/`，可选企微 webhook 推送；数据库每日快照备份（保留 7 份） |
| 工具链 | Agent 通过 MCP 工具（data_summary/query_*）结构化查询数据；本地常驻进程自动启用 |
| 安全 | 自定义模型 api_key AES-256-GCM 加密存储；敏感文件已 gitignore |

---

## 一、接入前准备（阶段 0，约 10 分钟）

| 步骤 | 操作 | 完成标志 |
|---|---|---|
| 0.1 重启服务 | 停掉旧进程，`npm run dev`（或跑打包产物） | 控制台出现 `◉ API 服务器已启动` 与 `[Report Scheduler] 已启动`、`[Maintenance] 数据库每日备份完成` |
| 0.2 登录 CodeBuddy | 设置 → 检查登录状态（或配 `CODEBUDDY_API_KEY` 环境变量） | `/api/check-login` 返回 `isLoggedIn: true` |
| 0.3（可选）配置推送 | 设置 → 报告与自动化 → 填日报时间、企业微信群机器人 Webhook → 保存 | 保存成功提示；不填 webhook 则报告仅落盘不外发 |

> ⚠️ 首次启动会自动执行：旧明文 api_key 加密迁移、当日数据库备份（`data/backup/db/chat-<日期>.db`）。看到日志即正常。

## 二、口径确认（阶段 1，接入成败的分水岭）

**先对齐口径再导数据**，否则导入的每一行都是错的。逐项与机构确认并更新配置：

1. **金额口径**：订单 `amount` = **实收**（扣除退款/欠款后实际到账），`cost` = 项目直接成本。若系统只能导"应收"，必须先换算。
2. **新客口径**：`is_new_customer` = 该订单是否为首单（一客一标记）。
3. **沉睡阈值**：`knowledge/org/org-config.json` 的 `sleep_days`（默认 180），与机构运营口径一致则不动。
4. **门店清单**：`org-config.json` 的 `stores` 改成真实门店（id/name/city/opened）；新店打 `is_new: true`。
5. **咨询师映射**：`org-config.json` 的 `consultants` 改成真实姓名（orders.consultant 必须能对上）。
6. **财年**：`org-config.json` 的 `fiscal`（默认自然年）。

操作方式：直接编辑 `knowledge/org/org-config.json`（JSON），改完在对话里让 Agent「读取 org-config 确认口径」复核一遍。

## 三、导出与投放（阶段 2）

从各系统导出 CSV，**文件名必须包含实体词**（导入靠文件名识别目标表），放入 `data/inbox/`：

| 目标表 | 数据来源系统 | 导出内容 | 必需字段（缺一导入即报错） | 建议完整字段 |
|---|---|---|---|---|
| `members.csv` | HIS/CRM 会员档案 | 全量在册会员 | `member_id`、`last_visit_date`、`total_spend` | + name_masked、gender、age、city、first_visit_date、visit_count、source_channel、is_vip、tags、store_id |
| `orders.csv` | HIS/CRM 交易明细 | 近 12 个月成交订单 | `order_id`、`member_id`、`order_date`、`amount` | + project_category、project_name、cost、is_new_customer、consultant、store_id |
| `channels.csv` | 各投放平台后台 | 按月汇总的渠道投放 | `channel`、`period`、`spend`、`leads` | + arrivals、deals（period 格式 `YYYY-MM`） |
| `campaigns.csv` | 市场部活动台账 | 活动登记 | `campaign_id`、`channel`、`start_date`、`spend` | + campaign_name、end_date、goal、leads、arrivals、deals、revenue |

操作要点：
- Excel 导出选 **CSV UTF-8**（普通 CSV 中文会乱码）
- 日期统一 `YYYY-MM-DD`；period 统一 `YYYY-MM`
- 布尔字段用 `true/false`
- **导出前脱敏**：手机号/身份证/全名一律不进文件（姓名用 `张*` 式打码，参照现有 members.csv）

## 四、导入与校验（阶段 3）

1. 把文件放入 `data/inbox/`（目录不存在就手动建）
2. 设置 → 报告与自动化 → 「从 data/inbox 导入」
3. 看导入结果清单：
   - `✓ 文件：已导入为 data/xxx.csv` → 成功（原文件自动备份到 `data/backup/`）
   - `✗ 缺少必需字段: ...` → 回到导出端补字段，重新放入 inbox 再导
   - `✗ 无法识别数据类型` → 文件改名（包含 members/orders/channels/campaigns 之一）
4. 导入后让 Agent 做数据体检：对话输入「读取 data_summary 和各表前 5 行，检查字段完整性与明显异常」

## 五、知识库校准（阶段 4，决定分析质量）

真实数据进来后，知识库里的"假设值"必须重算，否则 Agent 会拿样例假设当基准：

| 文件 | 校准内容 | 方法 |
|---|---|---|
| `knowledge/org/org-config.json` | 门店、咨询师、阈值（阶段 1 已做则跳过） | 直接编辑 |
| `knowledge/domain/project-catalog.json` | 价格带、毛利率区间 | 让 Agent「按 orders.csv 实算各项目毛利率并更新 project-catalog.json 的 calibration」（它会自己算并记录校准依据） |
| `knowledge/compliance/risk-lexicon.json` | 补充机构专属禁用词 | 与运营/法务确认后手工追加 |
| `knowledge/benchmark/industry-benchmark.json` | 行业参考值 | 有真实对标数据才替换；否则保留 low 置信度（Agent 会自动提示"需核实"，不会当事实用） |

## 六、试运行与验收（阶段 5）

按顺序跑通四条链路，全部通过即接入完成：

1. **单点分析**：欢迎页依次跑「获客分析」「客户分层」「经营复盘」「转化漏斗」，检查结论是否引用真实数字、口径说明是否正确
2. **多店/咨询师**：跑「门店对比」「咨询师分析」（若开了多店）
3. **定时报告**：设置页点「生成日报」→ 检查 `reports/日报-*.md` 数字与口径；配置了 webhook 的发群里核对格式
4. **日常节奏**：渠道数据每月导一次放 inbox 导入；orders/members 每周或每日增量导；备份文件每天自动出现在 `data/backup/db/`

---

## 七、重点坑位清单（踩过或预判的）

| # | 坑 | 规避 |
|---|---|---|
| 1 | **毛收入 vs 实收**：HIS 默认导应收 | 导出后核对一笔订单与财务实收是否一致，不一致先换算再导入 |
| 2 | **老客转介绍 spend≈0**：ROI 除法除零/无穷大 | 渠道对比时让 Agent 单独处理该渠道（知识库 channel-playbook 已写明），或把激励成本折算进 spend |
| 3 | **CSV 引号内逗号**：项目名如"超声刀,双模式"会切错列 | 本工具链是轻量解析（直切逗号）——先走 ingest 校验；确有引号逗号的，让 Agent 用 pandas 清洗后另存 |
| 4 | **日期格式混乱**：Excel 导出常变 `2025/6/1` | 统一转 `YYYY-MM-DD`；period 统一 `YYYY-MM` |
| 5 | **编码乱码**：Excel 默认 ANSI CSV | 导出选「CSV UTF-8」 |
| 6 | **store_id 对不上**：导入的门店 ID 与 org-config 不一致 → 门店对比全空 | store_id 命名严格照抄 org-config（如 `store-001`） |
| 7 | **channels/campaigns 拆店**：平台后台只有机构总账号 | 这两张表保持机构级；要分店渠道分析，需在导出时按店拆行并注明口径 |
| 8 | **敏感信息入库**：明文手机号/身份证进了 CSV | 导出前脱敏；业务 CSV 不要提交到任何外部仓库 |
| 9 | **定时报告不触发**：电脑/服务器关机 | 调度器是进程内的——报告服务器必须常驻；Vercel 下 stdio MCP 与调度器自动关闭，报告只能手动生成 |
| 10 | **增量导入覆盖全量**：只导了本月订单却覆盖了全年 orders.csv | inbox 放的必须是**全量**文件；增量追加先让 Agent 合并后再放 inbox |
| 11 | **数据量超大**（>10 万行）：CSV 直读变慢 | 先让 Agent 用 pandas 聚合成月度宽表，或接入 Turso（`TURSO_DATABASE_URL`） |

## 八、快速命令速查

```bash
npm run dev                     # 启动（前端 5173 / 后端 3000）
# 数据体检（对话里发给 Agent）
#   「读取 data_summary 和各表前 5 行，检查字段完整性与明显异常」
#   「按 orders.csv 实算各项目毛利率并更新 project-catalog.json」
# MCP 单测（不依赖登录）
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node mcp/data-tools-server.mjs
# 登录状态检查
curl -s --noproxy '*' http://localhost:3000/api/check-login
```

## 九、数据同步引擎（阶段 B）：从人工 inbox 到自动 landing

**两条通道分工**：
- `data/inbox/` → 人工兑底：手动投放全量 CSV，设置页「从 data/inbox 导入」做字段校验 + 全量替换。适合无 API 权限的系统、或一次性初始化。
- `data/landing/<源>/` → 连接器自动通道：同步引擎做 映射→归一→质量门禁→发布。当前两个“文件投放”连接器是参考实现；接真 API 时只换取数步骤，映射/门禁/发布全复用。

**目录结构**：

```
data/
├── members.csv orders.csv channels.csv campaigns.csv   # 标准四表（同步/导入的发布产物）
├── inbox/                # 人工全量投放（兑底，不进版本库）
├── landing/              # 连接器落地（自动通道）
│   ├── crm/orders-batch.csv      → 源 crm-orders-file
│   └── crm-members/xxx.csv       → 源 crm-members-file
├── rejects/              # 被门禁拒绝的行（line,reason,raw 留痕）
└── backup/               # 发布前自动备份（*-sync-*.csv）+ 每日 db 快照
```

**同步源注册表（SYNC_SOURCES）**：

| 源 id | 目标表 | landing 目录 | 取数方式 |
|---|---|---|---|
| crm-orders-file | orders | data/landing/crm/ | 文件投放（真 API 替换取数） |
| crm-members-file | members | data/landing/crm-members/ | 文件投放 |

**质量门禁（7 条，发布前逐行校验）**：必需字段非空 · 日期归一（YYYY-MM-DD，支持斜杠）· 数值可解析 · 毛利非负（cost≤amount）· 渠道枚举归一（别名→标准，未识别拒绝）· 项目品类枚举（来自 project-catalog）· 引用完整性（orders.member_id∈members）。

**示例落地文件** `data/landing/crm/orders-batch.csv`（前几行过门禁，后两行各触发一条，便于演示）：

```csv
order_id,member_id,order_date,project_category,project_name,amount,cost,is_new_customer,consultant,store_id
O001,M001,2025-06-18,皮肤管理,光子嫩肤,3200,900,false,咨询师A,store-001    # 正常
O003,M002,2025/7/2,整形手术,双眼皮,12800,5200,false,咨询师A,store-001      # 日期 2025/7/2 → 归一 2025-07-02
O099,M999,2025-07-21,皮肤管理,光子嫩肤,3000,900,false,咨询师A,store-001    # 门禁: member_id M999 不存在 → 拒绝
O097,M001,2025-07-22,皮肤管理,水光针,2900,9999,false,咨询师A,store-001     # 门禁: cost 9999 > amount 2900 → 拒绝
```

> 注：真实投放时去掉行尾注释（CSV 不支持行内 # 注释）。示例仅用于说明门禁行为。

**操作流程**：
1. 把各系统导出/抓取的 CSV 放进对应 `data/landing/<源>/`
2. 设置 → 报告与自动化 → 数据同步：
   - 「干跑校验」：只跑门禁不写库，先看接受/拒绝计数
   - 「立即同步」：备份现有标准表 → 发布归一后数据；拒绝行进 `data/rejects/`
3. 看结果：区块内同步日志（sync_log）+ `data/rejects/` 留痕
4. 报告自动带新鲜度：日报/周报头部标注「数据截至 X · 指标校准于 Y」，含最近 24h 同步摘要

**真 API 连接器怎么接**：把 `SYNC_SOURCES` 里该源的文件读取换成 fetch（CRM/HIS/平台开放 API），mapping/归一/门禁/发布零改动；Vercel 下把 stdio MCP 换 SSE 网关、调度器关闭，同步改由定时任务触发。

**命令速查（补充）**：

```bash
# 手动同步 / 干跑
curl -X POST --noproxy '*' http://localhost:3000/api/sync/run -H 'Content-Type: application/json' -d '{"source":"crm-orders-file","dryRun":true}'
# 看同步日志
curl -s --noproxy '*' "http://localhost:3000/api/sync/log?limit=10"
# 看拒绝明细
cat data/rejects/*.csv
```