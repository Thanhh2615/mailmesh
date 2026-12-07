import type { BrowserGetTokenResult, BrowserLoginOptions } from '../../contracts/browser'
import { delay } from '../../utils'
import { defaultResultGetTokenMail } from '../../utils/data'
import {
  BrowserBaseAction,
  type CredentialActionService,
  createCredentialActionService,
  isFatalBrowserError,
  SELECTOR_GET_TOKEN_MAIL,
  type UtilAction,
} from '../utils'

export class GetTokenMail extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private resultGetToken: BrowserGetTokenResult = { ...defaultResultGetTokenMail }
  private credentialAction: CredentialActionService

  constructor(utilActions: UtilAction) {
    super(utilActions.logger)
    this.utilActions = utilActions
    this.credentialAction = createCredentialActionService(utilActions)
  }

  public async start(option: BrowserLoginOptions): Promise<BrowserGetTokenResult> {
    if (this.utilActions.otpPreviewReached) {
      return { status: false, message: 'recovery_otp_ready', accessToken: '', refreshToken: '' }
    }
    this.resultGetToken = { ...defaultResultGetTokenMail }
    this.shouldContinueLoop = true
    this.retryCount = 0
    this.currentSelector = ''
    this.credentialAction = createCredentialActionService(this.utilActions)
    this.utilActions.setOtpPreviewMode(Boolean(option?.stopBeforeOtpSubmit))
    try {
      await this.utilActions.logUpdate({
        action: 'get_token_mail',
        key: 'get_token_mail_start',
        mess: 'get_token_mail_start',
      })

      if (!(await this.credentialAction.prepare())) {
        await this.utilActions.gotoUrlLocalhost()
      }
      this.logger.info(`[${this.utilActions.account.email}] Start get token mail`)
      await this.actionGetTokenMail(option)

      if (this.resultGetToken.status) {
        await this.navigateToOutlookOnSuccess()
      }
    } catch (error) {
      this.logger.error('[GetTokenMail.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return {
      ...this.resultGetToken,
      newMailRecovery: this.resultGetToken.status
        ? this.credentialAction.confirmedRecoveryMail
        : null,
    }
  }

  private async navigateToOutlookOnSuccess(): Promise<void> {
    const outlookUrl = this.utilActions.endpoints.outlook
    if (this.credentialAction.activePage) {
      await this.credentialAction.activePage.goto(outlookUrl)
      return
    }
    await this.utilActions.browserDriver.getActions().navigation.needGoto(outlookUrl)
  }

  private async handlePasswordAndSkip(): Promise<void> {
    await this.utilActions.checkInputPass(
      this.selector,
      this.utilActions.account.password,
      this.finishGetTokenMail.bind(this),
    )
    await delay(3000)
    const skipElements = await this.utilActions.browserDriver
      .getActions()
      .pageActions.getAllElementsBySelector({ selector: 'a[id="iShowSkip"]' })
    if (skipElements?.[0]) {
      this.logger.info(`[${this.utilActions.account.email}] Click skip for now after password`)
      await skipElements[0].click()
    }
    await delay(5000)
  }

  private async handleDefaultTokenExtraction(): Promise<void> {
    const tokenMail = await this.utilActions.getTokenHotMail(this.credentialAction.activePage)
    if (tokenMail) {
      this.resultGetToken.accessToken = tokenMail.access_token
      this.resultGetToken.refreshToken = tokenMail.refresh_token
      await this.utilActions.logUpdate({
        action: 'get_token_mail',
        key: 'get_token_mail_success',
        mess: 'get_token_mail_success',
      })
      this.finishGetTokenMail('get_token_mail_success', true)
      return
    }

    await this.utilActions.logUpdate({
      action: 'get_token_mail',
      key: 'get_token_mail_failed',
      mess: 'get_token_mail_failed',
    })
    await delay(1000)
  }

  private async handleSelectorStep(): Promise<void> {
    const smartActions = this.utilActions.browserDriver.getPage().smartActions

    switch (this.selector) {
      case '[name="DontShowAgain"]': {
        await this.utilActions.dismissDontShowAgain(this.selector)
        this.retryCount = 0
        break
      }
      case '#idSIButton9':
      case '#acceptButton': {
        await smartActions.smartLocator(this.selector).first().click().catch(() => undefined)
        this.retryCount = 0
        await delay(2000)
        break
      }
      case '#tilesHolder .table-row':
      case 'div[data-test="table-row"]':
      case 'div[role="button"][data-testid="accountTile"]': {
        this.logger.info(
          `[${this.utilActions.account.email}] Get token pick account tile: ${this.selector}`,
        )
        await this.utilActions.selectAccountTile(this.selector)
        this.retryCount = 0
        await delay(2000)
        break
      }
      case '#inner #pageContent form[data-testid="appConsentForm"] div[data-testid="inputContainer"] button': {
        await smartActions.smartLocator(this.selector).nth(1).click()
        break
      }
      case '#idBtn_Accept':
      case 'input[id="idBtn_Accept"]':
      case 'input[value="Yes"]':
      case 'input[value="Accept"]': {
        await smartActions.smartLocator(this.selector).first().click().catch(() => undefined)
        await delay(3000)
        break
      }
      case '[name="passwd"]': {
        await this.handlePasswordAndSkip()
        break
      }
      case '[name="EmailAddress"]': {
        this.finishGetTokenMail('add_restore_mail_to_get_token')
        break
      }
      default: {
        await this.handleDefaultTokenExtraction()
        break
      }
    }
  }

  private async runTokenIteration(): Promise<boolean> {
    try {
      await this.handleSelectorStep()
      return true
    } catch (error) {
      if (isFatalBrowserError(error)) {
        this.logger.warn('[GetTokenMail] Browser disconnected, aborting', {
          email: this.utilActions.account.email,
        })
        this.finishGetTokenMail('browser_disconnected')
        return false
      }
      this.logger.warn('[GetTokenMail] Iteration error', {
        email: this.utilActions.account.email,
        selector: this.selector,
        message: String(error),
      })
      return true
    }
  }

  private async actionGetTokenMail(options: BrowserLoginOptions): Promise<void> {
    const { maxRetry = 15, maxTimeWaitMs = 120000 } = options
    const endTime = Date.now() + maxTimeWaitMs
    await delay(5000)

    const actions = this.utilActions.browserDriver.getActions()
    const checkProtectedAccount = await actions.pageActions.getAllElementsBySelector({
      selector: 'a[id="iShowSkip"]',
    })
    if (checkProtectedAccount?.[0]) {
      await checkProtectedAccount[0].click()
    }

    while (this.shouldContinueLoop && Date.now() < endTime) {
      const credentialStep = await this.credentialAction.step(options)
      if (credentialStep.message) {
        this.finishGetTokenMail(credentialStep.message)
        break
      }
      if (credentialStep.handled) {
        await delay(1000)
        continue
      }

      this.selector = this.credentialAction.activePage
        ? ''
        : await actions.pageActions.getElementExistFromListDisplayed(SELECTOR_GET_TOKEN_MAIL)

      this.logger.info(
        `[${this.utilActions.account.email}] Get token mail selector: ${this.selector}`,
      )

      if (this.retryCount > maxRetry) {
        this.finishGetTokenMail('too_many_reload')
        break
      }

      if (this.currentSelector !== this.selector) {
        this.retryCount = 0
        this.currentSelector = this.selector
      } else {
        this.retryCount++
      }

      const keepRunning = await this.runTokenIteration()
      if (!keepRunning) {
        break
      }
    }
  }

  private finishGetTokenMail(result: string, status: boolean = false): void {
    if (result === 'recovery_otp_ready') {
      this.utilActions.otpPreviewReached = true
    }
    this.shouldContinueLoop = false
    this.resultGetToken.status = status
    this.resultGetToken.message = result
  }
}
