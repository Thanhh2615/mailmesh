import type {
  FviainboxesListPayload,
  FviainboxesMessage,
  FviainboxesMessageInfoPayload,
  FviainboxesResponse,
  Logger,
} from '../../contracts'
import { noopLogger } from '../../contracts'
import { HttpError } from '../../http'
import { MailFviainboxesHttpClient } from './http'

export const FVIAINBOXES_MAX_CANDIDATES_PER_POLL = 5

export function isFviainboxesKnownDomain(domain: string): boolean {
  return ['fviainboxes.com', 'fviadropinbox.com', 'fviamail.work', 'dropinboxes.com'].includes(
    domain.trim().toLowerCase(),
  )
}

export function isMicrosoftSender(from?: string): boolean {
  return typeof from === 'string' && from.toLowerCase().includes('microsoft.com')
}

export function parseEmailParts(email: string): { username: string; domain: string } | undefined {
  if (typeof email !== 'string') {
    return undefined
  }
  const atIndex = email.indexOf('@')
  if (atIndex <= 0) {
    return undefined
  }
  const username = email.slice(0, atIndex).trim()
  const domain = email
    .slice(atIndex + 1)
    .trim()
    .toLowerCase()
  if (!username || !domain) {
    return undefined
  }
  return { username, domain }
}

function normalizeEpochMs(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0
  }
  return value < 1e12 ? value * 1000 : value
}

function getFviainboxesMessageTimestamp(message?: FviainboxesMessage): number {
  if (!message) {
    return 0
  }
  if (typeof message.createdAt === 'number') {
    return normalizeEpochMs(message.createdAt)
  }
  if (typeof message.createdAt === 'string' && message.createdAt.trim()) {
    const asNumber = Number(message.createdAt)
    return Number.isFinite(asNumber)
      ? normalizeEpochMs(asNumber)
      : Date.parse(message.createdAt) || 0
  }
  if (typeof message.seenAt === 'number' && message.seenAt > 0) {
    return normalizeEpochMs(message.seenAt)
  }
  if (message.seen_date) {
    return Date.parse(message.seen_date) || 0
  }
  return 0
}

/**
 * fviainboxes marks unread messages with `seenAt: -1` (or omits `seenAt` in legacy payloads).
 * Any non-negative numeric `seenAt` means `/message` was already fetched previously.
 */
export function isFviainboxesMessageUnread(message?: FviainboxesMessage): boolean {
  if (!message) {
    return false
  }
  return typeof message.seenAt !== 'number' || message.seenAt < 0
}

export function sortFviainboxesMessages(messages: FviainboxesMessage[]): FviainboxesMessage[] {
  return [...messages].sort((a, b) => {
    const diff = getFviainboxesMessageTimestamp(b) - getFviainboxesMessageTimestamp(a)
    if (diff !== 0) {
      return diff
    }
    return Number(isFviainboxesMessageUnread(b)) - Number(isFviainboxesMessageUnread(a))
  })
}

/**
 * Collect already-read message IDs and unread IDs strictly older than the newest seen message
 * using server timestamps so stale-message filtering never depends on the local clock.
 */
export function collectStaleFviainboxesIds(
  sortedMessages: FviainboxesMessage[],
  target: Set<string>,
): void {
  let maxSeenTs = 0
  for (const msg of sortedMessages) {
    if (!msg?.id || isFviainboxesMessageUnread(msg)) {
      continue
    }
    target.add(msg.id)
    const msgTs = getFviainboxesMessageTimestamp(msg)
    if (msgTs > maxSeenTs) {
      maxSeenTs = msgTs
    }
  }

  if (maxSeenTs <= 0) {
    return
  }

  for (const msg of sortedMessages) {
    if (!msg?.id || !isFviainboxesMessageUnread(msg)) {
      continue
    }
    const msgTs = getFviainboxesMessageTimestamp(msg)
    if (msgTs > 0 && msgTs < maxSeenTs) {
      target.add(msg.id)
    }
  }
}

