/**
 * Secret redaction helper and default browser action result shapes.
 */

import type {
  BrowserAddRecoveryResult,
  BrowserChangePasswordResult,
  BrowserGetTokenResult,
  BrowserLoginResult,
  BrowserRemoveAllResult,
  BrowserRemoveRecoveryResult,
  BrowserUnlockResult,
} from '../contracts'

/**
 * Mask secrets or API keys for diagnostic logging without exposing raw values.
 */
export function maskSecret(value?: string | null): string {
  if (!value || value.trim() === '') {
    return '<empty>'
  }
  const v = value.trim()
  if (v.length <= 10) {
    return `${v.slice(0, 2)}***(len=${v.length})`
  }
  return `${v.slice(0, 6)}…${v.slice(-4)}(len=${v.length})`
}

export const defaultResultLoginMail: BrowserLoginResult = {
  message: '',
  status: false,
  newPasswordMail: null,
  newMailRecovery: null,
}

export const defaultResultAddMailRecovery: BrowserAddRecoveryResult = {
  message: '',
  status: false,
  newPasswordMail: null,
  newMailRecovery: null,
}

export const defaultResultChangePasswordMail: BrowserChangePasswordResult = {
  message: '',
  status: false,
  newPasswordMail: null,
  newMailRecovery: null,
}

export const defaultResultRemoveAllDataMail: BrowserRemoveAllResult = {
  message: '',
  status: false,
}

export const defaultResultRemoveMailRecovery: BrowserRemoveRecoveryResult = {
  message: '',
  status: false,
}

export const defaultResultUnlockMail: BrowserUnlockResult = {
  message: '',
  status: false,
  newPasswordMail: null,
}

export const defaultResultGetTokenMail: BrowserGetTokenResult = {
  message: '',
  status: false,
  accessToken: '',
  refreshToken: '',
}
