import type { AxiosInstance, AxiosResponse } from 'axios'
import { HttpClient } from '../../http'

const BASE_URL_MOAKT = 'https://moakt.com'

/**
 * HTTP client for moakt.com — HTML scraping with cookie-backed `tm_session`.
 */
export class MoaktHttpClient {
  static #instance: MoaktHttpClient | undefined
  readonly #client: HttpClient
  #cookies: Record<string, string> = {}

  constructor() {
    this.#client = new HttpClient({
      baseURL: BASE_URL_MOAKT,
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

  public clearSession(): void {
    this.#cookies = {}
  }

  public getSession(): string {
    return this.#cookies.tm_session ?? ''
  }

  public restoreSession(tmSession: string): void {
    this.#cookies = { tm_session: tmSession }
  }

  public static get(): MoaktHttpClient {
    if (!MoaktHttpClient.#instance) {
      MoaktHttpClient.#instance = new MoaktHttpClient()
    }
    return MoaktHttpClient.#instance
  }

  public get http(): AxiosInstance {
    return this.#client.getAxiosInstance()
  }
}
