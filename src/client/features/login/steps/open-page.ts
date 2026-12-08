import type { AxiosError, AxiosResponse } from 'axios'
import type { ClientConnectionOptions, LoginFlowData } from '../../../../contracts'
import type { StepContext } from '../../../context'
import { mergeCookies } from '../../../shared/cookie'
import { extractFlowToken, extractUrlPost } from '../../../shared/flow-token'

async function fetchLoginPageWithRetry(
  ctx: StepContext,
  options?: ClientConnectionOptions,
): Promise<AxiosResponse | undefined> {
  const loginUrl = ctx.endpoints?.login ?? '/login.srf?mkt=en-US'
  let response: AxiosResponse | undefined
  for (let attempt = 1; attempt <= 3; attempt++) {
    const current = await ctx.client.get(loginUrl, {
      timeout: options?.timeout || 30000,
      responseType: 'text',
      maxRedirects: 5,
      validateStatus: (s: number) => s < 500,
    })
    response = current
    if (current.status !== 403 && current.status !== 429) {
      break
    }
    ctx.logger.warn('[openLoginPage] Temporarily blocked, retrying', {
      attempt,
      status: current.status,
    })
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 4000))
    }
  }
  return response
}

export async function openLoginPage(
  ctx: StepContext,
  options?: ClientConnectionOptions,
): Promise<LoginFlowData | null> {
  ctx.logger.info('[openLoginPage] Fetching login page')
  try {
    const response = await fetchLoginPageWithRetry(ctx, options)

    if (!response || response.status >= 400) {
      ctx.logger.warn('[openLoginPage] Failed to fetch login page (blocked)', {
        status: response?.status,
      })
      return null
    }

    const html = response.data as string
    const flowToken = extractFlowToken(html)

    let uaidMatch = html.match(/"sUnauthSessionID"\s*:\s*"([a-f0-9]+)"/i)
    if (!uaidMatch) {
      uaidMatch = html.match(/"correlationId"\s*:\s*"([a-f0-9]+)"/i)
    }
    const uaid = uaidMatch?.[1] || ''

    const opId = html.match(/opid=([A-F0-9]+)/i)?.[1] || ''
    const contextId = html.match(/contextid=([A-F0-9]+)/i)?.[1] || ''
    const bk = html.match(/[&?]bk=(\d+)/)?.[1] || ''
    const urlPost = extractUrlPost(html) || ''

    if (!flowToken || !uaid || !opId) {
      ctx.logger.warn('[openLoginPage] Missing required flow data', {
        hasFlowToken: Boolean(flowToken),
        hasUaid: Boolean(uaid),
        hasOpId: Boolean(opId),
      })
      return null
    }

    const cookies = mergeCookies('', response)
    return { flowToken, uaid, opId, contextId, bk, cookies, urlPost }
  } catch (error) {
    ctx.logger.warn('[openLoginPage] Failed', {
      status: (error as AxiosError)?.response?.status,
      message: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}
