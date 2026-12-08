import type { AxiosInstance } from 'axios'
import type { Logger, ProxyConfig } from '../../contracts'
import { LoggedService, noopLogger } from '../../contracts'
import { HttpClient } from '../../http'

const HOST_INBOXES = 'inboxes-com.p.rapidapi.com'
const BASE_URL_INBOXES = `https://${HOST_INBOXES}/`

/** HTTP client for inboxes.com RapidAPI with fingerprint and proxy support. */
export class MailInboxesHttpClient extends LoggedService {
  static #instance: MailInboxesHttpClient | undefined
  #client: HttpClient
  #key = ''
  #proxyConfig: ProxyConfig | undefined

  constructor(logger: Logger = noopLogger) {
    super(logger)
    this.#client = this.#createClient()
  }

  #createClient(proxyConfig?: ProxyConfig): HttpClient {
    const client = new HttpClient({
      baseURL: BASE_URL_INBOXES,
      timeout: 300000,
      headers: {
        'x-rapidapi-host': HOST_INBOXES,
        'Content-Type': 'application/json',
      },
      fingerprint: {
        preset: 'CHROME_WINDOWS',
        shuffleCiphers: true,
      },
      proxy: proxyConfig
        ? {
            host: proxyConfig.host,
            port: proxyConfig.port,
            protocol: proxyConfig.protocol ?? 'http',
            auth: proxyConfig.auth,
          }
        : undefined,
      onRequest: (config) => {
        config.headers.t = Date.now()
        config.headers['x-rapidapi-key'] = this.#key
        return config
      },
    })

    client.getAxiosInstance().interceptors.response.use(
      (response) => response.data,
      (error: { code?: string; message?: string; originalError?: { code?: string } }) => {
        const errorCode = error?.code ?? error?.originalError?.code
        if ((errorCode === 'ECONNREFUSED' || errorCode === 'ENOTFOUND') && this.#proxyConfig) {
          this.logger.warn('[InboxesHttp] Proxy connection failed', {
            proxy: `${this.#proxyConfig.protocol ?? 'http'}://${this.#proxyConfig.host}:${this.#proxyConfig.port}`,
            errorCode,
            message: error.message,
          })
        }
        return Promise.reject(error)
      },
    )

    return client
  }

  public static get(logger?: Logger): MailInboxesHttpClient {
    if (logger && logger !== noopLogger) {
      return new MailInboxesHttpClient(logger)
    }
    if (!MailInboxesHttpClient.#instance) {
      MailInboxesHttpClient.#instance = new MailInboxesHttpClient()
    }
    return MailInboxesHttpClient.#instance
  }

  public get http(): AxiosInstance {
    if (!this.#key) {
      throw new Error('Key api invalid')
    }
    return this.#client.getAxiosInstance()
  }

  public setKey(key: string, proxyConfig?: ProxyConfig): void {
    this.#key = key
    this.#proxyConfig = proxyConfig

    if (proxyConfig) {
      this.#client = this.#createClient(proxyConfig)
    }
  }
}
