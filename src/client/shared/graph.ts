import type { MailMessage, ProxyConfig } from '../../contracts'
import { HttpClient } from '../../http'
import { DEFAULT_TIMEZONE_OFFSET_HOURS } from '../../utils'

export interface GraphEmailItem {
  subject?: string | undefined
  receivedDateTime?: string | undefined
  from?: { emailAddress?: { address?: string | undefined } | undefined } | undefined
  body?: { content?: string | undefined; contentType?: string | undefined } | undefined
  parentFolderId?: string | undefined
}

export interface GraphEmailResponse {
  value?: GraphEmailItem[] | undefined
}

export function createGraphClient(proxy?: ProxyConfig): HttpClient {
  return new HttpClient({
    baseURL: 'https://graph.microsoft.com/v1.0',
    timeout: 30000,
    fingerprint: { preset: 'CHROME_WINDOWS', shuffleCiphers: true },
    proxy: proxy
      ? {
          host: proxy.host,
          port: proxy.port,
          protocol: proxy.protocol ?? 'http',
          auth: proxy.auth,
        }
      : undefined,
  })
}

export interface ParseGraphEmailsFilters {
  filterSenders: string[]
  minutes: number
  folder: string
  timezoneOffsetHours?: number | undefined
}

function shouldKeepGraphEmail(
  email: GraphEmailItem,
  filterSenders: string[],
  timeAgo: Date | null,
): boolean {
  const sender = email?.from?.emailAddress?.address || ''
  if (
    filterSenders.length > 0
    && !filterSenders.some((fs) => sender.toLowerCase().includes(fs.toLowerCase()))
  ) {
    return false
  }
  if (!email.receivedDateTime) {
    return false
  }
  const receivedUtc = new Date(email.receivedDateTime)
  return !(timeAgo && receivedUtc < timeAgo)
}

function toMailMessage(
  email: GraphEmailItem,
  filters: ParseGraphEmailsFilters,
  timeAgo: Date | null,
  offsetHours: number,
): MailMessage | null {
  if (!shouldKeepGraphEmail(email, filters.filterSenders, timeAgo) || !email.receivedDateTime) {
    return null
  }
  const receivedUtc = new Date(email.receivedDateTime)
  const receivedLocalTime = new Date(receivedUtc.getTime() + offsetHours * 60 * 60 * 1000)
  const body = email.body || {}
  return {
    subject: email.subject || '',
    sender: email?.from?.emailAddress?.address || '',
    receivedTime: receivedLocalTime.toISOString(),
    folder: filters.folder,
    body: body.content || '',
    bodyType: body.contentType || '',
  }
}

function safeParseGraphItem(
  email: GraphEmailItem,
  filters: ParseGraphEmailsFilters,
  timeAgo: Date | null,
  offsetHours: number,
): MailMessage | null {
  try {
    return toMailMessage(email, filters, timeAgo, offsetHours)
  } catch {
    return null
  }
}

export function parseGraphEmails(
  rawEmails: GraphEmailItem[],
  filters: ParseGraphEmailsFilters,
): MailMessage[] {
  const offsetHours = filters.timezoneOffsetHours ?? DEFAULT_TIMEZONE_OFFSET_HOURS
  const timeAgo = filters.minutes > 0 ? new Date(Date.now() - filters.minutes * 60 * 1000) : null
  const emails: MailMessage[] = []

  for (const email of rawEmails) {
    const msg = safeParseGraphItem(email, filters, timeAgo, offsetHours)
    if (msg) {
      emails.push(msg)
    }
  }

  return emails.sort((a, b) => b.receivedTime.localeCompare(a.receivedTime))
}
