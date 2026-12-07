import type {
  BuiltInTempMailSite,
  TempMailOptions,
  TempMailProvider,
  TempMailProviderInfo,
  TempMailProviderRegistrationOptions,
  TempMailSite,
} from '../contracts'
import { LoggedService, TEMP_MAIL_SITES } from '../contracts'
import { delay, maskSecret } from '../utils'
import {
  EmailFakeAdapter,
  FviainboxesAdapter,
  GuerrillaAdapter,
  InboxesAdapter,
  MailTmAdapter,
  MoaktAdapter,
  SmvmailAdapter,
} from './adapters'
import { MailEmailFake } from './emailfake'
import { Fviainboxes, isFviainboxesKnownDomain } from './fviainboxes'
import { MailGuerrilla } from './guerrilla'
import { MailInboxes } from './inboxes'
import { MailTm } from './mailtm'
import { MailMoakt } from './moakt'
import { MailSmvmail } from './smvmail'

const BUILTIN_METADATA: Record<BuiltInTempMailSite, Pick<TempMailProviderInfo, 'id' | 'label'>> = {
  [TEMP_MAIL_SITES.INBOXES]: { id: 'inboxes.com', label: 'Inboxes' },
  [TEMP_MAIL_SITES.FVIAINBOXES]: { id: 'fviainboxes.com', label: 'Fviainboxes' },
  [TEMP_MAIL_SITES.MAIL_TM]: { id: 'mail.tm', label: 'Mail.tm' },
  [TEMP_MAIL_SITES.SMVMAIL]: { id: 'smvmail.com', label: 'Smvmail' },
  [TEMP_MAIL_SITES.GUERRILLA]: { id: 'guerrillamail.com', label: 'Guerrilla Mail' },
  [TEMP_MAIL_SITES.MOAKT]: { id: 'moakt.com', label: 'Moakt' },
  [TEMP_MAIL_SITES.EMAILFAKE]: { id: 'emailfake.com', label: 'EmailFake' },
}

/**
 * TempMail — Unified strategy facade across 7 built-in public temp-mail adapters
 * and optional user-registered custom providers.
 */
export class TempMail extends LoggedService {
  readonly #providers: TempMailProvider[]
  readonly #mailInboxesApi: MailInboxes
  readonly #fviainboxesApi: Fviainboxes
  readonly #mailTmApi: MailTm
  readonly #mailSmvmailApi: MailSmvmail
  readonly #guerrillaApi: MailGuerrilla
  readonly #moaktApi: MailMoakt
  readonly #emailFakeApi: MailEmailFake

  constructor(options?: TempMailOptions) {
    super(options?.logger)

    this.#mailTmApi = new MailTm(this.logger)
    this.#mailInboxesApi = new MailInboxes(this.logger)
    this.#fviainboxesApi = new Fviainboxes(this.logger)
    this.#mailSmvmailApi = new MailSmvmail(this.logger)
    this.#guerrillaApi = new MailGuerrilla(this.logger)
    this.#moaktApi = new MailMoakt(this.logger)
    this.#emailFakeApi = new MailEmailFake(this.logger, options?.emailFakeBaseUrl)

    this.logger.info('[TempMail] API keys received', {
      apiKeyInboxes: maskSecret(options?.apiKeyInboxes),
    })

    if (options?.apiKeyInboxes) {
      this.#mailInboxesApi.setKey(options.apiKeyInboxes)
    }

    this.#providers = [
      ...(options?.customProviders ?? []),
      new InboxesAdapter(this.#mailInboxesApi),
      new FviainboxesAdapter(this.#fviainboxesApi),
      new MailTmAdapter(this.#mailTmApi),
      new SmvmailAdapter(this.#mailSmvmailApi),
      new GuerrillaAdapter(this.#guerrillaApi),
      new MoaktAdapter(this.#moaktApi),
      new EmailFakeAdapter(this.#emailFakeApi),
    ]
  }

  public get mailTm(): MailTm {
    return this.#mailTmApi
  }

  public get inboxes(): MailInboxes {
    return this.#mailInboxesApi
  }

  public get fviainboxes(): Fviainboxes {
    return this.#fviainboxesApi
  }

  public get smvmail(): MailSmvmail {
    return this.#mailSmvmailApi
  }

  public get guerrilla(): MailGuerrilla {
    return this.#guerrillaApi
  }

  public get moakt(): MailMoakt {
    return this.#moaktApi
  }

  public get emailFake(): MailEmailFake {
    return this.#emailFakeApi
  }

  public registerProvider(
    provider: TempMailProvider,
    options?: TempMailProviderRegistrationOptions,
  ): void {
    if (options?.priority === 'append') {
      this.#providers.push(provider)
      return
    }
    this.#providers.unshift(provider)
  }

  public getProvider(site: TempMailSite): TempMailProvider | undefined {
    return this.#providers.find((provider) => provider.site === site)
  }

  public getCustomProviders(): readonly TempMailProvider[] {
    return this.#providers.filter((provider) => !(provider.site in BUILTIN_METADATA))
  }

  public async listProviders(): Promise<TempMailProviderInfo[]> {
    return Promise.all(
      this.#providers.map(async (provider): Promise<TempMailProviderInfo> => {
        const meta = this.#resolveProviderMeta(provider)
        let domains: string[] = []

        try {
          domains = await provider.listDomains()
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error)
          this.logger.debug(`TempMail: ${provider.site}.listDomains failed:`, message)
        }

        return {
          ...meta,
          site: provider.site,
          domains: [
            ...new Set(
              domains
                .filter((domain): domain is string => typeof domain === 'string')
                .map((domain) => domain.trim().toLowerCase())
                .filter(Boolean),
            ),
          ],
        }
      }),
    )
  }

  public async detectSite(email: string): Promise<TempMailSite | undefined> {
    const domain = email.split('@')[1]?.trim().toLowerCase()
    if (!domain) {
      return undefined
    }

    if (isFviainboxesKnownDomain(domain)) {
      return TEMP_MAIL_SITES.FVIAINBOXES
    }

    const results = await Promise.all(
      this.#providers.map(async (provider) => {
        try {
          const domains = await provider.listDomains()
          return { provider, domains }
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err)
          this.logger.debug(`TempMail: ${provider.site}.listDomains failed:`, message)
          return { provider, domains: [] as string[] }
        }
      }),
    )

    for (const { provider, domains } of results) {
      if (domains.some((d) => typeof d === 'string' && d.trim().toLowerCase() === domain)) {
        return provider.site
      }
    }

    return undefined
  }

