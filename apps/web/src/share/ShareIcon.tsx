type IconName = 'wechat' | 'x' | 'telegram' | 'whatsapp' | 'save' | 'copy' | 'link' | 'share' | 'close' | 'zoom'

const paths: Record<IconName, string> = {
  wechat: 'M13.5 8a5.5 5 0 0 0-5-3C5.5 5 3 7 3 9.5c0 1.4.8 2.6 2 3.5l-.5 2 2.4-1.2a6 6 0 0 0 1.4.2 M10 14c0-2.3 2.5-4 5.5-4s5.5 1.7 5.5 4c0 1.3-.7 2.4-1.8 3.1l.5 2-2.5-1.2a7 7 0 0 1-1.7.2c-3 0-5.5-1.8-5.5-4.1Z',
  x: 'M4 4h4l12 16h-4L4 4Zm16 0-6.6 7.6M10.6 12.4 4 20',
  telegram: 'm3 10 18-6-4 16-5-5-3 3v-5l8-6-10 5-4-2Z',
  whatsapp: 'M4 20l1-4a8 8 0 1 1 3 3l-4 1ZM9 8l2 3-1 1c.6 1.1 1.4 1.9 2.5 2.5l1-1 3 1.5c0 1-.7 2-2 2-3.2 0-7.5-4.3-7.5-7.5 0-1 .9-1.5 2-1.5Z',
  save: 'M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4',
  copy: 'M9 8h11v12H9V8ZM5 16H4V4h12v1',
  link: 'm10 14 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 6a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1',
  share: 'M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3',
  close: 'm6 6 12 12M18 6 6 18',
  zoom: 'M10 10V7m0 3H7m3 0h3m-3 0v3m5 2 5 5M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
}

export function ShareIcon({ name }: { readonly name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  )
}
