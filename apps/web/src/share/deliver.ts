export type ShareDelivery = 'shared' | 'aborted' | 'unsupported' | 'failed'

type SharePayload = { files: File[] }

export type ShareNavigator = Readonly<{
  share?: (data: SharePayload) => Promise<void>
  canShare?: (data: SharePayload) => boolean
}>

export async function deliverShareFile(file: File, nav: ShareNavigator): Promise<ShareDelivery> {
  const payload: SharePayload = { files: [file] }
  try {
    if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function' || !nav.canShare(payload)) {
      return 'unsupported'
    }
    // Start within the click that selected this action, while user activation is still available.
    await nav.share(payload)
    return 'shared'
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'aborted' : 'failed'
  }
}

export function platformShareLinks(url: string, text: string) {
  return {
    x: `https://twitter.com/intent/tweet?${new URLSearchParams({ url, text })}`,
    telegram: `https://t.me/share/url?${new URLSearchParams({ url, text })}`,
    whatsapp: `https://wa.me/?${new URLSearchParams({ text: `${text}\n${url}` })}`,
  }
}
