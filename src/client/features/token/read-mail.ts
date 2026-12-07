import type { ReadMailOptions, ReadMailResult } from '../../../contracts'
import type { MailMeshContext } from '../../context'
import { createGraphClient, type GraphEmailResponse, parseGraphEmails } from '../../shared/graph'
import { refreshToken } from './refresh-token'

async function fetchGraphEmailsWithRefresh(
  ctx: MailMeshContext,
  graphClient: ReturnType<typeof createGraphClient>,
  endpoint: string,
): Promise<{ response?: GraphEmailResponse; errorMessage?: string }> {
  const authHeaders = { headers: { Authorization: `Bearer ${ctx.accessToken}` } }
  try {
    const response = await graphClient.get<GraphEmailResponse>(endpoint, authHeaders)
    return { response }
  } catch (error: unknown) {
    const axiosErr = error as { response?: { status?: number } }
    if (axiosErr?.response?.status !== 401 || !ctx.refreshToken) {
      throw error
    }
    await ctx.log('read_mail_token_expired')
    const refreshResult = await refreshToken(ctx)
    if (!refreshResult.isSuccess) {
      return { errorMessage: `Token expired and refresh failed: ${refreshResult.message}` }
    }
    const retryHeaders = { headers: { Authorization: `Bearer ${ctx.accessToken}` } }
    const response = await graphClient.get<GraphEmailResponse>(endpoint, retryHeaders)
    return { response }
  }
}

export async function readMail(
  ctx: MailMeshContext,
  options?: ReadMailOptions,
): Promise<ReadMailResult> {
  ctx.logger.info('[readMail] Started', {
    email: ctx.email,
    folder: options?.folder ?? 'Inbox',
    top: options?.top ?? 10,
  })
  const { filterSenders = [], minutes = 0, top = 10, folder = 'Inbox' } = options || {}

  await ctx.log('read_mail_start', `read_mail_start|${folder}`)

  if (!ctx.accessToken) {
    await ctx.log('read_mail_failed', 'read_mail_failed|No access token')
    return {
      isSuccess: false,
      message: 'No access token available. Please provide accessToken or call getToken() first.',
    }
  }

  try {
    const graphClient = createGraphClient(ctx.options?.proxy)
    const endpoint = `/me/mailFolders/${folder}/messages?$select=subject,receivedDateTime,from,body,parentFolderId&$top=${top}&$orderby=receivedDateTime desc`
    const fetched = await fetchGraphEmailsWithRefresh(ctx, graphClient, endpoint)
    if (fetched.errorMessage) {
      return { isSuccess: false, message: fetched.errorMessage }
    }

    const emails = parseGraphEmails(fetched.response?.value || [], {
      filterSenders,
      minutes,
      folder,
      timezoneOffsetHours: ctx.timezoneOffsetHours,
    })

    await ctx.log('read_mail_success', `read_mail_success|${emails.length}`)
    return {
      isSuccess: true,
      message: `Found ${emails.length} emails`,
      emails,
      newAccessToken: ctx.accessToken,
    }
  } catch (error) {
    ctx.logger.error('[readMail] Failed', {
      email: ctx.email,
      message: error instanceof Error ? error.message : String(error),
    })
    await ctx.log(
      'read_mail_failed',
      `read_mail_failed|${error instanceof Error ? error.message : 'Unknown error'}`,
    )
    return { isSuccess: false, message: error instanceof Error ? error.message : 'Unknown error' }
  }
}
