import type { AxiosInstance } from 'axios'
import { HttpClient } from '../../http'

const BASE_URL_MAIL_TM = 'https://api.mail.tm'

/** HTTP client for mail.tm API with fingerprint support. */
export class MailTmHttpClient {
  static #instance: MailTmHttpClient | undefined
  readonly #client: HttpClient

  constructor() {
    this.#client = new HttpClient({
      baseURL: BASE_URL_MAIL_TM,
      timeout: 300000,
      fingerprint: {
        preset: 'CHROME_WINDOWS',
        shuffleCiphers: true,
      },
      onRequest: (config) => {
        config.headers.t = Date.now()
        // mail.tm uses API Platform content negotiation; force JSON-LD so Hydra collections parse cleanly.
        config.headers.set('accept', 'application/ld+json', true)
        return config
      },
    })

    this.#client.getAxiosInstance().interceptors.response.use(
      (response) => response.data,
      (error) => Promise.reject(error),
    )
  }

  public static get(): MailTmHttpClient {
    if (!MailTmHttpClient.#instance) {
      MailTmHttpClient.#instance = new MailTmHttpClient()
    }
    return MailTmHttpClient.#instance
  }

  public get http(): AxiosInstance {
    return this.#client.getAxiosInstance()
  }
}
