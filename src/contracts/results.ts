/**
 * Result shapes for HTTP client operations, account orchestration, and browser actions.
 */

import type { AccountCredentials, LoginFlowData, RecoveryEmailCredential } from './credentials'
import type { LoginStatus } from './provider-types'

export interface LoginResult {
  email: string
  status: LoginStatus
  message: string
  isSuccess: boolean
  credentials?: AccountCredentials | undefined
  cookies?: string | undefined
  redirectUrl?: string | undefined
}

export interface CheckEmailResult {
  isLive: boolean
  status: LoginStatus
  message: string
  ifExistsResult?: number | undefined
  credentials?: AccountCredentials | undefined
  loginData?: LoginFlowData | undefined
}

export interface PasswordSubmitResult {
  status: LoginStatus
  message: string
  isSuccess: boolean
  cookies?: string | undefined
  redirectUrl?: string | undefined
  newFlowData?: LoginFlowData | undefined
}

export interface RecoveryLoginResult {
  status: LoginStatus
  message: string
  isSuccess: boolean
  cookies?: string | undefined
  redirectUrl?: string | undefined
}

export interface GetTokenResult {
  status: LoginStatus
  message: string
  isSuccess: boolean
  accessToken?: string | undefined
  refreshToken?: string | undefined
  expiresIn?: number | undefined
  tokenType?: string | undefined
}

export interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number
  token_type: string
  scope?: string | undefined
}

export interface MailMessage {
  subject: string
  sender: string
  receivedTime: string
  folder: string
  body: string
  bodyType: string
}

export interface ReadMailResult {
  isSuccess: boolean
  message: string
  emails?: MailMessage[] | undefined
  newAccessToken?: string | undefined
}

export interface AddProofResult {
  isSuccess: boolean
  message: string
  addedEmail?: string | undefined
  rawBody?: string | undefined
}

export interface DeleteProofResult {
  isSuccess: boolean
  message: string
  deletedEmail?: string | undefined
  errorCode?: string | undefined
  rawBody?: string | undefined
}

export interface ChangePasswordResult {
  isSuccess: boolean
  message: string
  newApiCanary?: string | undefined
  rawBody?: string | undefined
}

export interface AccountDiagnoseStep {
  ok: boolean
  reason: string
  data?: unknown
}

export interface AccountDiagnoseResult {
  email: string
  login: AccountDiagnoseStep
  accountReady: AccountDiagnoseStep
}

export interface ListProofsResult {
  isSuccess: boolean
  message: string
  emailProofs: string[]
}

export interface AccountSetupOptions {
  newRecoveryEmail?: string | undefined
  newPassword?: string | undefined
  deleteOldRecovery?: boolean | string | undefined
}

export interface AccountStepOutcome {
  ok: boolean
  reason: string
  data?: Record<string, unknown> | undefined
}

export interface AccountSetupResult {
  isSuccess: boolean
  email: string
  login: AccountStepOutcome
  addRecovery?: AccountStepOutcome | undefined
  changePassword?: AccountStepOutcome | undefined
  removeOldRecovery?: AccountStepOutcome | undefined
  finalState: {
    recovery?: string | undefined
    passwordChanged: boolean
    newPassword?: string | undefined
    needsReauth: boolean
  }
}

export interface BrowserLoginResult {
  message: string
  status: boolean
  newPasswordMail: string | null
  newMailRecovery: RecoveryEmailCredential | null
}

export type BrowserAddRecoveryResult = BrowserLoginResult

export type BrowserChangePasswordResult = BrowserLoginResult

export interface BrowserRemoveAllResult {
  message: string
  status: boolean
}

export interface BrowserRemoveRecoveryResult {
  message: string
  status: boolean
}

export interface BrowserUnlockResult {
  message: string
  status: boolean
  newPasswordMail: string | null
}

export interface BrowserGetTokenResult {
  message: string
  status: boolean
  accessToken?: string | undefined
  refreshToken?: string | undefined
  newMailRecovery?: RecoveryEmailCredential | null | undefined
}
