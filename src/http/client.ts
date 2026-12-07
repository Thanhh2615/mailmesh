import type { AxiosInstance, AxiosRequestConfig } from 'axios'
import axios from 'axios'
import { LoggedService } from '../contracts'
import { createStealthAgent, generateHeaders } from './fingerprint'
import { setupInterceptors } from './interceptors'
import { createProxyAgents } from './proxy'
import type {
  BrowserHeaders,
  FingerprintConfig,
  HttpClientConfig,
  ProgressCallbacks,
  ProgressEvent,
  ProxyConfig,
  ResolvedLoggingConfig,
} from './types'

/**
 * HTTP client with proxy support, fingerprint evasion, and interceptors.
 */
export class HttpClient extends LoggedService {
  readonly #client: AxiosInstance
  #proxy: ProxyConfig | undefined
  #fingerprintConfig: FingerprintConfig | undefined

  constructor(config: HttpClientConfig) {
    super(config.logging?.logger)
    this.#proxy = config.proxy
    this.#fingerprintConfig = config.fingerprint

    const loggingConfig: ResolvedLoggingConfig = {
      logRequests: config.logging?.logRequests ?? false,
      logResponses: config.logging?.logResponses ?? false,
      logErrors: config.logging?.logErrors ?? true,
      logPerformance: config.logging?.logPerformance ?? false,
      logger: config.logging?.logger ?? this.logger,
    }

    this.#client = axios.create(this.#buildAxiosConfig(config))
    setupInterceptors(this.#client, config, loggingConfig)
  }

  async get<T = unknown>(
    url: string,
    config?: AxiosRequestConfig,
    progress?: ProgressCallbacks,
  ): Promise<T> {
    const response = await this.#client.get<T>(url, this.#withProgress(config, progress))
    return response.data
  }

  async post<T = unknown, D = unknown>(
    url: string,
    data?: D,
    config?: AxiosRequestConfig,
    progress?: ProgressCallbacks,
  ): Promise<T> {
    const response = await this.#client.post<T>(url, data, this.#withProgress(config, progress))
    return response.data
  }

  async put<T = unknown, D = unknown>(
    url: string,
    data?: D,
    config?: AxiosRequestConfig,
    progress?: ProgressCallbacks,
  ): Promise<T> {
    const response = await this.#client.put<T>(url, data, this.#withProgress(config, progress))
    return response.data
  }

  async patch<T = unknown, D = unknown>(
    url: string,
    data?: D,
    config?: AxiosRequestConfig,
    progress?: ProgressCallbacks,
  ): Promise<T> {
    const response = await this.#client.patch<T>(url, data, this.#withProgress(config, progress))
    return response.data
  }

  async delete<T = unknown>(
    url: string,
    config?: AxiosRequestConfig,
    progress?: ProgressCallbacks,
  ): Promise<T> {
    const response = await this.#client.delete<T>(url, this.#withProgress(config, progress))
    return response.data
  }

  async request<T = unknown>(config: AxiosRequestConfig, progress?: ProgressCallbacks): Promise<T> {
    const response = await this.#client.request<T>(this.#withProgress(config, progress))
    return response.data
  }

  setProxy(proxy: ProxyConfig): void {
    this.#proxy = proxy
    const agents = createProxyAgents(proxy)
    this.#client.defaults.httpAgent = agents.httpAgent
    this.#client.defaults.httpsAgent = agents.httpsAgent
  }

  removeProxy(): void {
    this.#proxy = undefined
    this.#client.defaults.httpAgent = undefined
    this.#client.defaults.httpsAgent = undefined
  }

  getProxy(): ProxyConfig | undefined {
    return this.#proxy
  }

  hasProxy(): boolean {
    return this.#proxy !== undefined
  }

  getFingerprintConfig(): FingerprintConfig | undefined {
    return this.#fingerprintConfig
  }

  generateBrowserHeaders(): BrowserHeaders | undefined {
    if (!this.#fingerprintConfig?.enabled && !this.#fingerprintConfig?.preset) {
      return undefined
    }
    return generateHeaders(this.#fingerprintConfig)
  }

  rotateFingerprintHeaders(): void {
    const headers = this.generateBrowserHeaders()
    if (headers) {
      this.#applyBrowserHeaders(headers)
    }
  }

  getAxiosInstance(): AxiosInstance {
    return this.#client
  }

  setHeaders(headers: Record<string, string | number | boolean>): void {
    for (const [key, value] of Object.entries(headers)) {
      this.#client.defaults.headers.common[key] = String(value)
    }
  }

  removeHeader(key: string): void {
    delete this.#client.defaults.headers.common[key]
  }

  setTimeout(timeout: number): void {
    this.#client.defaults.timeout = timeout
  }

  #buildAxiosConfig(config: HttpClientConfig): Record<string, unknown> {
    let fingerprintHeaders: Record<string, string> = {}
    if (config.fingerprint?.enabled || config.fingerprint?.preset) {
      const browserHeaders = generateHeaders(config.fingerprint)
      fingerprintHeaders = this.#convertBrowserHeaders(browserHeaders)
    }

    const axiosConfig: Record<string, unknown> = {
      baseURL: config.baseURL,
      timeout: config.timeout || 30000,
      headers: {
        ...fingerprintHeaders,
        'Content-Type': 'application/json',
        ...config.headers,
      },
    }

    if (config.fingerprint?.shuffleCiphers) {
      axiosConfig.httpsAgent = createStealthAgent()
    }

    if (config.proxy) {
      const agents = createProxyAgents(config.proxy)
      axiosConfig.httpAgent = agents.httpAgent
      axiosConfig.httpsAgent = agents.httpsAgent
    }

    return axiosConfig
  }

  #convertBrowserHeaders(headers: BrowserHeaders): Record<string, string> {
    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(headers)) {
      if (value !== undefined) {
        result[key] = value
      }
    }
    return result
  }

  #applyBrowserHeaders(headers: BrowserHeaders): void {
    const converted = this.#convertBrowserHeaders(headers)
    for (const [key, value] of Object.entries(converted)) {
      this.#client.defaults.headers.common[key] = value
    }
  }

  #withProgress(
    config: AxiosRequestConfig = {},
    progress?: ProgressCallbacks,
  ): AxiosRequestConfig {
    if (!progress) {
      return config
    }

    const enhanced = { ...config }

    if (progress.onUploadProgress) {
      enhanced.onUploadProgress = (e) => {
        const total = e.total || 0
        const percentage = total > 0 ? Math.round((e.loaded * 100) / total) : 0
        const event: ProgressEvent = { loaded: e.loaded, total, percentage }
        progress.onUploadProgress?.(event)
      }
    }

    if (progress.onDownloadProgress) {
      enhanced.onDownloadProgress = (e) => {
        const total = e.total || 0
        const percentage = total > 0 ? Math.round((e.loaded * 100) / total) : 0
        const event: ProgressEvent = { loaded: e.loaded, total, percentage }
        progress.onDownloadProgress?.(event)
      }
    }

    return enhanced
  }
}
