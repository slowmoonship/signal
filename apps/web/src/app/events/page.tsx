import type { Metadata } from 'next'

import { EventDirectory } from '@/components/EventPanels'
import { loadEventIndex } from '@/data/open-data'
import { BASE_PATH } from '@/lib/base-path'

export const metadata: Metadata = {
  title: 'BTC 大事件 · Signal',
  description: '比特币重大事件的历史资料与 UTC 日历。',
  alternates: { canonical: `${BASE_PATH}/events/` },
}

export default function Page() {
  return <EventDirectory index={loadEventIndex()} initialNow={Date.now()} />
}
