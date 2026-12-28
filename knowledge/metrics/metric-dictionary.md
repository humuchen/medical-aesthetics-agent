---
confidence: high
updated: 2026-12-28
---

# 指标字典（metric-dictionary）

> 所有指标默认采用**实收口径**（`orders.amount` 为实收金额，`cost` 为项目成本）。与"毛收入/流水"口径的差异必须在输出中注明。

## 经营类指标

| 指标 | 公式 | 数据来源 | 口径注意 |
|------|------|----------|----------|
| 营收 | Σ orders.amount（按统计期） | orders.csv `amount` | 实收口径；含退款需剔除，样本数据无退款字段 |
| 项目成本 | Σ orders.cost | orders.csv `cost` | 项目直接成本，不含房租/人力等固定成本 |
| 毛利 | 营收 − 项目成本 | orders.csv `amount`/`cost` | 是"项目毛利"，非财务口径净利润，勿与净利混用 |
| 毛利率 | 毛利 ÷ 营收 | 同上 | 分项目/分品类计算更有价值 |
| 客单价 | 营收 ÷ 成交订单数 | orders.csv | 若按"人"算需注明（客单价/人均消费是两个口径） |

## 客户类指标

| 指标 | 公式 | 数据来源 | 口径注意 |
|------|------|----------|----------|
| 新客占比 | is_new_customer=true 的订单数 ÷ 总订单数 | orders.csv `is_new_customer` | 新客定义以订单标记为准 |
| 老客占比 | 1 − 新客占比 | 同上 | — |
| 复购率 | 统计期内有 ≥2 笔订单的客户数 ÷ 有成交客户数 | orders.csv `member_id` 去重 | 区分"订单复购率"与"客户复购率" |
| 沉睡客户 | last_visit_date 距今 > 阈值（默认 180 天，见 org-config） | members.csv `last_visit_date` | 阈值以 `org/org-config.json` 为准，行业惯例 90/120/180 天 |
| 客户生命周期价值（LTV） | 客户全周期累计实收（total_spend），或 均客单价 × 年均消费次数 × 预期活跃年限 | members.csv `total_spend`/`visit_count` | 样本数据只有累计值，预测式 LTV 需注明假设 |
| 高价值客户 | 按总分层规则判定（见 segmentation.md） | members.csv `total_spend`/`is_vip`/`tags` | 分层阈值以 org-config 或分层模型为准 |

## 渠道类指标

| 指标 | 公式 | 数据来源 | 口径注意 |
|------|------|----------|----------|
| 线索成本（CPL） | 渠道 spend ÷ leads | channels.csv `spend`/`leads` | — |
| 获客成本（CAC） | 渠道 spend ÷ deals（成交获客成本） | channels.csv `spend`/`deals` | **默认用成交口径**；用 leads 算出的是"线索成本"，两者差距大时是重要洞察 |
| 到店率 | arrivals ÷ leads | channels.csv | — |
| 成交转化率 | deals ÷ arrivals | channels.csv | — |
| 渠道 ROI | 渠道归属营收 ÷ spend | channels.csv + orders/members 按来源渠道关联 | 营收归属用 members.source_channel；老客转介绍渠道的 spend 常为 0，ROI 计算需特殊处理 |

## 运营过程指标（样本数据可能缺字段）

| 指标 | 公式 | 数据来源 | 口径注意 |
|------|------|----------|----------|
| 到店率（会员口径） | 实际到店人数 ÷ 预约人数 | **样本数据缺失**（无预约表） | 与渠道口径到店率区分；缺数据时列入补齐清单 |
| 升单率 | 当次消费升级/加项的客户数 ÷ 到店成交客户数 | **样本数据缺失**（订单无升单标记） | 缺数据时明确告知，勿用项目毛利近似 |
| 留资率 | 留资数 ÷ 曝光数 | **样本数据缺失**（无曝光数据） | 曝光/留资数据在平台侧（抖音/美团等），需导出 |

> **数据不足处理原则**：缺字段的指标不估算、不编造。输出"最小可用补齐清单"（需要哪些表、哪些字段、什么口径），并先用已有指标给出可得结论。


## 门店维度（multi-store）

- `members.csv` / `orders.csv` 含 `store_id` 字段（对应 org-config 的 stores）；`channels.csv` / `campaigns.csv` 为机构级投放，不拆门店。
- 多店对比口径：**老店看同店增长**（本期 vs 去年同期），**新店看爬坡**（开业月序 vs 同期老店轨迹），两者不可直接对标。
- 会员归属以 members.store_id 为准（一客一店）；跨店消费出现时以消费门店归属订单。
