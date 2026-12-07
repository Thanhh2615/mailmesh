import type { AxiosError } from 'axios'
import type {
  CheckEmailResult,
  ClientConnectionOptions,
  GetCredentialTypeResponse,
  LoginFlowData,
  OtcProof,
} from '../../../../contracts'
import { LOGIN_STATUS } from '../../../../contracts'
import type { StepContext } from '../../../context'

const URL_GET_CREDENTIAL_TYPE = 'https://login.live.com/GetCredentialType.srf'

function applyExistsFields(
  result: CheckEmailResult,
  ifExists: number,
  data: GetCredentialTypeResponse,
): CheckEmailResult {
  result.status = LOGIN_STATUS.SUCCESS
  result.message
    = ifExists === 0 ? 'Email exists (Microsoft account)' : 'Email exists (federated account)'
  result.isLive = true

  if (data.Credentials) {
    result.credentials = {
      hasPassword: data.Credentials.HasPassword === 1,
      prefCredential: data.Credentials.PrefCredential,
      otcLoginEligibleProofs: data.Credentials.OtcLoginEligibleProofs?.map((proof: OtcProof) => ({
        type: proof.type,
        display: proof.display,
        isDefault: proof.isDefault,
        data: proof.data,
      })),
    }
  }

  return result
}

export async function submitEmail(
  ctx: StepContext,
  email: string,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<CheckEmailResult> {
  ctx.logger.info('[submitEmail] Checking email', { email })
  const result: CheckEmailResult = {
    status: LOGIN_STATUS.ERROR,
    message: '',
    isLive: false,
  }

  try {
    const url = `${URL_GET_CREDENTIAL_TYPE}?opid=${loginData.opId}&id=38936&mkt=EN-US&lc=1033&uaid=${loginData.uaid}`

    const body = {
      checkPhones: true,
      country: '',
      federationFlags: 3,
      flowToken: loginData.flowToken,
      forceotclogin: false,
      isCookieBannerShown: false,
      isExternalFederationDisallowed: false,
      isFederationDisabled: false,
      isFidoSupported: true,
      isOtherIdpSupported: false,
      isReactLoginRequest: true,
      isRemoteConnectSupported: false,
      isRemoteNGCSupported: true,
      isSignup: false,
      originalRequest: '',
      otclogindisallowed: false,
      uaid: loginData.uaid,
      username: email,
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json; charset=utf-8',
      'client-request-id': loginData.uaid,
      correlationid: loginData.uaid,
      hpgid: '33',
      hpgact: '0',
      Referer: 'https://login.live.com/login.srf?mkt=en-US',
    }

    if (loginData.cookies) {
      headers.Cookie = loginData.cookies
    }

    const response = await ctx.client.post(url, body, {
      timeout: options?.timeout || 30000,
      headers,
    })

    const data = response.data as GetCredentialTypeResponse

    if (data.FlowToken) {
      loginData.flowToken = data.FlowToken
    }

    const setCookieHeader = response.headers['set-cookie']
    if (setCookieHeader && Array.isArray(setCookieHeader)) {
      const newCookies = setCookieHeader
        .map((cookie) => String(cookie).split(';')[0] ?? '')
        .filter(Boolean)
        .join('; ')
      loginData.cookies = loginData.cookies ? `${loginData.cookies}; ${newCookies}` : newCookies
    }

    result.ifExistsResult = data.IfExistsResult
    result.loginData = loginData

    if (data.ErrorHR) {
      result.status = LOGIN_STATUS.ERROR
      result.message = `Error: ${data.ErrorHR}`
      return result
    }

    if (data.ThrottleStatus === 1) {
      result.status = LOGIN_STATUS.THROTTLED
      result.message = 'Too many requests, try later'
      return result
    }

    const ifExists = data.IfExistsResult

    if (ifExists === 0 || ifExists === 5) {
      return applyExistsFields(result, ifExists, data)
    }

    if (ifExists === 1 || ifExists === 6) {
      result.status = LOGIN_STATUS.EMAIL_NOT_FOUND
      result.message = 'Email does not exist'
      result.isLive = false
      return result
    }

    result.status = LOGIN_STATUS.ERROR
    result.message = `Unknown IfExistsResult: ${ifExists}`
    return result
  } catch (error) {
    ctx.logger.warn('[submitEmail] Failed', {
      email,
      status: (error as AxiosError)?.response?.status,
      message: error instanceof Error ? error.message : String(error),
    })
    result.status = LOGIN_STATUS.ERROR
    result.message = error instanceof Error ? error.message : 'Unknown error'
    return result
  }
}
