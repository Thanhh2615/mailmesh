import axios from 'axios'
import type { Page } from 'playwright-core'
import type {
  BrowserRefreshTokenResponse,
  BrowserTokenPayload,
} from '../../contracts/browser'
import {
  buildUrl,
  CLIENT_ID,
  delay,
  getPath,
  REDIRECT_URI,
  SCOPE,
} from '../../utils'
import type { BrowserUtilActionContext } from './context'
import { pageUtilScripts } from './script'

interface LocalhostRedirectData {
  reloadButton?: { reloadUrl?: string }
  summary?: { failedUrl?: string }
}

async function collectGraphAddresses(
  ctx: BrowserUtilActionContext,
  accessToken: string,
  url: string,
  extractor: (msg: Record<string, unknown>) => string[],
): Promise<string[]> {
  const out: string[] = []
  try {
    const response = await axios.get<{ value?: Record<string, unknown>[] }>(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 10000,
      validateStatus: () => true,
    })
    if (response.status !== 200) {
      return out
    }
    const messages = response.data?.value ?? []
    out.push(...messages.flatMap(extractor).filter(Boolean))
  } catch (error) {
    ctx.logger.warn('[TokenOperations.verifyTokenOwner] collect failed', {
      message: error instanceof Error ? error.message : String(error),
    })
  }
  return out
}

export class TokenOperationsService {
  private readonly ctx: BrowserUtilActionContext

  constructor(ctx: BrowserUtilActionContext) {
    this.ctx = ctx
  }

