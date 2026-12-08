/**
 * Client, mail reading, and browser action option contracts.
 */

import type { MailEndpoints, OAuthConfig } from './endpoints'
import type { Logger } from './logger'
import type { ProgressCallback } from './progress'
import type { ProxyConfig } from './provider-types'
import type { TempMailProvider } from './tempmail'

export type LoginMethod = 'password' | 'recovery'

export interface ClientConnectionOptions {
  proxy?: ProxyConfig | undefined
  timeout?: number | undefined
}

export interface MailMeshOptions extends ClientConnectionOptions {
  maxRetry?: number | undefined
  delayMs?: number | undefined
  logUpdate?: ProgressCallback | undefined
  uidTarget?: string | undefined
  cookies?: string | undefined
  accessToken?: string | undefined
  refreshToken?: string | undefined
  logger?: Logger | undefined
  endpoints?: MailEndpoints | undefined
  oauth?: OAuthConfig | undefined
  timezoneOffsetHours?: number | undefined
  locale?: string | undefined
  emailFakeBaseUrl?: string | undefined
  customTempMailProviders?: readonly TempMailProvider[] | undefined
}

export interface ReadMailOptions {
  filterSenders?: string[] | undefined
  minutes?: number | undefined
  top?: number | undefined
  folder?: string | undefined
}

export interface RecoveryLoginOptions extends ClientConnectionOptions {
  recoveryEmail: string
  recoveryEmailPassword?: string | undefined
  maxRetry?: number | undefined
  delayMs?: number | undefined
}

export interface CreateRecoveryMailOptions {
  isUse: boolean
  domain: string
  addCharacter: boolean
  addCharacterType: 'random' | 'assign'
  random: { from: number; to: number }
  keyword: string
  maxRetries: number
  passMailTemp: string
}

export interface ChangePasswordOptions {
  type: 'random' | 'assign'
  random: { from: number; to: number }
  assign: {
    password: string
    isUse: boolean
    from: number
    to: number
  }
}

export interface BrowserLoginOptions {
  maxTimeWaitMs?: number | undefined
  maxRetry?: number | undefined
  mailRecovery?: CreateRecoveryMailOptions | undefined
  /** Display the retrieved OTP without dispatching events or verifying it. */
  stopBeforeOtpSubmit?: boolean | undefined
}

export interface BrowserTokenPayload {
  access_token: string
  refresh_token: string
  expires_in: number
  token_type: string
}

export interface BrowserRefreshTokenResponse extends BrowserTokenPayload {
  scope: string
}

export interface ReadOtpCodePayload {
  filterSenders?: string[] | undefined
  lengthCode?: number | undefined
  minutes?: number | undefined
  regex?: string | undefined
}

export interface ReadHotmailMessagesPayload {
  filterSenders?: string[] | undefined
  minutes?: number | undefined
}

export interface BrowserEmailItem {
  subject: string
  sender: string
  receivedTime: string
  folder: string
  body: string
  bodyType: string
}
