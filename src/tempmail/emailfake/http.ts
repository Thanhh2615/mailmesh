import type { AxiosInstance, AxiosResponse } from 'axios'
import { HttpClient } from '../../http'

export const DEFAULT_EMAILFAKE_BASE_URL = 'https://emailfake.com'

export function normalizeEmailFakeBaseUrl(baseUrl?: string): string {
  const trimmed = baseUrl?.trim().replace(/\/+$/, '')
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_EMAILFAKE_BASE_URL
}

/**
 * HTTP client for emailfake.com — HTML scraping with cookie-backed inbox selection.
 */
export class EmailFakeHttpClient {
  static #instance: EmailFakeHttpClient | undefined
  readonly #client: HttpClient
  readonly #baseUrl: string
  #cookies: Record<string, string> = {}

  constructor(baseUrl: string = DEFAULT_EMAILFAKE_BASE_URL) {
    this.#baseUrl = normalizeEmailFakeBaseUrl(baseUrl)
    this.#client = new HttpClient({
      baseURL: this.#baseUrl,
      timeout: 300000,
      fingerprint: {
        preset: 'CHROME_WINDOWS',
        shuffleCiphers: true,
      },
      onRequest: (config) => {
        config.headers.set('accept-encoding', 'identity', true)
        const cookie = this.#cookieHeader()
        if (cookie) {
          config.headers.set('cookie', cookie, true)
        }
        return config
      },
    })

    this.#client.getAxiosInstance().interceptors.response.use(
      (response) => {
        this.#capture(response)
        return response.data
      },
      (error: { response?: AxiosResponse }) => {
        if (error?.response) {
          this.#capture(error.response)
        }
        return Promise.reject(error)
      },
    )
  }

  #capture(res: AxiosResponse): void {
    const setCookie = res.headers?.['set-cookie']
    if (!Array.isArray(setCookie)) {
      return
    }
    for (const raw of setCookie) {
      const pair = raw.split(';')[0] ?? ''
      const idx = pair.indexOf('=')
      if (idx > 0) {
        this.#cookies[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim()
      }
    }
  }

  #cookieHeader(): string {
    return Object.entries(this.#cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')
  }

  public getBaseUrl(): string {
    return this.#baseUrl
  }

  public clearSession(): void {
    this.#cookies = {}
  }

  public getSession(): string {
    return this.#cookies.surl ?? ''
  }

  public restoreSession(surl: string): void {
    this.#cookies = { surl }
  }

  public async setMailboxUrl(path: string): Promise<void> {
    await this.#client.getAxiosInstance().get(path, {
      maxRedirects: 0,
      validateStatus: (s) => s >= 200 && s < 400,
    })
  }

  public static get(baseUrl: string = DEFAULT_EMAILFAKE_BASE_URL): EmailFakeHttpClient {
    const normalized = normalizeEmailFakeBaseUrl(baseUrl)
    if (normalized !== DEFAULT_EMAILFAKE_BASE_URL) {
      return new EmailFakeHttpClient(normalized)
    }
    if (!EmailFakeHttpClient.#instance) {
      EmailFakeHttpClient.#instance = new EmailFakeHttpClient(DEFAULT_EMAILFAKE_BASE_URL)
    }
    return EmailFakeHttpClient.#instance
  }

  public get http(): AxiosInstance {
    return this.#client.getAxiosInstance()
  }
}
