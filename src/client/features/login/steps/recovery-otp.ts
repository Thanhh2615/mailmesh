import type { AxiosError } from 'axios'
import type {
  ClientConnectionOptions,
  LoginFlowData,
  RecoveryLoginResult,
  RecoveryProof,
} from '../../../../contracts'
import { LOGIN_STATUS } from '../../../../contracts'
import type { TempMail } from '../../../../tempmail'
import type { StepContext } from '../../../context'
import { updateLoginDataCookies } from '../../../shared/cookie'
import { isKmsiPage } from '../detect'
import { handleKmsiConfirmation } from './kmsi'

const URL_GET_ONE_TIME_CODE = 'https://login.live.com/GetOneTimeCode.srf'

interface GetOneTimeCodeResponse {
  State: number
  FlowToken?: string | undefined
  ErrorHR?: string | undefined
}

export async function requestOtpCode(
  ctx: StepContext,
  email: string,
  loginData: LoginFlowData,
  proof: RecoveryProof,
  options?: ClientConnectionOptions,
): Promise<{ success: boolean; flowToken?: string | undefined; message: string }> {
  ctx.logger.info('[requestOtpCode] Requesting OTP', {
    email,
    proofType: proof?.type,
    proofDisplay: proof?.display,
  })
  try {
    const url = `${URL_GET_ONE_TIME_CODE}?mkt=en-US&id=38936`
    const body = new URLSearchParams({
      login: email,
      flowtoken: loginData.flowToken,
      purpose: 'eOTT_OtcLogin',
      channel: 'Email',
      ChallengeViewSupported: '1',
      uaid: loginData.uaid,
      AltEmailE: proof.data,
    })

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: 'https://login.live.com/',
    }
    if (loginData.cookies) {
      headers.Cookie = loginData.cookies
    }

    const response = await ctx.client.post(url, body.toString(), {
      timeout: options?.timeout || 30000,
      headers,
    })

    const data = response.data as GetOneTimeCodeResponse
    updateLoginDataCookies(loginData, response)

    if (data.ErrorHR) {
      return { success: false, message: `Error: ${data.ErrorHR}` }
    }
    if (data.State === 201) {
      return {
        success: true,
        flowToken: data.FlowToken,
        message: 'OTP code sent to recovery email',
      }
    }
    return { success: false, message: `Unknown state: ${data.State}` }
  } catch (error) {
    ctx.logger.warn('[requestOtpCode] Failed', {
      email,
      proofType: proof?.type,
      status: (error as AxiosError)?.response?.status,
      message: error instanceof Error ? error.message : String(error),
    })
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export async function submitOtpCode(
  ctx: StepContext,
  email: string,
  otpCode: string,
  loginData: LoginFlowData,
  proof: RecoveryProof,
  recoveryEmail: string,
  options?: ClientConnectionOptions,
): Promise<RecoveryLoginResult> {
  ctx.logger.info('[submitOtpCode] Submitting OTP', { email })
  const result: RecoveryLoginResult = {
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
      SentProofIDE: proof.data,
      ProofConfirmation: recoveryEmail,
      ProofType: String(proof.type),
      otc: otpCode,
      ps: '3',
      psRNGCDefaultType: '',
      psRNGCEntropy: '',
      psRNGCSLK: '',
      canary: '',
      ctx: '',
      hpgrequestid: '',
      PPFT: loginData.flowToken,
      PPSX: 'Passport',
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
      type: '27',
      LoginOptions: '3',
      lrt: '',
      lrtPartition: '',
      hisRegion: '',
      hisScaleUnit: '',
      cpr: '0',
    })

    const headers: Record<string, string> = {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://login.live.com',
      Referer: 'https://login.live.com/',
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
      result.message = 'Login successful with recovery code'
      result.isSuccess = true
      result.redirectUrl = (response.headers.location as string | undefined) || ''
      return result
    }

    const html = response.data as string
    if (isKmsiPage(html)) {
      return await handleKmsiConfirmation(ctx.client, ctx.logger, html, loginData, options)
    }
    if (html.includes('incorrect') || html.includes('wrong') || html.includes('invalid')) {
      result.status = LOGIN_STATUS.ERROR
      result.message = 'Invalid OTP code'
      return result
    }

    result.status = LOGIN_STATUS.ERROR
    result.message = 'Unknown response after OTP submission'
    return result
  } catch (error) {
    ctx.logger.warn('[submitOtpCode] Failed', {
      email,
      status: (error as AxiosError)?.response?.status,
      message: error instanceof Error ? error.message : String(error),
    })
    result.status = LOGIN_STATUS.ERROR
    result.message = error instanceof Error ? error.message : 'Unknown error'
    return result
  }
}

export async function getOtpFromRecoveryEmail(
  tempMail: TempMail,
  recoveryEmail: string,
  recoveryEmailPassword: string = '',
  maxRetry: number = 5,
  delayMs: number = 10000,
): Promise<string | undefined> {
  return tempMail.getOtpCode(recoveryEmail, recoveryEmailPassword, maxRetry, delayMs)
}
