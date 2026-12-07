import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import type { Logger, ProxyConfig } from '../contracts'
import type { HttpError } from './errors'

export type { ProxyConfig }

export interface ProxyAuth {
  username: string
  password: string
}

export interface ProgressEvent {
  loaded: number
  total?: number | undefined
  percentage: number
}

export interface ProgressCallbacks {
  onUploadProgress?: ((event: ProgressEvent) => void) | undefined
  onDownloadProgress?: ((event: ProgressEvent) => void) | undefined
}

export interface LoggingConfig {
  logRequests?: boolean | undefined
  logResponses?: boolean | undefined
  logErrors?: boolean | undefined
  logPerformance?: boolean | undefined
  logger?: Logger | undefined
}

export interface ResolvedLoggingConfig {
  logRequests: boolean
  logResponses: boolean
  logErrors: boolean
  logPerformance: boolean
  logger: Logger
}

export type BrowserName = 'chrome' | 'firefox' | 'safari' | 'edge'

export type OperatingSystem = 'windows' | 'macos' | 'linux' | 'android' | 'ios'

export type DeviceType = 'desktop' | 'mobile'

export type DesktopPreset =
  | 'CHROME_WINDOWS'
  | 'CHROME_MACOS'
  | 'CHROME_LINUX'
  | 'FIREFOX_WINDOWS'
  | 'FIREFOX_MACOS'
  | 'FIREFOX_LINUX'
  | 'SAFARI_MACOS'
  | 'EDGE_WINDOWS'

export type MobilePreset = 'CHROME_ANDROID' | 'CHROME_IOS' | 'FIREFOX_ANDROID' | 'SAFARI_IOS'

export type FingerprintPreset = DesktopPreset | MobilePreset

export interface FingerprintConfig {
  /** Enable fingerprint generation */
  enabled?: boolean | undefined
  /** Use preset configuration (recommended) */
  preset?: FingerprintPreset | undefined
  /** Locale preferences (e.g., 'en-US', 'en-GB') */
  locales?: string[] | undefined
  /** Shuffle TLS ciphers */
  shuffleCiphers?: boolean | undefined
  /**
   * Seed for consistent fingerprint generation.
   * Same seed = same fingerprint. Useful for maintaining identity per account.
   */
  seed?: string | undefined
}

export interface BrowserHeaders {
  'user-agent': string
  accept: string
  'accept-language': string
  'accept-encoding': string
  'sec-ch-ua'?: string | undefined
  'sec-ch-ua-mobile'?: string | undefined
  'sec-ch-ua-platform'?: string | undefined
  'sec-ch-ua-full-version-list'?: string | undefined
  'sec-ch-ua-model'?: string | undefined
  'sec-ch-ua-platform-version'?: string | undefined
  'sec-ch-ua-arch'?: string | undefined
  'sec-ch-ua-bitness'?: string | undefined
  'sec-ch-ua-wow64'?: string | undefined
  'sec-fetch-dest'?: string | undefined
  'sec-fetch-mode'?: string | undefined
  'sec-fetch-site'?: string | undefined
  'sec-fetch-user'?: string | undefined
  'upgrade-insecure-requests'?: string | undefined
  dnt?: string | undefined
  connection?: string | undefined
  priority?: string | undefined
  [key: string]: string | undefined
}

export interface PresetData {
  browser: BrowserName
  version: { min: number; max: number }
  os: OperatingSystem
  device: DeviceType
}

export interface HttpClientConfig {
  baseURL: string
  timeout?: number | undefined
  headers?: Record<string, string> | undefined
  proxy?: ProxyConfig | undefined
  logging?: LoggingConfig | undefined
  fingerprint?: FingerprintConfig | undefined
  transformRequest?: ((data: unknown, headers: Record<string, string>) => unknown) | undefined
  transformResponse?: (<T>(data: unknown) => T) | undefined
  onRequest?:
    | ((
        config: InternalAxiosRequestConfig,
      ) => InternalAxiosRequestConfig | Promise<InternalAxiosRequestConfig>)
    | undefined
  onResponse?:
    | (<T>(response: AxiosResponse<T>) => AxiosResponse<T> | Promise<AxiosResponse<T>>)
    | undefined
  onError?: ((error: HttpError) => Promise<never> | never) | undefined
}

declare module 'axios' {
  export interface InternalAxiosRequestConfig {
    metadata?: { startTime: number }
  }
}
