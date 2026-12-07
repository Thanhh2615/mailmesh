import type {
  BrowserAddRecoveryResult,
  BrowserLoginOptions,
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
  RecoveryEmailCredential,
} from '../../../contracts/browser'
import { delay } from '../../../utils'
import { defaultResultAddMailRecovery } from '../../../utils/data'
import {
  BrowserBaseAction,
  type CredentialActionService,
  createCredentialActionService,
  ErrorPageHandler,
  isFatalBrowserError,
  SELECTOR_ADD_MAIL_RECOVERY,
  type UtilAction,
} from '../../utils'
import { dispatchAddRecoverySelectorStep } from './add-recovery-steps'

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

  private async runAddMailIteration(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
  ): Promise<boolean> {
    try {
      await dispatchAddRecoverySelectorStep({
        selector: this.selector,
        utilActions: this.utilActions,
        errorPageHandler: this.errorPageHandler,
        optionChangePassword,
        optionMailRecovery,
        getNewMailRecovery: () => this.newMailRecovery,
        setNewMailRecovery: (value) => {
          this.newMailRecovery = value
        },
        setMailRecoveryAdded: (value) => {
          this.isMailRecoveryAdded = value
        },
        markPasswordChanged: () => {
          this.isPasswordChanged = true
        },
        getNewPasswordMail: () => this.newPasswordMail,
        setNewPasswordMail: (value) => {
          this.newPasswordMail = value
        },
        incrementRetry: () => {
          this.retryCount++
        },
        checkMaxReload: () => this.checkMaxReload(),
        finishAddMail: this.finishAddMail.bind(this),
      })
      return true
    } catch (error) {
      if (isFatalBrowserError(error)) {
        this.logger.warn('[AddMailRecovery] Browser disconnected, aborting', {
          email: this.utilActions.account.email,
        })
        this.finishAddMail('browser_disconnected')
        return false
      }
      this.retryCount++
      this.logger.warn('[AddMailRecovery] Iteration error', {
        email: this.utilActions.account.email,
        selector: this.selector,
        message: String(error),
      })
      return true
    }
  }

  private async checkPreLoopState(
    optionMailRecovery: CreateRecoveryMailOptions,
    options: BrowserLoginOptions,
  ): Promise<'continue' | 'break' | 'proceed'> {
    const credentialStep = await this.credentialAction.step({
      ...options,
      mailRecovery: optionMailRecovery,
    })
    if (credentialStep.message) {
      this.finishAddMail(credentialStep.message)
      return 'break'
    }
    if (credentialStep.handled) {
      await delay(1000)
      return 'continue'
    }
    if (this.credentialAction.confirmedRecoveryMail) {
      this.newMailRecovery = this.credentialAction.confirmedRecoveryMail
      this.isMailRecoveryAdded = true
      this.finishAddMail('add_mail_recovery_success', true)
      return 'break'
    }
    if (
      this.credentialAction.activePage
      && this.credentialAction.activePage !== this.utilActions.browserDriver.getPage()
    ) {
      this.finishAddMail('recovery_continuation_required')
      return 'break'
    }
    return 'proceed'
  }

  private async actionAddMail(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    options: BrowserLoginOptions,
  ): Promise<void> {
    const { maxTimeWaitMs = 120000, maxRetry = 3 } = options
    const endTime = Date.now() + maxTimeWaitMs

    while (this.shouldContinueLoop && Date.now() < endTime) {
      const preState = await this.checkPreLoopState(optionMailRecovery, options)
      if (preState === 'break') {
        break
      }
      if (preState === 'continue') {
        continue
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

      const keepRunning = await this.runAddMailIteration(
        optionChangePassword,
        optionMailRecovery,
      )
      if (!keepRunning) {
        break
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
