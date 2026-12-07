/**
 * Overridable service endpoints and OAuth2 configuration contracts.
 */

export interface MailEndpoints {
  outlook?: string | undefined
  login?: string | undefined
  getToken?: string | undefined
  addMailRecovery?: string | undefined
  removeMailRecovery?: string | undefined
  changePasswordMail?: string | undefined
}

export interface OAuthConfig {
  clientId?: string | undefined
  redirectUri?: string | undefined
  scope?: string | undefined
}

export type ResolvedMailEndpoints = { [K in keyof MailEndpoints]-?: string }
export type ResolvedOAuthConfig = { [K in keyof OAuthConfig]-?: string }
