import type { EventRow } from './events'

export type ChartEvent = Pick<EventRow, 'id' | 'date' | 'importance' | 'category' | 'titleZh' | 'titleEn'>
export type ChartEvidence = Pick<EventRow, 'id' | 'summaryZh' | 'summaryEn' | 'occurredAt' | 'announcedAt' | 'availableAt' | 'sources'>

export type EventCluster = {
  first: string
  last: string
  events: ChartEvent[]
}

export function daySeconds(day: string): number {
  return Date.parse(day) / 1000
}

/** Compare positions in the rendered plot. The first date anchors each marker and its range. */
export function clusterEvents(events: readonly ChartEvent[], pixelsForDay: (day: string) => number): EventCluster[] {
  const clusters: EventCluster[] = []
  for (const event of events) {
    const previous = clusters.at(-1)
    if (previous && pixelsForDay(event.date) - pixelsForDay(previous.first) < 40) {
      previous.last = event.date
      previous.events.push(event)
    } else {
      clusters.push({ first: event.date, last: event.date, events: [event] })
    }
  }
  return clusters
}
