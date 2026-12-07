import axios from 'axios'
import type {
  ClientConnectionOptions,
  GetTokenResult,
  OAuthConfig,
  TokenResponse,
} from '../../../contracts'
import { LOGIN_STATUS } from '../../../contracts'
import { CLIENT_ID, REDIRECT_URI, SCOPE, URL_GET_TOKEN } from '../../../utils'
import type { StepContext } from '../../context'
import { fetchAuthorizationCode } from './authorize-flow'

function buildTokenErrorResult(message: string): GetTokenResult {
  return { status: LOGIN_STATUS.ERROR, message, isSuccess: false }
}

export function buildTokenSuccessResult(data: TokenResponse, message: string): GetTokenResult {
  return {
    status: LOGIN_STATUS.SUCCESS,
    message,
    isSuccess: true,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: data.expires_in,
    tokenType: data.token_type,
  }
}

export async function exchangeCodeForTokens(
  code: string,
  options?: ClientConnectionOptions,
  oauth?: Required<OAuthConfig>,
  tokenUrl: string = URL_GET_TOKEN,
): Promise<GetTokenResult> {
  const clientId = oauth?.clientId ?? CLIENT_ID
  const redirectUri = oauth?.redirectUri ?? REDIRECT_URI

  const response = await axios.post<TokenResponse>(
    tokenUrl,
    new URLSearchParams({
      code: decodeURIComponent(code),
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      client_id: clientId,
    }).toString(),
    {
      timeout: options?.timeout || 30000,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    },
  )
  return response.status === 200 && response.data.access_token
    ? buildTokenSuccessResult(response.data, 'Token retrieved successfully')
    : buildTokenErrorResult('Failed to exchange code for tokens')
}

export async function fetchOAuthToken(
  ctx: StepContext,
  email: string,
  cookies: string,
  options?: ClientConnectionOptions,
): Promise<GetTokenResult> {
  ctx.logger.info('[fetchOAuthToken] Started', { email })
  const clientId = ctx.oauth?.clientId ?? CLIENT_ID
  const redirectUri = ctx.oauth?.redirectUri ?? REDIRECT_URI
  const scope = ctx.oauth?.scope ?? SCOPE
  const tokenUrl = ctx.endpoints?.getToken ?? URL_GET_TOKEN

  try {
    const authorizeUrl = `https://login.live.com/oauth20_authorize.srf?${new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope,
      login_hint: email,
    })}`
    const code = await fetchAuthorizationCode(ctx, authorizeUrl, cookies, options)
    if (!code) {
      return buildTokenErrorResult('Failed to get authorization code')
    }
    return exchangeCodeForTokens(code, options, ctx.oauth, tokenUrl)
  } catch (error) {
    ctx.logger.error('[fetchOAuthToken] Failed', {
      email,
      message: error instanceof Error ? error.message : String(error),
    })
    return buildTokenErrorResult(error instanceof Error ? error.message : 'Unknown error')
  }
}
