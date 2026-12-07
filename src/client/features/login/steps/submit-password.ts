import type { AxiosError } from 'axios'
import type {
  ClientConnectionOptions,
  LoginFlowData,
  LoginStatus,
  PasswordSubmitResult,
} from '../../../../contracts'
import { LOGIN_STATUS } from '../../../../contracts'
import type { StepContext } from '../../../context'
import { updateLoginDataCookies } from '../../../shared/cookie'
import { extractFlowDataFromHtml } from '../../../shared/flow-token'
import { detectLoginState, isKmsiPage, LOGIN_STATE, type LoginStateResult } from '../detect'
import { followAutoSubmitForm } from './auto-submit'
import { handleKmsiConfirmation, settleServerDataKmsi } from './kmsi'

async function dispatchDetectedPasswordState(
  ctx: StepContext,
  html: string,
  detected: LoginStateResult,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<PasswordSubmitResult> {
  const withFlow = (status: LoginStatus, message: string): PasswordSubmitResult => {
    const result: PasswordSubmitResult = { status, message, isSuccess: false, cookies: loginData.cookies }
    const fd = extractFlowDataFromHtml(html, loginData)
    if (fd) {
      result.newFlowData = fd
    }
    return result
  }

  switch (detected.state) {
    case LOGIN_STATE.KMSI: {
      if (isKmsiPage(html)) {
        const kmsiResult = await handleKmsiConfirmation(
          ctx.client,
          ctx.logger,
          html,
          loginData,
          options,
        )
        return { ...kmsiResult, newFlowData: undefined }
      }
      const settled = await settleServerDataKmsi(ctx.client, html, loginData.cookies)
      if (settled.isSuccess && settled.cookies) {
        loginData.cookies = settled.cookies
        return {
          status: LOGIN_STATUS.SUCCESS,
          message: 'Login successful (KMSI)',
          isSuccess: true,
          cookies: settled.cookies,
          redirectUrl: settled.redirectUrl,
          newFlowData: undefined,
        }
      }
      return withFlow(
        LOGIN_STATUS.ERROR,
        'kmsi_settle_failed: encountered "Stay signed in" prompt but failed to submit/redirect',
      )
    }

    case LOGIN_STATE.AUTO_SUBMIT: {
      const followResult = await followAutoSubmitForm(
        ctx.client,
        ctx.logger,
        html,
        loginData,
        options,
      )
      return { ...followResult, newFlowData: undefined }
    }

    case LOGIN_STATE.SUCCESS:
      return { status: LOGIN_STATUS.SUCCESS, message: 'Login successful', isSuccess: true, cookies: loginData.cookies }

    case LOGIN_STATE.WRONG_PASSWORD:
      return { status: LOGIN_STATUS.WRONG_PASSWORD, message: 'Wrong password', isSuccess: false, cookies: loginData.cookies }

    case LOGIN_STATE.LOCKED:
      return { status: LOGIN_STATUS.LOCKED, message: 'Account is locked', isSuccess: false, cookies: loginData.cookies }

    case LOGIN_STATE.BLOCKED:
      return withFlow(
        LOGIN_STATUS.ERROR,
        'account_blocked: Microsoft permanently blocked/disabled this account; manual recovery required',
      )

    case LOGIN_STATE.RECOVERY_VERIFY:
      return withFlow(LOGIN_STATUS.RECOVERY_REQUIRED, 'Recovery verification required')

    case LOGIN_STATE.PASSWORD_OPTION:
      return withFlow(
        LOGIN_STATUS.RECOVERY_REQUIRED,
        'password_option_available: verification screen offers password sign-in fallback',
      )

    case LOGIN_STATE.ADD_PROOF_INTERRUPT:
      return withFlow(
        LOGIN_STATUS.ERROR,
        'proof_up_required: Microsoft requested security info addition (proof-up), not yet automated',
      )

    case LOGIN_STATE.PHONE_CHALLENGE:
      return withFlow(
        LOGIN_STATUS.ERROR,
        'phone_otp_not_implemented: Microsoft requested SMS phone OTP, not implemented in HTTP flow',
      )

    case LOGIN_STATE.CAPTCHA:
      return withFlow(
        LOGIN_STATUS.ERROR,
        'captcha_required: human verification captcha encountered; requires browser flow',
      )

    default: {
      const title = html.match(/<title>([^<]{0,80})<\/title>/i)?.[1]?.trim()
      return withFlow(
        LOGIN_STATUS.ERROR,
        `unknown_login_state: unrecognized page after password submission (${detected.detail ?? 'unknown'}${title ? `, title="${title}"` : ''})`,
      )
    }
  }
}

export async function submitPassword(
  ctx: StepContext,
  email: string,
  password: string,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<PasswordSubmitResult> {
  ctx.logger.info('[submitPassword] Submitting password', { email })
  const result: PasswordSubmitResult = {
    status: LOGIN_STATUS.ERROR,
    message: '',
    isSuccess: false,
  }

  try {
    const urlParams = new URLSearchParams({
      mkt: 'en-US',
      uaid: loginData.uaid,
      pid: '0',
      opid: loginData.opId,
    })
    if (loginData.contextId) {
      urlParams.set('contextid', loginData.contextId)
    }
    if (loginData.bk) {
      urlParams.set('bk', loginData.bk)
    }
    const url = `/ppsecure/post.srf?${urlParams.toString()}`

    const formData = new URLSearchParams({
      ps: '2',
      psRNGCDefaultType: '',
      psRNGCEntropy: '',
      psRNGCSLK: '',
      canary: '',
      ctx: '',
      hpgrequestid: '',
      PPFT: loginData.flowToken,
      PPSX: 'Pas',
      NewUser: '1',
      FoundMSAs: '',
      fspost: '0',
      i21: '0',
      CookieDisclosure: '0',
      IsFidoSupported: '1',
      isSignupPost: '0',
      isRecoveryAttemptPost: '0',
      i13: '0',
      login: email,
      loginfmt: email,
      type: '11',
      LoginOptions: '3',
      lrt: '',
      lrtPartition: '',
      hisRegion: '',
      hisScaleUnit: '',
      cpr: '0',
      passwd: password,
    })

    const headers: Record<string, string> = {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://login.live.com',
      Referer: 'https://login.live.com/login.srf?mkt=en-US',
    }
    if (loginData.cookies) {
      headers.Cookie = loginData.cookies
    }

    const response = await ctx.client.post(url, formData.toString(), {
      timeout: options?.timeout || 30000,
      headers,
      responseType: 'text',
      maxRedirects: 0,
      validateStatus: (status: number) => status < 400,
    })

    updateLoginDataCookies(loginData, response)
    result.cookies = loginData.cookies

    if (response.status === 302) {
      result.status = LOGIN_STATUS.SUCCESS
      result.message = 'Login successful'
      result.isSuccess = true
      result.redirectUrl = (response.headers.location as string | undefined) || ''
      return result
    }

    const html = response.data as string
    const detected = detectLoginState({ html, url: response.config?.url, status: response.status })
    ctx.logger.info('[submitPassword] detected state', {
      state: detected.state,
      detail: detected.detail,
    })

    return await dispatchDetectedPasswordState(ctx, html, detected, loginData, options)
  } catch (error) {
    ctx.logger.warn('[submitPassword] Failed', {
      email,
      status: (error as AxiosError)?.response?.status,
      message: error instanceof Error ? error.message : String(error),
    })
    result.status = LOGIN_STATUS.ERROR
    result.message = error instanceof Error ? error.message : 'Unknown error'
    return result
  }
}
