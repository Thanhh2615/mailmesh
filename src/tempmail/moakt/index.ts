import type { AxiosError } from 'axios'
import type { Logger, MoaktMessage } from '../../contracts'
import { noopLogger } from '../../contracts'
import { extractBalancedDiv } from '../shared/html-extract'
import { MoaktHttpClient } from './http'

function stripTags(value: string): string {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseMoaktRow(row: string): MoaktMessage | undefined {
  const link = row.match(/href="[^"]*\/email\/([^"/]+)\/?"[^>]*>([\s\S]*?)<\/a>/i)
  if (!link) {
    return undefined
  }
  const id = (link[1] ?? '').trim()
  const subject = stripTags(link[2] ?? '')
  const senderCell = row.match(/id="email-sender"[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? ''
  const email = senderCell.match(/show_sender_email\([^,]*,\s*'([^']+)'/i)?.[1]
  const from = email ?? stripTags(senderCell)
  return { id, subject, from }
}

function parseMoaktInboxHtml(html: string): MoaktMessage[] {
  const block = html.match(/id="email_message_list"([\s\S]*?)<\/table>/i)?.[1] ?? ''
  const messages: MoaktMessage[] = []
  for (const row of block.split(/<tr[ >]/i)) {
    const parsed = parseMoaktRow(row)
    if (parsed) {
      messages.push(parsed)
    }
  }
  return messages
}

/**
 * moakt.com — HTML-scraped temp-mail service using cookie-backed inbox sessions.
 */
export class MailMoakt {
  readonly #client: MoaktHttpClient
  readonly #logger: Logger

  constructor(logger: Logger = noopLogger) {
    this.#logger = logger
    this.#client = MoaktHttpClient.get()
  }

  public async listDomain(): Promise<string[]> {
    try {
      const html = (await this.#client.http.get('/en/')) as string
      const select = html.match(/<select[^>]*name="domain"[^>]*>([\s\S]*?)<\/select>/i)?.[1] ?? ''
      return [...select.matchAll(/<option[^>]*value="([^"]*)"/gi)]
        .map((m) => (m[1] ?? '').replace(/^@/, '').trim())
        .filter(Boolean)
    } catch (error) {
      this.#warn('listDomain', error, {})
    }
    return []
  }

  public async createInbox(username: string, domain: string): Promise<string> {
    try {
      this.#client.clearSession()
      const body = new URLSearchParams({
        domain,
        username,
        setemail: 'Create',
        preferred_domain: '',
      }).toString()

      await this.#client.http.post('/en/inbox', body, {
        maxRedirects: 0,
        validateStatus: (s) => s >= 200 && s < 400,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      })

      const html = (await this.#client.http.get('/en/inbox')) as string
      return html.match(/[\w.+-]+@[\w.-]+/)?.[0] ?? `${username}@${domain}`
    } catch (error) {
      this.#warn('createInbox', error, { username, domain })
    }
    return `${username}@${domain}`
  }

  public getSession(): string {
    return this.#client.getSession()
  }

  public restoreSession(tmSession: string): void {
    this.#client.restoreSession(tmSession)
  }

  public async listMessage(): Promise<MoaktMessage[]> {
    try {
      const html = (await this.#client.http.get('/en/inbox')) as string
      return parseMoaktInboxHtml(html)
    } catch (error) {
      this.#warn('listMessage', error, {})
    }
    return []
  }

  public async infoMessage(mailId: string): Promise<string> {
    try {
      const html = (await this.#client.http.get(`/en/email/${mailId}`)) as string
      const body = extractBalancedDiv(html, /<div\s[^>]*email-body[^>]*>/i)
      if (body) {
        return body
      }
      return (await this.#client.http.get(`/en/email/${mailId}/content/source`)) as string
    } catch (error) {
      this.#warn('infoMessage', error, { mailId })
    }
    return ''
  }

  #warn(fn: string, error: unknown, extra: Record<string, unknown>): void {
    this.#logger.warn(`[Moakt.${fn}] scrape failed`, {
      ...extra,
      status: (error as AxiosError | undefined)?.response?.status,
      message: error instanceof Error ? error.message : undefined,
    })
  }
}