  public async getTokenHotMail(page?: Page): Promise<BrowserTokenPayload | undefined> {
    try {
      const activePage = page ?? this.ctx.browserDriver.getPage()
      const data = await activePage.evaluate<LocalhostRedirectData | undefined>(
        `(${pageUtilScripts.getUrlLocalhost})()`,
      )

      const urlLocal = this.resolveRedirectUrl(activePage, data)
      await this.ctx.logUpdate({
        action: 'get_token_mail',
        key: 'get_token_mail_url',
        mess: 'get_token_mail_url',
      })

      const decodedUrlLocal = urlLocal ? decodeURIComponent(urlLocal) : undefined
      if (!decodedUrlLocal?.includes(`${REDIRECT_URI}/?code`)) {
        return undefined
      }

      const authorizationCode = String(getPath(decodedUrlLocal.match(/code=([^&]*)/), [1], ''))
      await this.ctx.logUpdate({
        action: 'get_token_mail',
        key: 'get_token_mail_authorization_code',
        mess: 'get_token_mail_authorization_code',
      })

      return await this.exchangeAuthorizationCode(authorizationCode)
    } catch (error) {
      this.ctx.logger.warn('[TokenOperations.getTokenHotMail] Failed', {
        uid: this.ctx.account.uid,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return undefined
  }

  private resolveRedirectUrl(
    activePage: Page,
    data: LocalhostRedirectData | undefined,
  ): string | undefined {
    const fromScript = data?.summary?.failedUrl || data?.reloadButton?.reloadUrl
    if (fromScript) {
      return fromScript
    }
    const pageUrl = activePage.url()
    return pageUrl && pageUrl.includes(`${REDIRECT_URI}/?code`) ? pageUrl : undefined
  }

  private async exchangeAuthorizationCode(
    authorizationCode: string,
  ): Promise<BrowserTokenPayload | undefined> {
    const params = new URLSearchParams()
    params.append('code', authorizationCode)
    params.append('grant_type', 'authorization_code')
    params.append('redirect_uri', REDIRECT_URI)
    params.append('client_id', CLIENT_ID)

    const response = await axios.post<BrowserTokenPayload>(this.ctx.endpoints.getToken, params, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
    })
    if (response.status !== 200) {
      return undefined
    }

    await this.warnIfOwnerMismatches(
      response.data.access_token,
      'get_token_mail',
      'get_token_mail_owner_warn',
      '[TokenOperations.getTokenHotMail]',
    )
    return response.data
  }

  public async refreshTokenHotMail(): Promise<BrowserRefreshTokenResponse | undefined> {
    try {
      if (!this.ctx.account.refreshToken) {
        await this.ctx.logUpdate({
          action: 'refresh_token_mail',
          key: 'no_data_refresh_token_mail',
          mess: 'no_data_refresh_token_mail',
        })
        return undefined
      }

      const params = new URLSearchParams()
      params.append('client_id', CLIENT_ID)
      params.append('grant_type', 'refresh_token')
      params.append('refresh_token', this.ctx.account.refreshToken)

      const response = await axios.post<BrowserRefreshTokenResponse>(
        this.ctx.endpoints.getToken,
        params,
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
        },
      )

      if (response.status === 200) {
        await this.warnIfOwnerMismatches(
          response.data.access_token,
          'refresh_token_mail',
          'refresh_token_mail_owner_warn',
          '[TokenOperations.refreshTokenHotMail]',
        )
        await this.ctx.logUpdate({
          action: 'refresh_token_mail',
          key: 'refresh_token_mail_success',
          mess: `refresh_token_mail_success|${String(response.data)}`,
        })
        return response.data
      }
    } catch (error) {
      this.ctx.logger.warn('[TokenOperations.refreshTokenHotMail] Failed', {
        uid: this.ctx.account.uid,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    await this.ctx.logUpdate({
      action: 'refresh_token_mail',
      key: 'refresh_token_mail_failed',
      mess: 'refresh_token_mail_failed',
    })
    return undefined
  }

  private async warnIfOwnerMismatches(
    accessToken: string,
    action: string,
    key: string,
    logPrefix: string,
  ): Promise<void> {
    const ownerStatus = await this.verifyTokenOwner(accessToken)
    if (ownerStatus !== 'mismatch') {
      return
    }
    const expectedEmail = (this.ctx.account.email || '').toLowerCase()
    this.ctx.logger.warn(
      `${logPrefix} Heuristic owner check mismatch, but preserving valid OAuth token`,
      { expected: expectedEmail, uid: this.ctx.account.uid },
    )
    await this.ctx.logUpdate({
      action,
      key,
      mess: `${key}|expected=${expectedEmail}`,
    })
  }

  /**
   * Verify token owner via Mail.ReadWrite Graph folders without requiring `User.Read`.
   */
  private async verifyTokenOwner(accessToken: string): Promise<'match' | 'mismatch' | 'unknown'> {
    const expected = (this.ctx.account.email || '').trim().toLowerCase()
    if (!expected || !accessToken) {
      return 'unknown'
    }

    const [inboxAddresses, sentAddresses] = await Promise.all([
      collectGraphAddresses(
        this.ctx,
        accessToken,
        'https://graph.microsoft.com/v1.0/me/mailFolders/Inbox/messages?$select=toRecipients&$top=10',
        (msg) => {
          const rawRecipients = (msg as { toRecipients?: unknown }).toRecipients
          const recipients = Array.isArray(rawRecipients)
            ? (rawRecipients as Array<{ emailAddress?: { address?: string } }>)
            : []
          return recipients.map((r) => r?.emailAddress?.address ?? '')
        },
      ),
      collectGraphAddresses(
        this.ctx,
        accessToken,
        'https://graph.microsoft.com/v1.0/me/mailFolders/SentItems/messages?$select=from&$top=5',
        (msg) => {
          const from = (msg as { from?: { emailAddress?: { address?: string } } }).from
          return [from?.emailAddress?.address ?? '']
        },
      ),
    ])

    const normalized = [...inboxAddresses, ...sentAddresses]
      .map((a) => a.trim().toLowerCase())
      .filter((a) => a.length > 0)

    if (normalized.length === 0) {
      return 'unknown'
    }

    return normalized.includes(expected) ? 'match' : 'mismatch'
  }

  public async gotoUrlLocalhost(): Promise<boolean> {
    try {
      const url = buildUrl('https://login.live.com/oauth20_authorize.srf', {
        response_type: 'code',
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        scope: SCOPE,
        login_hint: this.ctx.account.email,
      })

      await this.ctx.browserDriver
        .getPage()
        .smartActions.smartEvaluate.evaluateWithParams(pageUtilScripts.gotoUrl, [url])

      await delay(5000)
      return true
    } catch (error) {
      this.ctx.logger.warn('[TokenOperations.gotoUrlLocalhost] Failed', {
        uid: this.ctx.account.uid,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return false
  }
}
