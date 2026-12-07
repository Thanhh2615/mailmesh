/**
 * Default endpoints, OAuth2 client settings, error signatures, and timing defaults.
 */

import type {
  ResolvedMailEndpoints,
  ResolvedOAuthConfig,
} from '../contracts'

export function createRemoveRecoveryUrl(locale: string = 'en-US'): string {
  return `https://account.live.com/proofs/Manage/additional?mkt=${encodeURIComponent(locale)}`
}

export const URL_OUTLOOK = 'https://outlook.live.com/mail/0/'
export const URL_LOGIN = 'https://login.live.com/login.srf?mkt=en-US'
export const URL_GET_TOKEN = 'https://login.microsoftonline.com/common/oauth2/v2.0/token'
export const URL_ADD_MAIL_RECOVERY
  = 'https://account.live.com/proofs/Add?uaid=50148bd952d946c6bfd5a8e09f28f510&mpSplit=2&apt=2'
export const URL_REMOVE_MAIL_RECOVERY = createRemoveRecoveryUrl('en-US')
export const URL_CHANGE_PASSWORD_MAIL
  = 'https://account.live.com/password/change?refd=account.microsoft.com&fref=home.banner.changepwd'

export const CLIENT_ID = '9e5f94bc-e8a4-4e73-b8be-63364c29d753'
export const REDIRECT_URI = 'https://localhost'
export const SCOPE = 'offline_access Mail.ReadWrite'

export const DEFAULT_MAIL_ENDPOINTS: ResolvedMailEndpoints = {
  outlook: URL_OUTLOOK,
  login: URL_LOGIN,
  getToken: URL_GET_TOKEN,
  addMailRecovery: URL_ADD_MAIL_RECOVERY,
  removeMailRecovery: URL_REMOVE_MAIL_RECOVERY,
  changePasswordMail: URL_CHANGE_PASSWORD_MAIL,
}

export const DEFAULT_OAUTH_CONFIG: ResolvedOAuthConfig = {
  clientId: CLIENT_ID,
  redirectUri: REDIRECT_URI,
  scope: SCOPE,
}

export const PAGE_SOURCE_ERROR = [
  'ERR_HTTP2_PROTOCOL_ERROR',
  'HTTP ERROR 503',
  'ERR_TOO_MANY_RETRIES',
  'Ref A:',
  'Service Unavailable',
]

/** Default UTC offset in hours (+7) for time-based email filtering; overridable via options. */
export const DEFAULT_TIMEZONE_OFFSET_HOURS = 7
