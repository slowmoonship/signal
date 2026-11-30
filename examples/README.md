# Signal Open Data 研究工具包

用已下载的 BTC 数据练习 Python、DuckDB 和按时间可得性筛选。默认目录是 Signal 的正式公共站。三个 ADS 候选表仍须从本地预览读取。Notebook 中保存的示例输出来自本轮静态预览，每张输入表的批次和 Parquet SHA-256 都可以在输出中核对。

## 准备环境

Python 3.11 或以上。在仓库根执行以下命令，然后进入 `examples/`。

```bash
python3 -m venv .venv-research
source .venv-research/bin/activate
python -m pip install -r examples/requirements.txt
cd examples
```

Notebook 可从现有 Jupyter 环境打开，也可以在同一虚拟环境安装 JupyterLab 再运行 `jupyter lab`。仅下载单个 Notebook 时，把 `download_datasets.py` 放在 Notebook 同一目录。CI 或终端可通过 `jupyter execute notebooks/01_getting_started.ipynb` 执行一个 Notebook。

## 下载

```bash
python scripts/download_datasets.py list
python scripts/download_datasets.py download dwd_btc_daily --format csv
python scripts/download_datasets.py download dwd_btc_daily --format parquet
```

可以通过 `--base` 或 `SIGNAL_DATASET_URL` 配置目录根地址。仓库的静态预览默认地址为 `http://127.0.0.1:4310/signal/datasets/`。下载前会读取清单。下载后校验 SHA-256。重复请求会复用已通过校验的本地缓存。

## Notebook

| 文件 | 内容 |
| --- | --- |
| [01 入门](notebooks/01_getting_started.ipynb) | 下载、Schema、pandas、DuckDB、日期过滤、NULL 与价格历史 |
| [02 估值与周期](notebooks/02_btc_valuation_and_cycles.ipynb) | 链上成本、MVRV Z、AHR999、200 周均线、Pi Cycle 和 Puell |
| [03 市场状态](notebooks/03_market_regime_analysis.ipynb) | 回放版本、历史区间、状态持续期、双变量变化、场景和未知原因 |
| [04 定投等待](notebooks/04_dca_waiting_time.ipynb) | 达标及删失比例、最长等待、分位数和极端案例 |
| [05 时间可得性](notebooks/05_point_in_time_and_data_leakage.ipynb) | 按可得时间筛选、按日截断、未来拟合信息和基线修订 |

## DuckDB

用下载器逐一下载七张表的 Parquet。确保目录 `data/` 下以数据集 ID 命名的子目录含 `full.parquet`，然后运行已对账的 [SQL 例子](sql/duckdb_examples.sql)。

```bash
duckdb < sql/duckdb_examples.sql
```

脚本顶部可修改 `research_year` 和 `data_root`。SQL 以当前全量为输入。做严格回测时，需要按规则版本、观察日和有证据的可得时间另行筛选。

## 每日增量

下载指定批次前先从 Manifest 的 `deltas` 读取 ID。使用 ZIP 可从基线精确还原当前全量，包括整行替换、删除与字段撤销。独立的 Parquet 是批次下载格式。以下重建工具验证基线、ZIP 和生成全量的 SHA-256，按清单顺序应用增量。

```bash
python scripts/download_datasets.py delta dwd_btc_daily 2026-11-30.r1
python scripts/apply_daily_delta.py dwd_btc_daily --output data/rebuilt_daily.csv --verify-idempotent
```

研究引用可记为「Signal Open Data，数据集 ID，版本，批次，生成／公开时间，下载日，SHA-256」。衍生数据继承父数据许可。Coin Metrics Community 及其受约束的衍生数据适用 CC BY-NC 4.0，须署名 Coin Metrics。账本事实及其他限制见各表 `LICENSE.md`。代码许可另计。
