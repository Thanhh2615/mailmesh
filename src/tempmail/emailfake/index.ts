import type { AxiosError } from 'axios'
import type { EmailFakeMessage, Logger } from '../../contracts'
import { noopLogger } from '../../contracts'
import { extractBalancedDiv } from '../shared/html-extract'
import { DEFAULT_EMAILFAKE_BASE_URL, EmailFakeHttpClient } from './http'

const DEFAULT_USER_AGENT
  = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

function extractApiToken(html: string): string | undefined {
  const matchToken
    = html.match(/<meta\s+name="api-token"\s+content="([^"]+)"/i)
      || html.match(/<meta\s+content="([^"]+)"\s+name="api-token"/i)
  return matchToken?.[1]
}

function parseSingleSummaryMessage(html: string): EmailFakeMessage | undefined {
  const summaryHead = html.match(
    /id="mail-summary-head"[\s\S]*?<div class="[^"]*from_div_45g45gg">([\s\S]*?)<\/div>[\s\S]*?<div class="[^"]*subj_div_45g45gg">([\s\S]*?)<\/div>/i,
  )
  if (!summaryHead) {
    return undefined
  }
  const from = (summaryHead[1] ?? '').trim()
  const subject = (summaryHead[2] ?? '').trim()
  const midMatch = html.match(/data-mid="([^"]+)"/i)
  const id = midMatch?.[1] ?? 'current'
  const bodyMatch = html.match(/<div\s[^>]*mess_bodiyy[^>]*>([\s\S]*?)<\/div>/i)
  const body = (bodyMatch?.[1] ?? '').trim()
  return { id, from, subject, body, html: body }
}

