-- 从 examples/ 运行。先把七张表的 Parquet 下载到 data/。
-- 若使用外部缓存，请把 data_root 改为该缓存目录。
SET VARIABLE data_root = 'data';
SET VARIABLE research_year = 2024;

CREATE OR REPLACE TEMP VIEW daily AS
SELECT * FROM read_parquet(getvariable('data_root') || '/dwd_btc_daily/full.parquet');
CREATE OR REPLACE TEMP VIEW snapshot AS
SELECT * FROM read_parquet(getvariable('data_root') || '/dwd_btc_snapshot_daily/full.parquet');
CREATE OR REPLACE TEMP VIEW valuations AS
SELECT * FROM read_parquet(getvariable('data_root') || '/dws_btc_indicators_daily/full.parquet');
CREATE OR REPLACE TEMP VIEW features AS
SELECT * FROM read_parquet(getvariable('data_root') || '/dws_btc_market_features_daily/full.parquet');
CREATE OR REPLACE TEMP VIEW market AS
SELECT * FROM read_parquet(getvariable('data_root') || '/ads_btc_market_analysis_daily/full.parquet');
CREATE OR REPLACE TEMP VIEW status AS
SELECT * FROM read_parquet(getvariable('data_root') || '/ads_btc_metric_status_daily/full.parquet');
CREATE OR REPLACE TEMP VIEW dca AS
SELECT * FROM read_parquet(getvariable('data_root') || '/ads_btc_dca_analysis_daily/full.parquet');

-- 一年内的 UTC 日平均参考价及交易笔数。
SELECT dt, price_usd, tx_count FROM daily
WHERE year(dt::DATE) = getvariable('research_year') ORDER BY dt;

-- 度量由同一 UTC 日期联结。NULL 链上成本仍为空。
SELECT daily.dt, price_usd, realized_price_usd, realized_premium_pct
FROM daily JOIN valuations USING (dt)
WHERE year(daily.dt::DATE) = getvariable('research_year') ORDER BY daily.dt;

-- 首末个有效日均参考价的月内变化。月份缺价时不填 0。
WITH months AS (
  SELECT date_trunc('month', dt::DATE) AS month_start,
         arg_min(price_usd, dt) AS first_price, arg_max(price_usd, dt) AS last_price,
         count(price_usd) AS observed_days
  FROM daily WHERE year(dt::DATE) = getvariable('research_year') GROUP BY 1
)
SELECT *, 100 * (last_price / nullif(first_price, 0) - 1) AS intra_month_change_pct
FROM months ORDER BY month_start;

-- 估值历史读数。保留 NULL，避免按未来拟合值过滤。
SELECT d.dt, d.price_usd, v.ahr999, v.mvrv_zscore, v.sma_200w_usd
FROM daily d JOIN valuations v USING (dt)
WHERE v.ahr999 < 0.45
ORDER BY d.dt DESC LIMIT 20;

-- 只统计选中的历史规则版本。NULL 状态单列为 unknown。
SELECT rule_version, coalesce(market_regime,'unknown') AS regime, count(*) AS days
FROM market WHERE calculation_mode = 'retrospective'
GROUP BY ALL ORDER BY rule_version, days DESC;

-- 当前版本的历史指标解释。
SELECT dt, metric_id, value, unit, status_code, basis_zh, reference_value, event_date
FROM status
WHERE metric_id IN ('ahr999','pi-cycle-top','btc-realized-price')
  AND calculation_mode = 'retrospective' AND dt >= '2026-11-01'
ORDER BY dt, metric_id;

-- 等待统计只纳入达标路径，删失和作废单独计数。
SELECT dt, max_wait_days, median_wait_days, p90_wait_days,
       completed_cohorts, censored_cohorts, invalid_cohorts
FROM dca WHERE calculation_mode = 'retrospective' ORDER BY dt DESC LIMIT 20;

-- 区分真实零与 NULL，并观察许可或回放限制。
SELECT feature_id, quality_status, count(*) AS rows,
       count(*) FILTER (WHERE observed_value IS NULL) AS missing,
       count(*) FILTER (WHERE observed_value = 0) AS real_zeros
FROM features GROUP BY ALL ORDER BY feature_id, quality_status;

-- 观察点有自己的时间戳，采样字段不与日频价格混为一个口径。
SELECT dt, scheduled_at, observed_at, block_timestamp, block_fields_aligned
FROM snapshot ORDER BY dt DESC LIMIT 10;

-- 七表主键重复数量。市场、判定与定投按复合身份。
SELECT 'daily' AS table_name, count(*) - count(DISTINCT dt) AS duplicate_keys FROM daily
UNION ALL SELECT 'snapshot', count(*) - count(DISTINCT dt) FROM snapshot
UNION ALL SELECT 'valuations', count(*) - count(DISTINCT dt) FROM valuations
UNION ALL SELECT 'features', count(*) - count(DISTINCT (dt, feature_id)) FROM features
UNION ALL SELECT 'market', count(*) - count(DISTINCT (dt, analysis_id)) FROM market
UNION ALL SELECT 'status', count(*) - count(DISTINCT (dt, record_id)) FROM status
UNION ALL SELECT 'dca', count(*) - count(DISTINCT (dt, record_id)) FROM dca;
