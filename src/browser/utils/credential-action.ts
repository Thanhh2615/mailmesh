import type { Page } from 'playwright-core'
import type { Logger } from '../../contracts'
import { noopLogger } from '../../contracts'
import type {
  BrowserLoginOptions,
  RecoveryEmailCredential,
} from '../../contracts/browser'
import type { UtilAction } from './action'
import { displayOtpWithoutSubmit } from './otp-preview'

export interface CredentialActionContext {
  getPage: () => Pick<Page, 'url' | 'locator'>
  findPendingPage?: (() => Promise<Page | undefined>) | undefined
  createMailRecovery: UtilAction['createMailRecovery']
  getOtpMail: UtilAction['getOtpMail']
  snapshotPreSendFviainboxesIds?: ((mail: string) => Promise<void>) | undefined
  logger?: Logger | undefined
}

export interface CredentialActionResult {
  handled: boolean
  message?: string | undefined
}

export class CredentialActionService {
  private readonly logger: Logger
  private recoveryMail: RecoveryEmailCredential | null = null
  private readonly completedStages = new Set<string>()
  private otpSubmitted = false
  private ownedPage?: Page | undefined

  constructor(private readonly context: CredentialActionContext) {
    this.logger = context.logger ?? noopLogger
  }

  public async prepare(): Promise<boolean> {
    this.ownedPage ??= await this.context.findPendingPage?.()
    if (this.ownedPage) {
      await this.ownedPage.bringToFront()
    }
    return this.isCredentialActionUrl()
  }

  public get activePage(): Page | undefined {
    return this.ownedPage
  }

  private getPage(): Pick<Page, 'url' | 'locator'> {
    return this.ownedPage ?? this.context.getPage()
  }

  public get confirmedRecoveryMail(): RecoveryEmailCredential | null {
    if (!this.otpSubmitted || this.isCredentialActionUrl()) {
      return null
    }
    const url = new URL(this.getPage().url())
    const completed
      = url.protocol === 'https:'
        && (url.hostname === 'account.microsoft.com'
          || url.hostname === 'outlook.live.com'
          || (url.hostname === 'localhost' && url.searchParams.has('code'))
          || (url.hostname === 'account.live.com' && /^\/proofs\/Manage/i.test(url.pathname)))
    return completed ? this.recoveryMail : null
  }

  public async step(options: BrowserLoginOptions): Promise<CredentialActionResult> {
    if (!this.isCredentialActionUrl()) {
      return { handled: false }
    }

    try {
      return await this.processStep(options)
    } catch (error) {
      if (
        error instanceof Error
        && /Execution context was destroyed|Cannot find context|element was detached|not attached to the DOM/i.test(
          error.message,
        )
      ) {
        return { handled: true }
      }
      throw error
    }
  }

