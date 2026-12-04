# BTC 大事件 / Bitcoin Major Events

BTC 重大事件精选及官方经济日历。各类别覆盖不均，历史突发事件主要由人工整理，部分来源有访问限制。缺少记录不能据此推断事件没有发生。

适合历史回顾和探索性研究。严格的 point-in-time 研究须筛选具有证据支持的 available_at 记录，并按信息可得时刻对齐。未知时刻保留 NULL。实际公开时间见核验后的批次 Manifest。

Selected Bitcoin milestones and official economic calendars. Coverage varies by category. Historical unscheduled events are mostly curated and some sources have access restrictions. Missing records do not establish that no event took place.

Suitable for historical review and exploratory research. Strict point-in-time studies must filter to records with evidence-backed available_at and align on that instant. Unknown times remain NULL. See the verified batch manifest for publication time.

| 字段 / Field | 类型 / Type | 中文 | English |
| --- | --- | --- | --- |
| dt | date | 事件 UTC 日期 | UTC event date |
| event_id | string | 事件标识 | Stable event identity |
| category | string | 分类 | Event category |
| event_type | string | 事件类型 | Registered event type |
| title_zh | string | 中文标题 | Chinese title |
| title_en | string | 英文标题 | English title |
| summary_zh | string | 中文事实摘要 | Chinese factual summary |
| summary_en | string | 英文事实摘要 | English factual summary |
| entity | string | 主体 | Primary entity |
| country_code | string | 国家代码 | ISO 3166-1 alpha-2 country code |
| importance | string | 重要程度 | Editorial importance tier |
| importance_reason | string | 重要程度依据 | Importance basis |
| status | string | 事件状态 | Last evidenced status |
| scheduled_at | string | 当前计划时刻 UTC | Current scheduled time in UTC |
| original_scheduled_date | string | 首次留存的计划日期 | First retained scheduled date |
| original_scheduled_at | string | 首次留存的计划时刻 UTC | First retained scheduled time in UTC |
| occurred_at | string | 实际发生时刻 UTC | Evidenced occurrence time in UTC |
| announced_at | string | 公告时刻 UTC | Announcement time in UTC |
| reference_period | string | 统计所属期间 | Reference period |
| time_precision | string | 日期或秒级 | Day or second precision of the event |
| first_seen_at | string | Signal 首次整理或采集的 UTC 时间 | First observed by Signal in UTC |
| available_at | string | 证据支持的信息可得时刻 UTC | Evidence-backed availability time in UTC |
| published_at | string | 行级实际公开时刻。见批次 Manifest 中经核验的发布时间。 | Row publication time. See the verified publication time in the batch manifest. |
| unit | string | 主数值单位 | Primary value unit |
| values_json | string | 多项数值、单位与公布版本 | Structured values, units and release vintages |
| source_name | string | 主证据名称 | Primary source name |
| source_url | string | 主证据链接 | Primary evidence URL |
| sources_json | string | 证据清单及可选证据等级、时刻和语义 | Evidence with optional class, clock and clock semantics |
| source_event_id | string | 主证据上游身份 | Primary upstream identity |
| source_license | string | 源内容使用范围 | Scope of permitted source use |
| ingestion_method | string | 整理方式 | Ingestion method |
| curator | string | 整理或档案校验身份 | Curator or archive review identity |
| quality_status | string | 证据状态 | Evidence quality status |
| actual_value | number | 主公布值 | Primary published value |
| previous_value | number | 原公告提供且口径相同的前值 | Comparable prior value supplied in the release |
| consensus_value | number | 有许可依据的市场预期 | Licensed consensus estimate |
| revision | number | 事件修订序号 | Event revision |
| is_backfilled | number | 历史回填标记 0/1 | Historical backfill flag 0/1 |
