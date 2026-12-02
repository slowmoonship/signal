# BTC 大事件 / Bitcoin Major Events

有证据的历史精选与当前可见日历。date 级事件的时刻保持为空；实际公开由下载核验后的 Manifest 记录。

A selective evidence-backed history and current calendars. Day-precision events have no instant. Publication is recorded in the verified batch manifest.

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
| published_at | string | 实际公开时刻，候选为空 | Public availability time, null for candidate rows |
| unit | string | 主数值单位 | Primary value unit |
| values_json | string | 多项数值、单位与公布版本 | Structured values, units and release vintages |
| source_name | string | 主证据名称 | Primary source name |
| source_url | string | 主证据链接 | Primary evidence URL |
| sources_json | string | 证据清单 | All evidence |
| source_event_id | string | 主证据上游身份 | Primary upstream identity |
| source_license | string | 源内容使用范围 | Scope of permitted source use |
| ingestion_method | string | 整理方式 | Ingestion method |
| curator | string | 人工整理身份 | Manual curator |
| quality_status | string | 证据状态 | Evidence quality status |
| actual_value | number | 主公布值 | Primary published value |
| previous_value | number | 原公告提供且口径相同的前值 | Comparable prior value supplied in the release |
| consensus_value | number | 有许可依据的市场预期 | Licensed consensus estimate |
| revision | number | 事件修订序号 | Event revision |
| is_backfilled | number | 历史回填标记 0/1 | Historical backfill flag 0/1 |
