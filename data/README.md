# 示例数据（可直接用于体验数据整合 / 分析）

本目录用于存放医美经营与运营数据。默认 Agent 会在工作目录中直接读取、清洗、合并这些文件并进行分析。
你可以把真实的业务数据（CSV / Excel / JSON）放到这里，替换示例文件即可。

## 文件说明

- `members.csv` —— 会员/客户档案：客户基础信息、消费累计、来源渠道、活跃状态。
- `orders.csv` —— 成交订单：每笔消费的项目、金额、成本、是否新客、归属咨询师。
- `channels.csv` —— 渠道投放：各获客渠道的花费、线索、到店、成交。
- `campaigns.csv` —— 活动登记：营销活动的渠道、投入、周期、目标与转化、归属营收。

## 字段口径（建议）

| 文件 | 关键字段 | 口径说明 |
|------|----------|----------|
| members.csv | total_spend / visit_count / last_visit_date / source_channel | 金额均为实收；last_visit_date 超过 180 天视为沉睡客户 |
| orders.csv | amount / cost / is_new_customer / project_category | amount 为实收；cost 为项目成本，用于算毛利 |
| channels.csv | spend / leads / arrivals / deals | arrivals 为到店数，deals 为成交数 |
| campaigns.csv | spend / leads / arrivals / deals / revenue | spend 含投放与活动激励成本；revenue 为活动归属实收；明细归因用「活动周期 ∩ 渠道来源」近似 |

> 这只是最小可用示例。真实接入时，Agent 会提示你还缺哪些字段（如到店率所需的预约数、复购所需的二次消费标记等）。


## 门店维度（2026-12-28 起）

- `members.csv` / `orders.csv` 末列为 `store_id`（对应 knowledge/org/org-config.json 的 stores）；门店归属以会员档案为准。
- `channels.csv` / `campaigns.csv` 为**机构级投放数据**，不拆门店；分店渠道分析需按门店单独登记投放后再接入。
- `data/inbox/` 为数据接入暂存目录（设置 → 报告与自动化 → 从 data/inbox 导入）；`data/backup/` 为覆盖备份与数据库快照目录。