  public async getOtpCode(
    email: string,
    password: string = '',
    maxRetry: number = 5,
    delayMs: number = 10000,
  ): Promise<string | undefined> {
    const site = await this.detectSite(email)
    const provider = site ? this.#providers.find((p) => p.site === site) : undefined

    if (provider && site) {
      return this.#pollDetectedProvider(provider, site, email, password, maxRetry, delayMs)
    }

    this.logger.debug(`TempMail: Site not detected for ${email}, trying all providers...`)
    return this.#pollAllProviders(email, password, maxRetry, delayMs)
  }

  #resolveProviderMeta(provider: TempMailProvider): Pick<TempMailProviderInfo, 'id' | 'label'> {
    const builtin = BUILTIN_METADATA[provider.site as BuiltInTempMailSite]
    return {
      id: provider.id ?? builtin?.id ?? provider.site,
      label: provider.label ?? builtin?.label ?? provider.site,
    }
  }

  async #pollDetectedProvider(
    provider: TempMailProvider,
    site: TempMailSite,
    email: string,
    password: string,
    maxRetry: number,
    delayMs: number,
  ): Promise<string | undefined> {
    for (let attempt = 1; attempt <= maxRetry; attempt++) {
      const code = await this.#tryGetCodeOnce(provider, email, password, attempt, site)
      if (code) {
        return code
      }

      if (attempt < maxRetry) {
        await delay(delayMs)
      }
    }
    return undefined
  }

  async #pollAllProviders(
    email: string,
    password: string,
    maxRetry: number,
    delayMs: number,
  ): Promise<string | undefined> {
    for (let attempt = 1; attempt <= maxRetry; attempt++) {
      const code = await this.#tryProvidersOnce(email, password, attempt)
      if (code) {
        return code
      }

      if (attempt < maxRetry) {
        await delay(delayMs)
      }
    }
    return undefined
  }

  async #tryProvidersOnce(
    email: string,
    password: string,
    attempt: number,
  ): Promise<string | undefined> {
    for (const provider of this.#providers) {
      const code = await this.#tryGetCodeOnce(provider, email, password, attempt)
      if (code) {
        return code
      }
    }
    return undefined
  }

  async #tryGetCodeOnce(
    provider: TempMailProvider,
    email: string,
    password: string,
    attempt: number,
    detectedSite?: TempMailSite,
  ): Promise<string | undefined> {
    try {
      const code = await provider.getOtpCode(email, password)
      if (code) {
        this.logger.debug(`TempMail: Got OTP on attempt ${attempt} from ${detectedSite ?? provider.site}`)
        return code
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      if (detectedSite) {
        this.logger.debug(`TempMail: Attempt ${attempt} failed for ${detectedSite}:`, message)
      } else {
        this.logger.debug(`TempMail: ${provider.site} failed:`, message)
      }
    }
    return undefined
  }
}
