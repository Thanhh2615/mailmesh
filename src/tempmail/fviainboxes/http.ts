import type { AxiosInstance } from 'axios'
import { HttpClient } from '../../http'

const BASE_URL_FVIAINBOXES = 'https://fviainboxes.com'

/** HTTP client for fviainboxes.com API with fingerprint support (public, no API key). */
export class MailFviainboxesHttpClient {
  static #instance: MailFviainboxesHttpClient | undefined
  readonly #client: HttpClient

  constructor() {
    this.#client = new HttpClient({
      baseURL: BASE_URL_FVIAINBOXES,
      timeout: 300000,
      fingerprint: {
        preset: 'CHROME_WINDOWS',
        shuffleCiphers: true,
      },
      headers: {
        'Accept-Encoding': 'identity',
      },
      onRequest: (config) => {
        config.headers.t = Date.now()
        return config
      },
    })

    this.#client.getAxiosInstance().interceptors.response.use(
      (response) => response.data,
      (error) => Promise.reject(error),
    )
  }

  public static get(): MailFviainboxesHttpClient {
    if (!MailFviainboxesHttpClient.#instance) {
      MailFviainboxesHttpClient.#instance = new MailFviainboxesHttpClient()
    }
    return MailFviainboxesHttpClient.#instance
  }

  public get http(): AxiosInstance {
    return this.#client.getAxiosInstance()
  }
}
