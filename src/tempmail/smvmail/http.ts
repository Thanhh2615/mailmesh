import type { AxiosInstance } from 'axios'
import { HttpClient } from '../../http'

const BASE_URL_SMVMAIL = 'https://api.smvmail.com'

/** HTTP client for api.smvmail.com API with fingerprint support. */
export class MailSmvmailHttpClient {
  static #instance: MailSmvmailHttpClient | undefined
  readonly #client: HttpClient

  constructor() {
    this.#client = new HttpClient({
      baseURL: BASE_URL_SMVMAIL,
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

  public static get(): MailSmvmailHttpClient {
    if (!MailSmvmailHttpClient.#instance) {
      MailSmvmailHttpClient.#instance = new MailSmvmailHttpClient()
    }
    return MailSmvmailHttpClient.#instance
  }

  public get http(): AxiosInstance {
    return this.#client.getAxiosInstance()
  }
}
