import type {
  BrowserAddRecoveryResult,
  BrowserLoginOptions,
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
  RecoveryEmailCredential,
} from '../../contracts/browser'
import { delay, isEmpty, PAGE_SOURCE_ERROR } from '../../utils'
import { defaultResultAddMailRecovery } from '../../utils/data'
import {
  BrowserBaseAction,
  type CredentialActionService,
  createCredentialActionService,
  ErrorPageHandler,
  isFatalBrowserError,
  pageUtilScripts,
  SELECTOR_ADD_MAIL_RECOVERY,
  type UtilAction,
  waitForProofSubmissionSettle,
} from '../utils'

export class AddMailRecovery extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private resultAddMail: BrowserAddRecoveryResult = { ...defaultResultAddMailRecovery }
  private credentialAction: CredentialActionService
  private readonly errorPageHandler: ErrorPageHandler

  private isPasswordChanged: boolean = false
  private isMailRecoveryAdded: boolean = false
  private newPasswordMail: string | null = null
  private newMailRecovery: RecoveryEmailCredential | null = null
  private reloadCount: number = 0

  constructor(utilActions: UtilAction) {
    super(utilActions.logger)
    this.utilActions = utilActions
    this.credentialAction = createCredentialActionService(utilActions)
    this.errorPageHandler = new ErrorPageHandler({
      browserDriver: utilActions.browserDriver,
      logger: utilActions.logger,
    })
  }

  public get addedRecoveryMail(): RecoveryEmailCredential | null {
    return this.newMailRecovery
  }

  public async start(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    optionLogin: BrowserLoginOptions,
  ): Promise<BrowserAddRecoveryResult> {
    if (this.utilActions.otpPreviewReached) {
      return {
        status: false,
        message: 'recovery_otp_ready',
        newMailRecovery: null,
        newPasswordMail: null,
      }
    }
    this.resultAddMail = { ...defaultResultAddMailRecovery }
    this.shouldContinueLoop = true
    this.retryCount = 0
    this.currentSelector = ''
    this.credentialAction = createCredentialActionService(this.utilActions)
    this.utilActions.setOtpPreviewMode(Boolean(optionLogin?.stopBeforeOtpSubmit))
    try {
      if (!(await this.utilActions.checkValidMail())) {
        this.finishAddMail('invalid_mail')
        return { ...this.resultAddMail, newMailRecovery: null, newPasswordMail: null }
      }

      await this.utilActions.logUpdate({
        action: 'login_mail',
        key: 'start_add_mail_recovery',
        mess: 'start_add_mail_recovery',
      })

      if (!(await this.credentialAction.prepare())) {
        await this.utilActions.browserDriver
          .getActions()
          .navigation.needGoto(this.utilActions.endpoints.addMailRecovery)
      }

      await this.actionAddMail(optionChangePassword, optionMailRecovery, optionLogin)
    } catch (error) {
      this.logger.error('[AddMailRecovery.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return {
      ...this.resultAddMail,
      newMailRecovery: this.isMailRecoveryAdded ? this.newMailRecovery : null,
      newPasswordMail: this.isPasswordChanged ? this.newPasswordMail : null,
    }
  }

  private async handleEmailAddressStep(optionMailRecovery: CreateRecoveryMailOptions): Promise<void> {
    if (this.newMailRecovery) {
      this.isMailRecoveryAdded = true
      this.finishAddMail('add_mail_recovery_success', true)
      return
    }

    const textError = await this.utilActions.checkErrorMail()
    if (textError) {
      this.finishAddMail(`custom_failed|${textError}`)
      return
    }

    const actions = this.utilActions.browserDriver.getActions()
    const smartActions = this.utilActions.browserDriver.getPage().smartActions

    const proofOptionsSelector = await actions.pageActions.getElementExistFromListDisplayed([
      '#iProofOptions',
    ])
    if (proofOptionsSelector) {
      await actions.navigation.needGoto(this.utilActions.endpoints.addMailRecovery)
      return
    }

    const result = await this.utilActions.createMailRecovery(optionMailRecovery)
    if (!result?.active) {
      this.finishAddMail('failed_create_mail_recovery')
      await this.utilActions.logUpdate({
        action: 'add_mail_recovery',
        key: 'failed_create_mail_recovery',
        mess: 'failed_create_mail_recovery',
      })
      return
    }

    const createdRecovery: RecoveryEmailCredential = {
      mail: result.mail,
      pass: optionMailRecovery.passMailTemp,
    }
    // Persist immediately so subsequent retries use the created address even if submit/settle throws
    this.newMailRecovery = createdRecovery
    await smartActions.smartLocator(this.selector).clear()
    await smartActions.smartLocator(this.selector).fill(createdRecovery.mail)
    await this.utilActions.snapshotPreSendFviainboxesIds(createdRecovery.mail)
    await smartActions.smartLocator('#iNext').click()
    await waitForProofSubmissionSettle(
      this.utilActions.browserDriver,
      this.selector,
      12000,
      this.utilActions.logger,
    )
    await delay(500)
  }

  private async verifyAddedRecoveryOnOutlook(
    recoveryEmail: RecoveryEmailCredential,
  ): Promise<boolean> {
    await delay(10000)
    const actions = this.utilActions.browserDriver.getActions()
    const smartActions = this.utilActions.browserDriver.getPage().smartActions

    for (let max = 3; max > 0; max--) {
      const added = await smartActions.smartEvaluate.evaluateWithParams<boolean>(
        pageUtilScripts.checkSelectorByInnerText,
        ['a[role="button"] div span', recoveryEmail.mail.toLowerCase()],
      )
      if (added) {
        return true
      }

      await actions.navigation.needGoto(this.utilActions.endpoints.outlook)
      await delay(5000)
    }

    return false
  }

  private async handleDefaultFallback(): Promise<void> {
    const { handled: errorHandled } = await this.errorPageHandler.handleErrorUrl({
      extraErrorUrls: ['https://account.live.com/SummaryPage'],
      errorPageSelectors: [
        '#mectrl_main_trigger [role="presentation"]',
        '#uhf-c-nav #c-shellmenu_custom_outline_newtab_signin_bhvr100_right',
      ],
      redirectOnSelectorFound: this.utilActions.endpoints.login,
      redirectOnNoSelector: this.utilActions.endpoints.addMailRecovery,
    })

    if (!errorHandled) {
      const consentHandled = await this.errorPageHandler.handleConsentPage()
      if (!consentHandled && (await this.errorPageHandler.checkPageSourceAndReload())) {
        this.checkMaxReload()
      }
    }

    const page = this.utilActions.browserDriver.getPage()
    const pageSource = await page.smartActions.smartEvaluate.evaluateWithParams<string>(
      pageUtilScripts.getPageSource,
      [],
    )
    if (pageSource && PAGE_SOURCE_ERROR.some((token) => pageSource.includes(token))) {
      await page.reload({ waitUntil: 'domcontentloaded' })
      this.checkMaxReload()
      return
    }

    const stickySelector = await this.utilActions.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed([
        '#StickyFooter button[type="button"] span#id__0',
      ])
    if (stickySelector) {
      await page.smartActions.smartLocator(stickySelector).click()
      await delay(1000)
      return
    }

    await delay(2000)
  }

  private async dispatchSelectorStep(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
  ): Promise<void> {
    const finishAddMail = this.finishAddMail.bind(this)
    const smartActions = this.utilActions.browserDriver.getPage().smartActions

    switch (this.selector) {
      case '[name="loginfmt"][aria-required="true"]':
      case '#usernameEntry':
      case '[name="loginfmt"]': {
        await this.utilActions.checkInputMail(
          this.selector,
          this.utilActions.account.email,
          finishAddMail,
        )
        break
      }
      case '#iSelectProofAction': {
        const textError = await this.utilActions.checkErrorMail()
        if (textError) {
          this.finishAddMail(`custom_failed|${textError}`)
          break
        }
        await this.utilActions.submitRecoveryProof(finishAddMail)
        break
      }
      case '#iResetPasswordAction': {
        this.newPasswordMail = await this.utilActions.submitNewPassword(
          this.selector,
          optionChangePassword,
          finishAddMail,
        )
        break
      }
      case '#iResetSuccessPwdChanged': {
        this.isPasswordChanged = true
        await smartActions.smartLocator('#iResetSuccess button').click()
        break
      }
      case '#StartAction': {
        await this.utilActions.logUpdate({
          action: 'login_mail',
          key: 'hotmail_lock',
          mess: 'hotmail_lock',
        })
        this.finishAddMail('hotmail_lock')
        break
      }
      case '[name="EmailAddress"]': {
        await this.handleEmailAddressStep(optionMailRecovery)
        break
      }
      case '#iOttText':
      case '#otc-confirmation-input':
      case '[data-testid="codeEntryField"] input[id="codeEntry-0"]':
      case '[data-testid="codeEntry"] input[id="codeEntry-0"]':
      case 'div[data-testid="codeInputWrapper"] input[id="codeEntry-0"]':
      case 'input[id="codeEntry-0"]': {
        await this.utilActions.fillOtpFromEmail(
          this.selector,
          this.newMailRecovery?.mail ?? this.utilActions.account.recoveryEmail,
          this.newMailRecovery?.pass ?? this.utilActions.account.recoveryEmailPassword,
          finishAddMail,
        )
        break
      }
      case '#iVerifyText': {
        await this.utilActions.fillOtpFromEmail(
          this.selector,
          this.utilActions.account.recoveryEmail,
          this.utilActions.account.recoveryEmailPassword,
          finishAddMail,
        )
        break
      }
      case '[name="passwd"]': {
        await this.utilActions.checkInputPass(
          this.selector,
          this.newPasswordMail ?? this.utilActions.account.password,
          finishAddMail,
        )
        break
      }
      case '[name="DontShowAgain"]': {
        await this.utilActions.dismissDontShowAgain(this.selector)
        break
      }
      case 'div[role="listitem"] div[role="group"]':
      case '#pageContent [role="listitem"]': {
        const found = await this.utilActions.checkOldMailRecovery(
          this.newMailRecovery?.mail ?? this.utilActions.account.recoveryEmail,
          finishAddMail,
        )
        if (found && this.newMailRecovery) {
          this.isMailRecoveryAdded = true
          this.finishAddMail('add_mail_recovery_success', true)
        }
        break
      }
      case '#proof-confirmation-email-input':
      case '#proof-confirmation': {
        if (this.newMailRecovery) {
          this.isMailRecoveryAdded = true
        }
        await this.utilActions.inputOldMailRecovery(
          this.selector,
          this.newMailRecovery?.mail ?? this.utilActions.account.recoveryEmail,
          finishAddMail,
        )
        break
      }
      case '#O365_MainLink_Me': {
        if (isEmpty(this.newMailRecovery) || !this.newMailRecovery) {
          this.retryCount++
          break
        }
        const verified = await this.verifyAddedRecoveryOnOutlook(this.newMailRecovery)
        this.isMailRecoveryAdded = verified
        this.finishAddMail(
          verified ? 'add_mail_recovery_success' : 'failed_add_mail_recovery',
          verified,
        )
        break
      }
      default: {
        await this.handleDefaultFallback()
        break
      }
    }
  }

  private async actionAddMail(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    options: BrowserLoginOptions,
  ): Promise<void> {
    const { maxTimeWaitMs = 120000, maxRetry = 3 } = options
    const endTime = Date.now() + maxTimeWaitMs

    while (this.shouldContinueLoop && Date.now() < endTime) {
      const credentialStep = await this.credentialAction.step({
        ...options,
        mailRecovery: optionMailRecovery,
      })
      if (credentialStep.message) {
        this.finishAddMail(credentialStep.message)
        break
      }
      if (credentialStep.handled) {
        await delay(1000)
        continue
      }
      if (this.credentialAction.confirmedRecoveryMail) {
        this.newMailRecovery = this.credentialAction.confirmedRecoveryMail
        this.isMailRecoveryAdded = true
        this.finishAddMail('add_mail_recovery_success', true)
        break
      }
      if (
        this.credentialAction.activePage
        && this.credentialAction.activePage !== this.utilActions.browserDriver.getPage()
      ) {
        this.finishAddMail('recovery_continuation_required')
        break
      }

      this.selector = await this.utilActions.browserDriver
        .getActions()
        .pageActions.getElementExistFromListDisplayed(SELECTOR_ADD_MAIL_RECOVERY)
      this.logger.info(
        `[${this.utilActions.account.email}] Add mail recovery selector: ${this.selector}`,
      )

      if (this.retryCount > maxRetry) {
        this.finishAddMail(`too_many_retry|${this.selector}`)
        break
      }

      if (this.currentSelector !== this.selector) {
        this.retryCount = 0
        this.reloadCount = 0
        this.currentSelector = this.selector
      } else {
        this.retryCount++
      }

      try {
        await this.dispatchSelectorStep(optionChangePassword, optionMailRecovery)
      } catch (error) {
        if (isFatalBrowserError(error)) {
          this.logger.warn('[AddMailRecovery] Browser disconnected, aborting', {
            email: this.utilActions.account.email,
          })
          this.finishAddMail('browser_disconnected')
          break
        }
        this.retryCount++
        this.logger.warn('[AddMailRecovery] Iteration error', {
          email: this.utilActions.account.email,
          selector: this.selector,
          message: String(error),
        })
      }
      await delay(1000)
    }
  }

  private checkMaxReload(): void {
    this.reloadCount++
    if (this.reloadCount > 3) {
      this.finishAddMail('too_many_reload')
    }
  }

  private finishAddMail(result: string, status: boolean = false): void {
    if (result === 'recovery_otp_ready') {
      this.utilActions.otpPreviewReached = true
    }
    this.shouldContinueLoop = false
    this.resultAddMail.status = status
    this.resultAddMail.message = result
  }
}