  private async processStep(options: BrowserLoginOptions): Promise<CredentialActionResult> {
    const page = this.getPage()
    const errorText = await page
      .locator('[role="alert"]:visible, .fui-Field__validationMessage:visible')
      .allTextContents()
    const errorMessage = errorText
      .map((text) => text.trim())
      .filter(Boolean)
      .join(' ')
    if (errorMessage) {
      return { handled: true, message: `custom_failed|${errorMessage}` }
    }

    const otpInputs = page.locator('input[id^="codeEntry-"]:visible')
    if (await otpInputs.count()) {
      return this.fillRecoveryOtp(options)
    }

    const emailInput = page.locator('input[id^="floatingLabelInput"]:visible')
    const isEmail = await emailInput.evaluateAll((elements) =>
      elements.some(
        (element) =>
          element instanceof HTMLInputElement
          && Array.from(element.labels ?? []).some((label) =>
            /^email(?: address)?$/i.test(label.textContent?.trim() ?? ''),
          ),
      ),
    )
    if (isEmail) {
      return this.enterRecoveryMail(options)
    }

    const button = page.locator('button[data-testid="primaryButton"]:visible')
    const buttonText = ((await button.textContent({ timeout: 500 }).catch(() => '')) ?? '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .trim()
      .toLowerCase()
    if (!/^(?:add email|them email)$/.test(buttonText) || this.completedStages.has('splash')) {
      return { handled: true }
    }

    await button.click()
    this.completedStages.add('splash')
    return { handled: true }
  }

  private isCredentialActionUrl(): boolean {
    try {
      const url = new URL(this.getPage().url())
      return (
        url.protocol === 'https:'
        && url.hostname === 'account.live.com'
        && url.pathname.replace(/\/$/, '').toLowerCase() === '/interrupt/credentialaction'
      )
    } catch {
      return false
    }
  }

  private async enterRecoveryMail(options: BrowserLoginOptions): Promise<CredentialActionResult> {
    if (this.completedStages.has('email')) {
      return { handled: true }
    }
    if (!options.mailRecovery?.domain || !options.mailRecovery.isUse) {
      return { handled: true, message: 'no_option_add_mail' }
    }

    const recovery = this.recoveryMail ?? (await this.createRecoveryMail(options))
    if (!recovery) {
      return { handled: true, message: 'failed_create_mail_recovery' }
    }

    const page = this.getPage()
    await page.locator('input[id^="floatingLabelInput"]:visible').fill(recovery.mail)
    await this.context.snapshotPreSendFviainboxesIds?.(recovery.mail)
    await page.locator('button[data-testid="primaryButton"]:visible').click()
    this.completedStages.add('email')
    return { handled: true }
  }

  private async createRecoveryMail(
    options: BrowserLoginOptions,
  ): Promise<RecoveryEmailCredential | null> {
    if (!options.mailRecovery) {
      return null
    }
    const result = await this.context.createMailRecovery(options.mailRecovery)
    if (!result?.active || !result.mail) {
      return null
    }
    this.recoveryMail = { mail: result.mail, pass: options.mailRecovery.passMailTemp }
    return this.recoveryMail
  }

  private async fillRecoveryOtp(options: BrowserLoginOptions): Promise<CredentialActionResult> {
    if (this.otpSubmitted) {
      return { handled: true }
    }
    if (!this.recoveryMail) {
      return { handled: true, message: 'no_mail_input_get_code' }
    }

    const code = (
      await this.context.getOtpMail(this.recoveryMail.mail, this.recoveryMail.pass)
    )?.trim()
    if (!code) {
      return { handled: true }
    }

    const inputs = this.getPage().locator('input[id^="codeEntry-"]:visible')
    if (!/^\d{6}$/.test(code) || (await inputs.count()) !== code.length) {
      return { handled: true, message: 'invalid_otp_format' }
    }
    if (options.stopBeforeOtpSubmit) {
      const ok = await displayOtpWithoutSubmit(this.getPage(), 'input[id="codeEntry-0"]', code)
      return { handled: true, message: ok ? 'recovery_otp_ready' : 'failed_fill_otp' }
    }

    this.otpSubmitted = true
    for (const [index, digit] of [...code].entries()) {
      const box = inputs.nth(index)
      if (typeof box.pressSequentially === 'function') {
        await this.focusAndTypeDigit(box, index, digit)
      } else {
        await box.fill(digit)
      }
    }
    return { handled: true }
  }

  private async focusAndTypeDigit(
    box: ReturnType<Pick<Page, 'locator'>['locator']>,
    index: number,
    digit: string,
  ): Promise<void> {
    const action = index === 0 ? box.click() : box.focus()
    await action.catch((error) => {
      this.logger.debug('[CredentialAction.fillRecoveryOtp] Box focus/click skipped', {
        index,
        message: String(error),
      })
    })
    await box.pressSequentially(digit, { delay: 35 })
  }
}

export function createCredentialActionService(actions: UtilAction): CredentialActionService {
  return new CredentialActionService({
    getPage: () => actions.browserDriver.getPage(),
    findPendingPage: () =>
      findCredentialActionPage(
        actions.browserDriver
          .getBrowser()
          .contexts()
          .flatMap((context) => context.pages()),
        actions.account.email,
      ),
    createMailRecovery: (options) => actions.createMailRecovery(options),
    getOtpMail: (mail, pass, retry) => actions.getOtpMail(mail, pass, retry),
    snapshotPreSendFviainboxesIds: (mail) => actions.snapshotPreSendFviainboxesIds(mail),
    logger: actions.logger,
  })
}

export async function findCredentialActionPage(
  pages: Page[],
  email: string,
): Promise<Page | undefined> {
  if (!email) {
    return undefined
  }
  for (const page of pages) {
    if (!page.url().startsWith('https://account.live.com/')) {
      continue
    }
    const url = new URL(page.url())
    if (
      url.origin !== 'https://account.live.com'
      || url.pathname.toLowerCase() !== '/interrupt/credentialaction'
    ) {
      continue
    }
    const banner = page.locator('[data-testid="identityBanner"]')
    await banner.first().waitFor({ state: 'visible', timeout: 15000 })
    const identities = await banner.allTextContents()
    if (
      identities.some((identity) => identity.trim().toLowerCase() === email.trim().toLowerCase())
    ) {
      return page
    }
  }
  return undefined
}
