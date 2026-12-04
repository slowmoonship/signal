'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState, type ReactNode } from 'react'

import type { MetricDefinition } from '@slowmoonship/metrics'

const PriceEventChart = dynamic(() => import('./PriceEventChart').then((module) => module.PriceEventChart), {
  ssr: false,
})

export function PriceHistory({ def, children }: {
  def: Pick<MetricDefinition, 'id' | 'category' | 'format' | 'name'>
  children: ReactNode
}) {
  const [enabled, setEnabled] = useState(false)
  const [eventId, setEventId] = useState<string | null>(null)
  const [english, setEnglish] = useState(false)

  useEffect(() => {
    function followLink() {
      const params = new URLSearchParams(window.location.search)
      setEnabled(window.location.hash === '#price-events')
      setEventId(params.get('event'))
      setEnglish(params.get('lang') === 'en')
    }
    followLink()
    window.addEventListener('hashchange', followLink)
    window.addEventListener('popstate', followLink)
    return () => {
      window.removeEventListener('hashchange', followLink)
      window.removeEventListener('popstate', followLink)
    }
  }, [])

  return (
    <section id="price-events" className="mt-4 scroll-mt-4 bg-surface" lang={english ? 'en' : 'zh'}>
      <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        {english ? 'Historical events' : '历史事件'}
      </label>
      {enabled ? <PriceEventChart
        key={eventId ?? ''}
        def={def}
        initialEvent={eventId}
        english={english}
        setEnglish={setEnglish}
        defaultChart={children}
      /> : children}
    </section>
  )
}
