import type { Metadata } from 'next'
import Link from 'next/link'

import { BASE_PATH } from '@/lib/base-path'

export const metadata: Metadata = {
  title: '研究示例 · Signal',
  description: 'Signal Open Data 的 Python、DuckDB 和五本 Jupyter 实作教程。',
  alternates: { canonical: `${BASE_PATH}/datasets/research/` },
}

const ROOT = `${BASE_PATH}/datasets/research/files`
const NOTEBOOKS = [
  ['01_getting_started.ipynb', '入门与价格历史'],
  ['02_btc_valuation_and_cycles.ipynb', '估值与周期'],
  ['03_market_regime_analysis.ipynb', '市场状态研究'],
  ['04_dca_waiting_time.ipynb', '定投等待时间'],
  ['05_point_in_time_and_data_leakage.ipynb', '避免未来信息泄漏'],
] as const

export default function Page() {
  return (
    <div className="max-w-3xl">
      <Link href="/datasets/" className="text-sm text-ink-muted hover:underline">数据集目录</Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">研究示例</h1>
      <p className="mt-3 text-sm leading-6 text-ink-muted">在本地用 Python 读取并校验下载文件，用 DuckDB 查询数据，或打开已执行的 Notebook。候选 ADS 教程使用本地预览数据。</p>
      <h2 className="mt-7 text-lg font-semibold">Python 与 DuckDB</h2>
      <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <li><a href={`${ROOT}/README.md`} className="underline" download>环境准备与运行指南</a></li>
        <li><a href={`${ROOT}/requirements.txt`} className="underline" download>Python 依赖</a></li>
        <li><a href={`${ROOT}/scripts/download_datasets.py`} className="underline" download>下载与 SHA-256 校验</a></li>
        <li><a href={`${ROOT}/scripts/apply_daily_delta.py`} className="underline" download>从基线应用每日增量</a></li>
        <li><a href={`${ROOT}/sql/duckdb_examples.sql`} className="underline" download>DuckDB 查询示例</a></li>
      </ul>
      <h2 className="mt-7 text-lg font-semibold">Jupyter Notebook</h2>
      <ul className="mt-3 divide-y divide-rule border-y border-rule text-sm">
        {NOTEBOOKS.map(([file, title]) => (
          <li key={file} className="py-3"><a href={`${ROOT}/notebooks/${file}`} className="underline" download>{title}</a></li>
        ))}
      </ul>
      <h2 className="mt-7 text-lg font-semibold">增量与数据引用</h2>
      <p className="mt-3 text-sm leading-6 text-ink-muted">用 Manifest 确认基线、批次顺序和校验值。ZIP 支持整行撤销。引用时记录 Signal Open Data、表名、版本、批次和 SHA-256。许可随各表清单提供。Coin Metrics Community 数据与受约束的衍生输出仅限非商业使用，须署名 Coin Metrics。</p>
      <Link href="/datasets/governance/" className="mt-3 inline-block text-sm underline">查看数据质量、公开时间和许可</Link>
    </div>
  )
}
