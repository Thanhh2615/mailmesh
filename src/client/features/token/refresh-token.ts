import axios from 'axios'
import type {
  ClientConnectionOptions,
  GetTokenResult,
  OAuthConfig,
  TokenResponse,
} from '../../../contracts'
import { LOGIN_STATUS } from '../../../contracts'
import { CLIENT_ID, SCOPE, URL_GET_TOKEN } from '../../../utils'
import type { MailMeshContext } from '../../context'
import { buildTokenSuccessResult } from './token-exchange'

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
      : { status: LOGIN_STATUS.ERROR, message: 'Failed to refresh token', isSuccess: false }
  } catch (error) {
    return {
      status: LOGIN_STATUS.ERROR,
      message: error instanceof Error ? error.message : 'Unknown error',
      isSuccess: false,
    }
  }
}

export async function refreshToken(
  ctx: MailMeshContext,
  refreshTokenArg?: string,
): Promise<GetTokenResult> {
  const tokenToUse = refreshTokenArg || ctx.refreshToken
  if (!tokenToUse) {
    return {
      status: LOGIN_STATUS.ERROR,
      message: 'No refresh token provided',
      isSuccess: false,
    }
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
