import axios from 'axios'
import type {
  MailMessage,
  ReadHotmailMessagesPayload,
  ReadOtpCodePayload,
  TimeRange,
} from '../../contracts/browser'
import { filterSenderMail, getPath, regexMatch } from '../../utils'
import type { BrowserUtilActionContext } from './context'
import type { TokenOperationsService } from './token-operations'

interface RawGraphMessage {
  subject?: string | undefined
  receivedDateTime?: string | undefined
  from?: { emailAddress?: { address?: string | undefined } | undefined } | undefined
  body?: { content?: string | undefined; contentType?: string | undefined } | undefined
}

function formatOffsetSuffix(offsetHours: number): string {
  const sign = offsetHours >= 0 ? '+' : '-'
  const abs = Math.abs(Math.trunc(offsetHours))
  return `${sign}${String(abs).padStart(2, '0')}`
}

function formatShiftedTimestamp(date: Date, offsetHours: number): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${formatOffsetSuffix(offsetHours)}`
}

export class MailReadingService {
  private readonly ctx: BrowserUtilActionContext

  constructor(
    ctx: BrowserUtilActionContext,
    private readonly tokenOps: TokenOperationsService,
  ) {
    this.ctx = ctx
  }

  public async readCodeHotMail(payload: ReadOtpCodePayload): Promise<string | undefined> {
    try {
      const { filterSenders = filterSenderMail(), lengthCode = 8, minutes = 0 } = payload
      await this.ctx.logUpdate({
        action: 'read_code_mail',
        key: 'read_code_mail_start',
        mess: `read_code_mail_start|${filterSenders.join(',')}`,
      })

      const listMail = await this.readMailHotMail({ filterSenders, minutes })
      const firstBody = listMail?.[0]?.body
      if (listMail && listMail.length > 0 && firstBody) {
        const code = regexMatch(
          firstBody,
          payload?.regex ?? `<span[^>]*>(\\d{${lengthCode}})<\\/span>`,
          1,
          this.ctx.logger,
        )

        await this.ctx.logUpdate({
          action: 'read_code_mail',
          key: 'read_code_mail_success',
          mess: `read_code_mail_success|${code}`,
        })

        return code
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      if (errorMessage.includes('TOKEN_REFRESH_FAILED_MISMATCH')) {
        this.ctx.logger.error('[MailReading.readCodeHotMail] TOKEN_MISMATCH - stop retry', {
          uid: this.ctx.account.uid,
        })
        throw error
      }

      this.ctx.logger.warn('[MailReading.readCodeHotMail] Failed', {
        uid: this.ctx.account.uid,
        filterSenders: payload.filterSenders,
        message: errorMessage,
      })
    }

    await this.ctx.logUpdate({
      action: 'read_code_mail',
      key: 'read_code_mail_failed',
      mess: 'read_code_mail_failed',
    })

    return undefined
  }

  private async fetchFolderMessages(
    folder: string,
    topCount: number,
  ): Promise<{ status: number; emails: RawGraphMessage[] } | null> {
    const url = `https://graph.microsoft.com/v1.0/me/mailFolders/${folder}/messages?$select=subject,receivedDateTime,from,body,parentFolderId&$top=${topCount}&$orderby=receivedDateTime desc`
    try {
      const response = await axios.get<{ value?: RawGraphMessage[] }>(url, {
        headers: { Authorization: `Bearer ${this.ctx.account.accessToken}` },
        timeout: 10000,
      })
      return { status: response.status, emails: response.data?.value ?? [] }
    } catch (error) {
      return this.recoverAndRetryGraphRequest(url, error)
    }
  }

  private async recoverAndRetryGraphRequest(
    url: string,
    error: unknown,
  ): Promise<{ status: number; emails: RawGraphMessage[] } | null> {
    const status = (error as { response?: { status?: number } })?.response?.status

    // Transient 5xx / network failures skip token refresh so temporary Microsoft hiccups retry cleanly
    if (!status || status >= 500) {
      this.ctx.logger.warn(
        '[readMailHotMail] Graph API 5xx/network, retry later without refresh',
        { status, message: error instanceof Error ? error.message : String(error) },
      )
      return null
    }

    this.ctx.logger.warn('[readMailHotMail] Graph API failed, trying refresh', {
      status,
      message: error instanceof Error ? error.message : String(error),
    })

    const result = await this.tokenOps.refreshTokenHotMail()
    if (!result) {
      this.ctx.logger.error(
        '[readMailHotMail] Token refresh failed - throwing error to stop retry',
      )
      throw new Error('TOKEN_REFRESH_FAILED_MISMATCH')
    }

    this.ctx.account.accessToken = result.access_token
    if (result.refresh_token) {
      this.ctx.account.refreshToken = result.refresh_token
    }

    try {
      const retryResp = await axios.get<{ value?: RawGraphMessage[] }>(url, {
        headers: { Authorization: `Bearer ${result.access_token}` },
        timeout: 10000,
      })
      return { status: retryResp.status, emails: retryResp.data?.value ?? [] }
    } catch (retryError) {
      this.ctx.logger.warn('[readMailHotMail] Retry after refresh failed', {
        message: retryError instanceof Error ? retryError.message : String(retryError),
      })
      return null
    }
  }

  private parseEmailItem(
    email: RawGraphMessage,
    index: number,
    folder: string,
    filterSenders: string[],
    timeInfo: TimeRange | undefined,
  ): MailMessage | null {
    try {
      const sender = String(getPath(email, 'from.emailAddress.address', ''))
      const senderMatch
        = !filterSenders.length
          || filterSenders.some((fs) => sender.toLowerCase().includes(fs.toLowerCase()))
      if (!senderMatch || !email.receivedDateTime) {
        return null
      }

      const offsetHours = this.ctx.timezoneOffsetHours
      const receivedUtc = new Date(email.receivedDateTime)
      const receivedLocal = new Date(receivedUtc.getTime() + offsetHours * 60 * 60 * 1000)

      if (timeInfo && (receivedLocal < timeInfo.ago || receivedLocal > timeInfo.current)) {
        return null
      }

      const body = email.body || {}
      return {
        subject: email.subject || 'No subject',
        sender,
        receivedTime: formatShiftedTimestamp(receivedLocal, offsetHours),
        folder,
        body: body.content || '',
        bodyType: body.contentType || '',
      }
    } catch (error) {
      this.ctx.logger.warn('[readMailHotMail] Email processing error', {
        index,
        message: error instanceof Error ? error.message : String(error),
      })
      return null
    }
  }

  private async readFolderSafely(
    folder: string,
    topCount: number,
    filterSenders: string[],
    timeInfo: TimeRange | undefined,
  ): Promise<MailMessage[] | null> {
    try {
      const fetched = await this.fetchFolderMessages(folder, topCount)
      if (!fetched) {
        return null
      }
      if (fetched.status === 401) {
        await this.ctx.logUpdate({
          action: 'read_mail',
          key: 'token_expired',
          mess: `token_expired|${folder}`,
        })
        return []
      }

      const validEmails: MailMessage[] = []
      fetched.emails.forEach((email, index) => {
        const parsed = this.parseEmailItem(email, index, folder, filterSenders, timeInfo)
        if (parsed) {
          validEmails.push(parsed)
        }
      })

      return validEmails.length > 0
        ? validEmails.sort((a, b) => b.receivedTime.localeCompare(a.receivedTime))
        : null
    } catch (error) {
      this.ctx.logger.warn('[readMailHotMail] Folder read error', {
        folder,
        message: error instanceof Error ? error.message : String(error),
      })
      return null
    }
  }

  private async readMailHotMail(
    payload: ReadHotmailMessagesPayload,
  ): Promise<MailMessage[] | undefined> {
    const { filterSenders = [], minutes = 0 } = payload
    const timeInfo = await this.generateTimeInfo(minutes)
    const topCount = filterSenders.length || minutes ? 10 : 5

    for (const folder of ['Inbox']) {
      const folderEmails = await this.readFolderSafely(folder, topCount, filterSenders, timeInfo)
      if (folderEmails !== null) {
        return folderEmails.length > 0 ? folderEmails : undefined
      }
    }

    return undefined
  }

  private async generateTimeInfo(minutes?: number): Promise<TimeRange | undefined> {
    if (!minutes || minutes <= 0) {
      return undefined
    }

    try {
      const currentTime = new Date()
      const currentLocalTime = new Date(
        currentTime.getTime() + this.ctx.timezoneOffsetHours * 60 * 60 * 1000,
      )
      const timeAgoLocal = new Date(currentLocalTime.getTime() - minutes * 60 * 1000)

      return { current: currentLocalTime, ago: timeAgoLocal }
    } catch (error) {
      this.ctx.logger.debug('[MailReading.generateTimeInfo] Failed', {
        minutes,
        message: String(error),
      })
    }

    return undefined
  }
}
