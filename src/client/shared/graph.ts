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

export function parseGraphEmails(
  rawEmails: GraphEmailItem[],
  filters: ParseGraphEmailsFilters,
): MailMessage[] {
  const offsetHours = filters.timezoneOffsetHours ?? DEFAULT_TIMEZONE_OFFSET_HOURS
  const timeAgo = filters.minutes > 0 ? new Date(Date.now() - filters.minutes * 60 * 1000) : null
  const emails: MailMessage[] = []

  for (const email of rawEmails) {
    try {
      const sender = email?.from?.emailAddress?.address || ''
      if (
        filters.filterSenders.length > 0
        && !filters.filterSenders.some((fs) => sender.toLowerCase().includes(fs.toLowerCase()))
      ) {
        continue
      }
      if (!email.receivedDateTime) {
        continue
      }
      const receivedUtc = new Date(email.receivedDateTime)
      if (timeAgo && receivedUtc < timeAgo) {
        continue
      }

      const receivedLocalTime = new Date(receivedUtc.getTime() + offsetHours * 60 * 60 * 1000)
      const body = email.body || {}
      emails.push({
        subject: email.subject || '',
        sender,
        receivedTime: receivedLocalTime.toISOString(),
        folder: filters.folder,
        body: body.content || '',
        bodyType: body.contentType || '',
      })
    } catch {
      continue
    }
  }

  return emails.sort((a, b) => b.receivedTime.localeCompare(a.receivedTime))
}
