import process from 'node:process'
import type { AxiosInstance, AxiosResponse } from 'axios'
import type {
  Logger,
  MailMeshCredentials,
  MailMeshOptions,
  ProgressCallback,
  ProxyConfig,
  ResolvedMailEndpoints,
  ResolvedOAuthConfig,
} from '../contracts'
import { noopLogger } from '../contracts'
import { HttpClient } from '../http'
import { TempMail } from '../tempmail'
import {
  createRemoveRecoveryUrl,
  DEFAULT_MAIL_ENDPOINTS,
  DEFAULT_OAUTH_CONFIG,
  DEFAULT_TIMEZONE_OFFSET_HOURS,
} from '../utils'
import { attachApiLogger } from './shared/api-logger'
import { mergeCookies } from './shared/cookie'

const LOGIN_BASE_URL = 'https://login.live.com'

export interface StepContext {
  client: AxiosInstance
  logger: Logger
  endpoints?: ResolvedMailEndpoints | undefined
  oauth?: ResolvedOAuthConfig | undefined
  locale?: string | undefined
}

export class MailMeshContext implements StepContext {
  public readonly client: AxiosInstance
  public readonly logger: Logger
  public readonly tempMail: TempMail
  public readonly uidTarget: string
  public readonly timezoneOffsetHours: number
  public readonly locale: string
  public readonly endpoints: ResolvedMailEndpoints
  public readonly oauth: ResolvedOAuthConfig

  public isLoggedIn = false

  readonly #credentials: MailMeshCredentials
  readonly #options: MailMeshOptions | undefined
  #cookies = ''
  #accessToken: string
  #refreshToken: string
  readonly #httpClient: HttpClient
  readonly #logUpdate: ProgressCallback | undefined

  constructor(credentials: MailMeshCredentials, options?: MailMeshOptions) {
    this.logger = options?.logger ?? noopLogger
    this.#credentials = credentials
    this.#options = options
    this.uidTarget = options?.uidTarget ?? ''
    this.#logUpdate = options?.logUpdate
    this.#accessToken = options?.accessToken ?? ''
    this.#refreshToken = options?.refreshToken ?? ''
    this.timezoneOffsetHours = options?.timezoneOffsetHours ?? DEFAULT_TIMEZONE_OFFSET_HOURS
    this.locale = options?.locale ?? 'en-US'

    this.endpoints = {
      outlook: options?.endpoints?.outlook ?? DEFAULT_MAIL_ENDPOINTS.outlook,
      login: options?.endpoints?.login ?? DEFAULT_MAIL_ENDPOINTS.login,
      getToken: options?.endpoints?.getToken ?? DEFAULT_MAIL_ENDPOINTS.getToken,
      addMailRecovery:
        options?.endpoints?.addMailRecovery ?? DEFAULT_MAIL_ENDPOINTS.addMailRecovery,
      removeMailRecovery:
        options?.endpoints?.removeMailRecovery ?? createRemoveRecoveryUrl(this.locale),
      changePasswordMail:
        options?.endpoints?.changePasswordMail ?? DEFAULT_MAIL_ENDPOINTS.changePasswordMail,
    }
    this.oauth = {
      clientId: options?.oauth?.clientId ?? DEFAULT_OAUTH_CONFIG.clientId,
      redirectUri: options?.oauth?.redirectUri ?? DEFAULT_OAUTH_CONFIG.redirectUri,
      scope: options?.oauth?.scope ?? DEFAULT_OAUTH_CONFIG.scope,
    }

    this.#httpClient = this.#createHttpClient(options?.proxy, options?.timeout)
    this.client = this.#httpClient.getAxiosInstance()

    const apiLogDir = process.env.MAILMESH_API_LOG || process.env.HMAIL_API_LOG
    if (apiLogDir) {
      attachApiLogger(this.client, apiLogDir)
    }

    this.tempMail = new TempMail({
      apiKeyInboxes: credentials.apiKeyInboxes,
      ...(options?.emailFakeBaseUrl !== undefined
        ? { emailFakeBaseUrl: options.emailFakeBaseUrl }
        : {}),
      customProviders: options?.customTempMailProviders,
      logger: this.logger,
    })

    if (options?.cookies) {
      this.setLoggedIn(options.cookies)
    }
  }

  public get credentials(): MailMeshCredentials {
    return this.#credentials
  }

  public get options(): MailMeshOptions | undefined {
    return this.#options
  }

  public get cookies(): string {
    return this.#cookies
  }

  public set cookies(value: string) {
    this.#cookies = value
  }

  public get accessToken(): string {
    return this.#accessToken
  }

  public set accessToken(value: string) {
    this.#accessToken = value
  }

  public get refreshToken(): string {
    return this.#refreshToken
  }

  public set refreshToken(value: string) {
    this.#refreshToken = value
  }

  public get email(): string {
    return this.credentials.email
  }

  public get password(): string {
    return this.credentials.password
  }

  public setLoggedIn(cookies: string): void {
    this.isLoggedIn = true
    this.cookies = cookies
  }

  public reset(): void {
    this.isLoggedIn = false
    this.cookies = ''
  }

  public absorbCookies(response: AxiosResponse): void {
    this.cookies = mergeCookies(this.cookies, response)
  }

  public storeTokens(result: {
    isSuccess: boolean
    accessToken?: string | undefined
    refreshToken?: string | undefined
  }): void {
    if (!result.isSuccess) {
      return
    }
    if (result.accessToken) {
      this.accessToken = result.accessToken
    }
    if (result.refreshToken) {
      this.refreshToken = result.refreshToken
    }
  }

  public async log(key: string, mess?: string): Promise<void> {
    if (this.#logUpdate) {
      await this.#logUpdate({
        action: 'hmail_axios',
        key,
        mess: mess || key,
        uidTarget: this.uidTarget,
        module: 'mailmesh',
      })
    }
  }

  #createHttpClient(proxy?: ProxyConfig, timeout?: number): HttpClient {
    return new HttpClient({
      baseURL: LOGIN_BASE_URL,
      timeout: timeout || 30000,
      fingerprint: { preset: 'CHROME_WINDOWS', shuffleCiphers: true },
      logging: { logger: this.logger },
      proxy: proxy
        ? {
            host: proxy.host,
            port: proxy.port,
            protocol: proxy.protocol ?? 'http',
            auth: proxy.auth,
          }
        : undefined,
    })
  }
}