function extractErrorMeta(error: unknown): {
  status: number | undefined
  data: unknown
  message: string
} {
  if (error instanceof HttpError) {
    return {
      status: error.statusCode ?? error.originalError?.response?.status,
      data: error.originalError?.response?.data,
      message: error.message,
    }
  }
  const errorObj = error && typeof error === 'object' ? error : undefined
  const rawResponse
    = errorObj && 'response' in errorObj ? Reflect.get(errorObj, 'response') : undefined
  const response = rawResponse && typeof rawResponse === 'object' ? rawResponse : undefined
  const rawStatus = response && 'status' in response ? Reflect.get(response, 'status') : undefined
  const rawData = response && 'data' in response ? Reflect.get(response, 'data') : undefined
  return {
    status: typeof rawStatus === 'number' ? rawStatus : undefined,
    data: rawData,
    message: error instanceof Error ? error.message : String(error),
  }
}

export class Fviainboxes {
  readonly #client: MailFviainboxesHttpClient
  readonly #logger: Logger

  constructor(logger: Logger = noopLogger) {
    this.#logger = logger
    this.#client = MailFviainboxesHttpClient.get()
  }

  public async getListMessages(
    payload: FviainboxesListPayload,
  ): Promise<FviainboxesResponse<FviainboxesMessage>> {
    const username = (payload?.username ?? '').trim()
    const domain = (payload?.domain ?? '').trim().toLowerCase()
    if (!username || !domain) {
      return { result: [] }
    }

    const params = new URLSearchParams({ username, domain })

    try {
      const response = (await this.#client.http.get(`/messages?${params.toString()}`)) as
        | FviainboxesResponse<FviainboxesMessage>
        | undefined

      if (!Array.isArray(response?.result)) {
        this.#logger.warn('[Fviainboxes.getListMessages] Unexpected response shape', {
          username,
          domain,
          response,
        })
        return { result: [] }
      }

      return response
    } catch (error) {
      this.#logger.warn('[Fviainboxes.getListMessages] API failed', {
        username,
        domain,
        ...extractErrorMeta(error),
      })
    }

    return { result: [] }
  }

  public async getMessage(payload: FviainboxesMessageInfoPayload): Promise<string> {
    const username = (payload?.username ?? '').trim()
    const domain = (payload?.domain ?? '').trim().toLowerCase()
    const messageId = (payload?.messageId ?? '').trim()
    if (!username || !domain || !messageId) {
      return ''
    }

    const params = new URLSearchParams({ username, domain, id: messageId })

    try {
      const response = (await this.#client.http.get(`/message?${params.toString()}`)) as
        | string
        | {
            html?: string | null
            text?: string | null
            result?: string | null
            data?: string | null
          }
        | undefined

      if (typeof response === 'string') {
        return response
      }

      const body
        = response && typeof response === 'object'
          ? response.html || response.text || response.result || response.data
          : undefined
      if (typeof body === 'string') {
        return body
      }

      this.#logger.warn('[Fviainboxes.getMessage] Unexpected response shape', {
        username,
        domain,
        messageId,
        response,
      })
    } catch (error) {
      this.#logger.warn('[Fviainboxes.getMessage] API failed', {
        username,
        domain,
        messageId,
        ...extractErrorMeta(error),
      })
    }

    return ''
  }

  public async listDomain(): Promise<FviainboxesResponse<string>> {
    try {
      const response = (await this.#client.http.get('/domains')) as
        | FviainboxesResponse<string>
        | undefined

      if (!Array.isArray(response?.result)) {
        this.#logger.warn('[Fviainboxes.listDomain] Unexpected response shape', { response })
        return { result: [] }
      }

      return {
        result: response.result
          .filter((domain): domain is string => typeof domain === 'string')
          .map((domain) => domain.trim().toLowerCase())
          .filter(Boolean),
      }
    } catch (error) {
      this.#logger.warn('[Fviainboxes.listDomain] API failed', extractErrorMeta(error))
    }

    return { result: [] }
  }
}
