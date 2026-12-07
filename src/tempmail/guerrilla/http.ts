import type { AxiosInstance } from 'axios'
import { HttpClient } from '../../http'

const BASE_URL_GUERRILLA = 'https://api.guerrillamail.com'

/** HTTP client for guerrillamail.com JSON API (keyless, sid_token session). */
export class GuerrillaHttpClient {
  static #instance: GuerrillaHttpClient | undefined
  readonly #client: HttpClient

  constructor() {
    this.#client = new HttpClient({
      baseURL: BASE_URL_GUERRILLA,
      timeout: 300000,
      fingerprint: {
        preset: 'CHROME_WINDOWS',
        shuffleCiphers: true,
      },
      onRequest: (config) => {
        config.headers.set('accept', 'application/json', true)
        // Force identity encoding because Node HTTP stacks without zstd support return garbled bodies.
        config.headers.set('accept-encoding', 'identity', true)
        return config
      },
    })

    this.#client.getAxiosInstance().interceptors.response.use(
      (response) => response.data,
      (error) => Promise.reject(error),
    )
  }

  public static get(): GuerrillaHttpClient {
    if (!GuerrillaHttpClient.#instance) {
      GuerrillaHttpClient.#instance = new GuerrillaHttpClient()
    }
    return GuerrillaHttpClient.#instance
  }

  public get http(): AxiosInstance {
    return this.#client.getAxiosInstance()
  }
}
