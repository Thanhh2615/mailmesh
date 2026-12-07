/**
 * Temporary mail contracts, built-in site identifiers, and custom provider seam.
 */

import type { Logger } from './logger'

export const TEMP_MAIL_SITES = {
  INBOXES: 'mail_inboxes',
  FVIAINBOXES: 'mail_fviainboxes',
  MAIL_TM: 'mail_tm',
  SMVMAIL: 'mail_smvmail',
  GUERRILLA: 'mail_guerrilla',
  MOAKT: 'mail_moakt',
  EMAILFAKE: 'mail_emailfake',
} as const

export type BuiltInTempMailSite = (typeof TEMP_MAIL_SITES)[keyof typeof TEMP_MAIL_SITES]

export type TempMailSite = BuiltInTempMailSite | (string & {})

export interface TempMailProvider {
  readonly site: TempMailSite
  readonly id?: string | undefined
  readonly label?: string | undefined
  listDomains: () => Promise<string[]>
  getOtpCode: (email: string, password?: string) => Promise<string | undefined>
  getLatestMessageHtml?: (
    email: string,
    filterSenders?: readonly string[],
  ) => Promise<string | undefined>
}

export interface TempMailProviderRegistrationOptions {
  priority?: 'prepend' | 'append' | undefined
}

export interface TempMailProviderInfo {
  id: string
  label: string
  site: TempMailSite
  domains: string[]
}

export interface TempMailOptions {
  apiKeyInboxes?: string | undefined
  emailFakeBaseUrl?: string | undefined
  customProviders?: readonly TempMailProvider[] | undefined
  logger?: Logger | undefined
}

export interface OtpResult {
  code?: string | undefined
  site: TempMailSite
}

export interface ActivateTempMailPayload {
  mail: string
  pass?: string | undefined
  isCreateNewMailWithMailTm?: boolean | undefined
  maxRetries?: number | undefined
}

export interface RecoveryMailCheckResult {
  mail: string
  active: boolean
  site: TempMailSite
}

export interface CheckSiteDomainPayload {
  mail: string
  maxRetries: number
}

export * from './tempmail-dto'
