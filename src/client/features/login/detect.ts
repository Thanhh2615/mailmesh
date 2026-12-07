/**
 * HTML/ServerData state detector for Microsoft HTTP authentication flows.
 */

export const LOGIN_STATE = {
  SUCCESS: 'SUCCESS',
  EMAIL_ENTRY: 'EMAIL_ENTRY',
  PASSWORD_ENTRY: 'PASSWORD_ENTRY',
  KMSI: 'KMSI',
  AUTO_SUBMIT: 'AUTO_SUBMIT',
  RECOVERY_VERIFY: 'RECOVERY_VERIFY',
  PHONE_CHALLENGE: 'PHONE_CHALLENGE',
  PASSWORD_OPTION: 'PASSWORD_OPTION',
  ADD_PROOF_INTERRUPT: 'ADD_PROOF_INTERRUPT',
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  LOCKED: 'LOCKED',
  BLOCKED: 'BLOCKED',
  CAPTCHA: 'CAPTCHA',
  UNKNOWN: 'UNKNOWN',
} as const

export type LoginState = (typeof LOGIN_STATE)[keyof typeof LOGIN_STATE]

export interface LoginStateInput {
  html: string
  url?: string | undefined
  status?: number | undefined
  location?: string | undefined
}

export interface LoginStateResult {
  state: LoginState
  detail?: string | undefined
}

const has = (html: string, re: RegExp): boolean => re.test(html)

/**
 * Classify Microsoft login page state in strict priority order:
 * terminal redirects / captcha / block -> challenge screens -> credential forms.
 */
export function detectLoginState(input: LoginStateInput): LoginStateResult {
  const { html, url = '', status = 0, location = '' } = input
  const r = (state: LoginState, detail: string): LoginStateResult => ({ state, detail })

  const redirectTarget = location || url
  if (
    (status >= 300
      && status < 400
      && redirectTarget
      && !redirectTarget.includes('login.live.com'))
    || /account\.microsoft\.com|oauth20_desktop\.srf|\/oauth2\/v2\.0\//i.test(redirectTarget)
  ) {
    return r(LOGIN_STATE.SUCCESS, `redirect:${redirectTarget.slice(0, 60)}`)
  }
  if (/account\.live\.com/i.test(url) && html.includes('"apiCanary"')) {
    return r(LOGIN_STATE.SUCCESS, 'account-trusted')
  }

  if (has(html, /humanCaptchaIframe|hipform|HIPError|data-testid="humanCaptcha/i)) {
    return r(LOGIN_STATE.CAPTCHA, 'captcha')
  }

  if (has(html, /block_verify|account recovery has been blocked|permanently (?:blocked|disabled)/i)) {
    return r(LOGIN_STATE.BLOCKED, 'blocked')
  }

  if (
    has(
      html,
      /id="?StartAction|aup:|too many|unusual activity|suspicious activity|has been locked|locked your account/i,
    )
  ) {
    return r(LOGIN_STATE.LOCKED, 'locked')
  }

  if (
    has(
      html,
      /iProofSMS|"isSMSOTT"|text a code|send (?:a )?code.{0,20}phone|Verify with (?:a |your )?phone|sProofData.{0,40}SMS/i,
    )
    && !has(html, /iProofEmail|proof-confirmation-email/i)
  ) {
    return r(LOGIN_STATE.PHONE_CHALLENGE, 'phone')
  }

  if (
    has(html, /Use your password|Sign in with your password|UsePasswordInstead|switchToPassword/i)
    && has(html, /proof-confirmation|iProofEmail|VerifyIdentity|otc-confirmation/i)
  ) {
    return r(LOGIN_STATE.PASSWORD_OPTION, 'password-option-on-verify')
  }

  if (
    has(
      html,
      /proof-confirmation-email-input|id="?proof-confirmation|otc-confirmation-input|name="?iProofEmail|name="?proof"|id="?iOttText|codeEntryField|id="?iSelectProofAction|id="?iVerifyText|verify your identity|VerifyIdentity|GetOneTimeCode/i,
    )
  ) {
    return r(LOGIN_STATE.RECOVERY_VERIFY, 'recovery-verify')
  }

  if (
    has(
      html,
      /frmVerifyProof|name="?EmailAddress"|Help us protect your account|Add security info|add a way to (?:prove|verify)/i,
    )
  ) {
    return r(LOGIN_STATE.ADD_PROOF_INTERRUPT, 'proof-up')
  }

  if (
    has(html, /name="?DontShowAgain|KmsiThis|Stay signed in/i)
    || (has(html, /var ServerData\s*=/)
      && (/\bkmsi\b/i.test(html) || /"autoPost"\s*:\s*true/.test(html)))
  ) {
    return r(LOGIN_STATE.KMSI, 'kmsi')
  }

  if (
    has(
      html,
      /sErrTxt[\s\S]{0,80}(?:password|account)|that Microsoft account doesn|your account or password is incorrect|incorrect account or password/i,
    )
  ) {
    return r(LOGIN_STATE.WRONG_PASSWORD, 'wrong-password')
  }

  if (has(html, /name="?passwd"|id="?i0118|sPasswordInputLabel|"isPasswordPage"\s*:\s*true/i)) {
    return r(LOGIN_STATE.PASSWORD_ENTRY, 'password-entry')
  }

  if (has(html, /name="?loginfmt"|id="?usernameEntry|id="?i0116/i)) {
    return r(LOGIN_STATE.EMAIL_ENTRY, 'email-entry')
  }

  if (
    has(html, /<form[^>]+action=/i)
    && has(html, /onload\s*=\s*["'][^"']*submit|DoSubmit\s*\(|document\.forms\[0\]\.submit/i)
  ) {
    return r(LOGIN_STATE.AUTO_SUBMIT, 'auto-submit')
  }

  return r(LOGIN_STATE.UNKNOWN, `hpgid:${html.match(/"hpgid":\s*(\d+)/)?.[1] ?? '?'}`)
}

export function isWrongPassword(html: string): boolean {
  const indicators = [
    'incorrect',
    'wrong password',
    'sErrTxt',
    'Your account or password is incorrect',
    'password is incorrect',
  ]
  const htmlLower = html.toLowerCase()
  return indicators.some((indicator) => htmlLower.includes(indicator.toLowerCase()))
}

export function isAccountLocked(html: string): boolean {
  const indicators = [
    'account has been locked',
    'account is locked',
    'too many attempts',
    'suspicious activity',
  ]
  const htmlLower = html.toLowerCase()
  return indicators.some((indicator) => htmlLower.includes(indicator.toLowerCase()))
}

export function isRecoveryRequired(html: string): boolean {
  const indicators = ['verify your identity', 'recovery', 'proofs', 'OtcLoginEligibleProofs']
  const htmlLower = html.toLowerCase()
  return indicators.some((indicator) => htmlLower.includes(indicator.toLowerCase()))
}

export function isKmsiPage(html: string): boolean {
  if (html.includes('Stay signed in')) {
    return true
  }
  const htmlLower = html.toLowerCase()
  return htmlLower.includes('"fkmsienabled":true') || htmlLower.includes('id="kmsi"')
}
