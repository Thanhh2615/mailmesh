import axios from 'axios'
import type {
  ClientConnectionOptions,
  GetTokenResult,
  LoginMethod,
  OAuthConfig,
  ResolvedOAuthConfig,
  TokenResponse,
} from '../../../contracts'
import { LOGIN_STATUS } from '../../../contracts'
import { CLIENT_ID, REDIRECT_URI, SCOPE, URL_GET_TOKEN } from '../../../utils'
import type { MailMeshContext, StepContext } from '../../context'
import { login } from '../login/login'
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
  oauth?: ResolvedOAuthConfig,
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

export async function refreshOAuthToken(
  refreshTokenValue: string,
  options?: ClientConnectionOptions,
  oauth?: OAuthConfig,
  tokenUrl: string = URL_GET_TOKEN,
): Promise<GetTokenResult> {
  const clientId = oauth?.clientId ?? CLIENT_ID
  const scope = oauth?.scope ?? SCOPE

  try {
    const response = await axios.post<TokenResponse>(
      tokenUrl,
      new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: refreshTokenValue,
        scope,
      }).toString(),
      {
        timeout: options?.timeout || 30000,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
      },
    )
    return response.status === 200 && response.data.access_token
      ? buildTokenSuccessResult(response.data, 'Token refreshed successfully')
      : buildTokenErrorResult('Failed to refresh token')
  } catch (error) {
    return buildTokenErrorResult(error instanceof Error ? error.message : 'Unknown error')
  }
}

export async function getToken(
  ctx: MailMeshContext,
  defaultMethod: LoginMethod = 'password',
): Promise<GetTokenResult> {
  ctx.logger.info('[getToken] Started', { email: ctx.email })
  try {
    if (!ctx.isLoggedIn) {
      const loginResult = await login(ctx, defaultMethod)
      if (!loginResult.isSuccess) {
        return {
          status: loginResult.status,
          message: `Login failed: ${loginResult.message}`,
          isSuccess: false,
        }
      }
    }

    await ctx.log('get_token_start')
    const result = await fetchOAuthToken(ctx, ctx.email, ctx.cookies, ctx.options)
    ctx.storeTokens(result)
    await ctx.log(
      result.isSuccess ? 'get_token_success' : 'get_token_failed',
      result.isSuccess ? undefined : `get_token_failed|${result.message}`,
    )
    return result
  } catch (error) {
    ctx.logger.error('[getToken] Failed', {
      email: ctx.email,
      message: error instanceof Error ? error.message : String(error),
    })
    await ctx.log(
      'get_token_failed',
      `get_token_failed|${error instanceof Error ? error.message : 'Unknown error'}`,
    )
    return buildTokenErrorResult(error instanceof Error ? error.message : 'Unknown error')
  }
}

export async function refreshToken(
  ctx: MailMeshContext,
  refreshTokenArg?: string,
): Promise<GetTokenResult> {
  const tokenToUse = refreshTokenArg || ctx.refreshToken
  if (!tokenToUse) {
    return buildTokenErrorResult('No refresh token provided')
  }
  await ctx.log('refresh_token_start')
  const result = await refreshOAuthToken(tokenToUse, ctx.options, ctx.oauth, ctx.endpoints.getToken)
  ctx.storeTokens(result)
  await ctx.log(
    result.isSuccess ? 'refresh_token_success' : 'refresh_token_failed',
    result.isSuccess ? undefined : `refresh_token_failed|${result.message}`,
  )
  return result
}
