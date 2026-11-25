import { createHash } from 'node:crypto'

export function sha256(body: Buffer | string): string {
  return createHash('sha256').update(body).digest('hex')
}

export function pretty(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}