function parseRowsByRegex(source: string, pattern: RegExp): EmailFakeMessage[] {
  const messages: EmailFakeMessage[] = []
  for (let match = pattern.exec(source); match !== null; match = pattern.exec(source)) {
    const link = match[1] ?? ''
    const id = link.split('/').filter(Boolean).pop()
    if (!id) {
      continue
    }
    const rowHtml = match[2] ?? ''
    const from = rowHtml.match(/from_div_45g45gg">([\s\S]*?)<\/div>/i)?.[1]?.trim() ?? ''
    const subject = rowHtml.match(/subj_div_45g45gg">([\s\S]*?)<\/div>/i)?.[1]?.trim() ?? ''
    messages.push({ id, from, subject })
  }
  return messages
}

function parseEmailFakeInboxHtml(html: string): EmailFakeMessage[] {
  const messages: EmailFakeMessage[] = []
  const single = parseSingleSummaryMessage(html)
  if (single) {
    messages.push(single)
  }

  messages.push(
    ...parseRowsByRegex(
      html,
      /<div\s+onclick="loadInboxClientSide\('([^']+)'\)"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi,
    ),
  )

  if (messages.length === 0) {
    const tableIdx = html.indexOf('id="email-table"')
    const block = tableIdx >= 0 ? html.slice(tableIdx) : ''
    messages.push(
      ...parseRowsByRegex(
        block,
        /<a\s+href="([^"]+)"\s+class="e7m list-group-item[^"]*">([\s\S]*?)<\/a>/gi,
      ),
    )
  }

  return messages
}

/**
 * emailfake.com — HTML-scraped temp-mail service using cookie-backed mailbox sessions.
 */
export class MailEmailFake {
  readonly #client: EmailFakeHttpClient
  readonly #logger: Logger
  readonly #baseUrl: string
  #currentUsername = ''
  #currentDomain = ''

  constructor(logger: Logger = noopLogger, baseUrl: string = DEFAULT_EMAILFAKE_BASE_URL) {
    this.#logger = logger
    this.#client = EmailFakeHttpClient.get(baseUrl)
    this.#baseUrl = this.#client.getBaseUrl()
  }

  public getBaseUrl(): string {
    return this.#baseUrl
  }

  public async listDomain(): Promise<string[]> {
    try {
      const html = (await this.#client.http.get('/')) as string
      const token = extractApiToken(html)
      const domains = token ? await this.#fetchDomainsWithToken(token) : []

      if (domains.length === 0) {
        const scraped = [
          ...html.matchAll(/<p onclick="change_dropdown_list\(this\.innerHTML\)" id="([^"]+)"/gi),
        ]
          .map((m) => (m[1] ?? '').trim())
          .filter(Boolean)
        domains.push(...scraped)
      }

      const list = [...new Set(domains)]
      if (!list.includes('cloneiostrau.org')) {
        list.unshift('cloneiostrau.org')
      }
      if (!list.includes('emailfake.com')) {
        list.unshift('emailfake.com')
      }
      return list
    } catch (error) {
      this.#warn('listDomain', error, {})
    }
    return ['cloneiostrau.org', 'emailfake.com']
  }

  async #fetchDomainsWithToken(token: string): Promise<string[]> {
    try {
      const apiRes = await fetch(`${this.#baseUrl}/api/domains.php`, {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          'X-API-Token': token,
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${this.#baseUrl}/`,
          Accept: 'application/json, text/javascript, */*; q=0.01',
        },
      })
      if (!apiRes.ok) {
        return []
      }
      const domainList = (await apiRes.json()) as Array<{ ascii?: string; display?: string }>
      if (!Array.isArray(domainList)) {
        return []
      }
      return domainList
        .map((item) => item?.ascii || item?.display)
        .filter((dom): dom is string => typeof dom === 'string' && dom.trim().length > 0)
        .map((dom) => dom.trim())
    } catch (apiErr) {
      this.#warn('listDomain.api', apiErr, {})
      return []
    }
  }

  public async searchDomain(keyword: string): Promise<string[]> {
    if (!keyword || !keyword.trim()) {
      return this.listDomain()
    }
    try {
      const html = (await this.#client.http.get('/')) as string
      const token = extractApiToken(html)
      if (!token) {
        return []
      }

      const res = await fetch(
        `${this.#baseUrl}/search.php?key=${encodeURIComponent(keyword.trim())}`,
        {
          headers: {
            'User-Agent': DEFAULT_USER_AGENT,
            'X-API-Token': token,
            'X-Requested-With': 'XMLHttpRequest',
            Referer: `${this.#baseUrl}/`,
          },
        },
      )
      if (!res.ok) {
        return []
      }
      const domains = (await res.json()) as string[]
      return Array.isArray(domains) ? domains.filter(Boolean) : []
    } catch (error) {
      this.#warn('searchDomain', error, { keyword })
    }
    return []
  }

  public async createInbox(username: string, domain: string): Promise<string> {
    this.#currentUsername = username
    this.#currentDomain = domain
    try {
      this.#client.clearSession()
      const cookieVal = encodeURIComponent(`${domain}/${username}/`)
      this.#client.restoreSession(
        `inbox_ctx=${cookieVal}; s_inbox_ctx=${cookieVal}; chanstate=${cookieVal};`,
      )
      await this.#client.setMailboxUrl(`/${domain}/${encodeURIComponent(username)}/`)

      const html = (await this.#client.http.get('/')) as string
      return html.match(/id="email_ch_text">([^<]+)</i)?.[1]?.trim() ?? `${username}@${domain}`
    } catch (error) {
      this.#warn('createInbox', error, { username, domain })
    }
    return `${username}@${domain}`
  }

  public getSession(): string {
    return this.#client.getSession()
  }

  public restoreSession(surl: string): void {
    this.#client.restoreSession(surl)
  }

  public async listMessage(): Promise<EmailFakeMessage[]> {
    try {
      let html = ''
      if (this.#currentUsername && this.#currentDomain) {
        const cookieVal = encodeURIComponent(`${this.#currentDomain}/${this.#currentUsername}/`)
        const cookies = `inbox_ctx=${cookieVal}; s_inbox_ctx=${cookieVal}; chanstate=${cookieVal};`
        const res = await fetch(`${this.#baseUrl}/`, {
          headers: {
            'User-Agent': DEFAULT_USER_AGENT,
            Cookie: cookies,
          },
        })
        html = await res.text()
      } else {
        html = (await this.#client.http.get('/')) as string
      }

      return parseEmailFakeInboxHtml(html)
    } catch (error) {
      this.#warn('listMessage', error, {})
    }
    return []
  }

  public async infoMessage(username: string, domain: string, mailId: string): Promise<string> {
    try {
      const url = `${this.#baseUrl}/${domain}/${encodeURIComponent(username)}/${mailId}`
      const cookieVal = encodeURIComponent(`${domain}/${username}/${mailId}`)

      const hop1 = await fetch(url, {
        redirect: 'manual',
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Cookie: `inbox_ctx=${cookieVal}; chanstate=${cookieVal};`,
        },
      })

      const rawSetCookie = hop1.headers.get('set-cookie') || ''
      const parsedCookies = rawSetCookie
        .split(/,\s*(?=[\w-]+=)/)
        .map((c) => c.split(';')[0])
        .join('; ')

      const loc = hop1.headers.get('location') || `${this.#baseUrl}/`
      const targetUrl = loc.startsWith('http') ? loc : `${this.#baseUrl}${loc}`

      const hop2 = await fetch(targetUrl, {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Cookie: parsedCookies || `inbox_ctx=${cookieVal}; chanstate=${cookieVal};`,
        },
      })

      const html = await hop2.text()
      return extractBalancedDiv(html, /<div\s[^>]*mess_bodiyy[^>]*>/i)
    } catch (error) {
      this.#warn('infoMessage', error, { username, domain, mailId })
    }
    return ''
  }

  #warn(fn: string, error: unknown, extra: Record<string, unknown>): void {
    this.#logger.warn(`[EmailFake.${fn}] scrape failed`, {
      ...extra,
      status: (error as AxiosError | undefined)?.response?.status,
      message: error instanceof Error ? error.message : undefined,
    })
  }
}
