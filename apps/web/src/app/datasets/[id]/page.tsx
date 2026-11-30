import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { loadDatasetCatalog, loadDatasetDetail } from '@/data/open-data'
import { getDictionary } from '@/i18n/dictionaries'
import { BASE_PATH } from '@/lib/base-path'
import { DatasetDetailView } from '@/views/DatasetDetailView'

export function generateStaticParams(): { id: string }[] {
  return (loadDatasetCatalog() ?? [])
    .filter((item) => item.status === 'published')
    .map((item) => ({ id: item.id }))
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const detail = loadDatasetDetail(id)
  const t = getDictionary()
  if (!detail) return {}
  return {
    title: `${detail.card.nameZh} · ${t.siteTitle}`,
    description: detail.card.summaryZh,
    alternates: { canonical: `${BASE_PATH}/datasets/${id}/` },
  }
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const detail = loadDatasetDetail(id)
  if (!detail) notFound()
  return <DatasetDetailView detail={detail} />
}
