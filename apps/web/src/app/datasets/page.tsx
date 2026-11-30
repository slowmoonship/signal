import type { Metadata } from 'next'

import { loadDatasetCatalog } from '@/data/open-data'
import { getDictionary } from '@/i18n/dictionaries'
import { BASE_PATH } from '@/lib/base-path'
import { DatasetsView } from '@/views/DatasetsView'

export function generateMetadata(): Metadata {
  const t = getDictionary()
  return {
    title: `${t.datasetsTitle} · ${t.siteTitle}`,
    description: t.datasetsIntro,
    alternates: { canonical: `${BASE_PATH}/datasets/` },
  }
}

export default function Page() {
  const catalog = loadDatasetCatalog()
  if (!catalog) throw new Error('缺少 datasets/catalog.json。先运行 npm run opendata:export。')
  return <DatasetsView catalog={catalog} />
}
