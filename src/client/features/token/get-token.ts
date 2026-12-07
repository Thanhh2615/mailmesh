import type { GetTokenResult, LoginMethod } from '../../../contracts'
import { LOGIN_STATUS } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { login } from '../login/login'
import { fetchOAuthToken } from './token-exchange'

async function ensureLoggedInForToken(
  ctx: MailMeshContext,
  defaultMethod: LoginMethod,
): Promise<GetTokenResult | null> {
  if (ctx.isLoggedIn) {
    return null
  }
  const loginResult = await login(ctx, defaultMethod)
  if (loginResult.isSuccess) {
    return null
  }
  return {
    status: loginResult.status,
    message: `Login failed: ${loginResult.message}`,
    isSuccess: false,
  }
}

export async function getToken(
  ctx: MailMeshContext,
  defaultMethod: LoginMethod = 'password',
): Promise<GetTokenResult> {
  ctx.logger.info('[getToken] Started', { email: ctx.email })
  try {
    const loginError = await ensureLoggedInForToken(ctx, defaultMethod)
    if (loginError) {
      return loginError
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
    return {
      status: LOGIN_STATUS.ERROR,
      message: error instanceof Error ? error.message : 'Unknown error',
      isSuccess: false,
    }
  }
}
