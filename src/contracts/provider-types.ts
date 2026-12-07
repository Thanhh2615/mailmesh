/**
 * Core provider, status, proxy, and time-window contracts.
 */

export const MAIL_PROVIDERS = {
  HMAIL: 'hmail',
} as const

export type MailProviderType = (typeof MAIL_PROVIDERS)[keyof typeof MAIL_PROVIDERS]

export const LOGIN_STATUS = {
  SUCCESS: 'SUCCESS',
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  EMAIL_NOT_FOUND: 'EMAIL_NOT_FOUND',
  THROTTLED: 'THROTTLED',
  RECOVERY_REQUIRED: 'RECOVERY_REQUIRED',
  LOCKED: 'LOCKED',
  ERROR: 'ERROR',
} as const

export type LoginStatus = (typeof LOGIN_STATUS)[keyof typeof LOGIN_STATUS]

export interface ProxyConfig {
  host: string
  port: number
  auth?:
    | {
        username: string
        password: string
      }
    | undefined
  /** Proxy protocol: http, https, socks4, or socks5 */
  protocol?: 'http' | 'https' | 'socks4' | 'socks5' | undefined
}

export interface TimeRange {
  current: Date
  ago: Date
}
