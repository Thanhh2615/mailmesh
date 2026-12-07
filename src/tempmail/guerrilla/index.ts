import type { AxiosError } from 'axios'
import type { GuerrillaAddress, GuerrillaList, GuerrillaMail, Logger } from '../../contracts'
import { noopLogger } from '../../contracts'
import { GuerrillaHttpClient } from './http'

/** Recommended agent parameter sent with Guerrilla Mail AJAX requests. */
const AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) mailmesh'

/**
 * guerrillamail.com — public keyless JSON API authenticated via `sid_token`.
 */
export class MailGuerrilla {
  readonly #client: GuerrillaHttpClient
  readonly #logger: Logger

  constructor(logger: Logger = noopLogger) {
    this.#logger = logger
    this.#client = GuerrillaHttpClient.get()
  }

  static readonly #fallbackDomains = [
    'guerrillamailblock.com',
    'sharklasers.com',
    'grr.la',
    'guerrillamail.com',
    'pokemail.net',
    'spam4.me',
  ]

  public async listDomain(): Promise<string[]> {
    try {
      const html = (await this.#client.http.get('https://www.guerrillamail.com/', {
        responseType: 'text',
      })) as string
      const select
        = html.match(/<select[^>]*id="gm-host-select"[^>]*>([\s\S]*?)<\/select>/i)?.[1]
          ?? html.match(/<select[^>]*name="domain"[^>]*>([\s\S]*?)<\/select>/i)?.[1]
          ?? ''
      const domains = [...select.matchAll(/<option[^>]*value="([^"]*)"/gi)]
        .map((m) => (m[1] ?? '').replace(/^@/, '').trim())
        .filter(Boolean)
      return domains.length ? domains : MailGuerrilla.#fallbackDomains
    } catch (error) {
      this.#warn('listDomain', error, {})
    }
    return MailGuerrilla.#fallbackDomains
  }

  async #call<T>(f: string, params: Record<string, string | number>): Promise<T> {
    return (await this.#client.http.get('/ajax.php', {
      params: { f, agent: AGENT, ...params },
    })) as T
  }

  public async getEmailAddress(): Promise<GuerrillaAddress> {
    try {
      return await this.#call<GuerrillaAddress>('get_email_address', { ip: '127.0.0.1' })
    } catch (error) {
      this.#warn('getEmailAddress', error, {})
    }
    return { email_addr: '', sid_token: '' }
  }

  public async setEmailUser(emailUser: string, sidToken: string): Promise<GuerrillaAddress> {
    try {
      return await this.#call<GuerrillaAddress>('set_email_user', {
        email_user: emailUser,
        sid_token: sidToken,
      })
    } catch (error) {
      this.#warn('setEmailUser', error, { emailUser })
    }
    return { email_addr: '', sid_token: sidToken }
  }

  public async getEmailList(sidToken: string, offset: number = 0): Promise<GuerrillaList> {
    try {
      return await this.#call<GuerrillaList>('get_email_list', { offset, sid_token: sidToken })
    } catch (error) {
      this.#warn('getEmailList', error, {})
    }
    return { list: [], sid_token: sidToken }
  }

  public async fetchEmail(emailId: string, sidToken: string): Promise<GuerrillaMail> {
    try {
      return await this.#call<GuerrillaMail>('fetch_email', {
        email_id: emailId,
        sid_token: sidToken,
      })
    } catch (error) {
      this.#warn('fetchEmail', error, { emailId })
    }
    return { mail_id: emailId, mail_from: '', mail_subject: '', mail_body: '' }
  }

  #warn(fn: string, error: unknown, extra: Record<string, unknown>): void {
    this.#logger.warn(`[Guerrilla.${fn}] API failed`, {
      ...extra,
      status: (error as AxiosError | undefined)?.response?.status,
      message: error instanceof Error ? error.message : undefined,
    })
  }
}
