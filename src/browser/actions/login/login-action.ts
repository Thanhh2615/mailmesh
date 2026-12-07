import type {
  BrowserLoginOptions,
  BrowserLoginResult,
  ChangePasswordOptions,
} from '../../../contracts/browser'
import { delay } from '../../../utils'
import { defaultResultLoginMail } from '../../../utils/data'
import {
  BrowserBaseAction,
  type CredentialActionService,
  createCredentialActionService,
  ErrorPageHandler,
  isFatalBrowserError,
  SELECTOR_LOGIN,
  type UtilAction,
} from '../../utils'
import { dispatchLoginSelectorStep } from './login-steps'
import { isPostLoginUrlReady } from './post-login'

export class LoginHmail extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private resultLogin: BrowserLoginResult = { ...defaultResultLoginMail }
  private credentialAction: CredentialActionService
  private readonly errorPageHandler: ErrorPageHandler

  private isPasswordChanged: boolean = false
  private reloadCount: number = 0
  private newPasswordMail: string | null = null

  constructor(utilAction: UtilAction) {
    super(utilAction.logger)
    this.utilActions = utilAction
    this.credentialAction = createCredentialActionService(utilAction)
    this.errorPageHandler = new ErrorPageHandler({
      browserDriver: utilAction.browserDriver,
      logger: utilAction.logger,
    })
  }

  public async start(
    optionChangePassword: ChangePasswordOptions,
    optionLogin: BrowserLoginOptions,
  ): Promise<BrowserLoginResult> {
    if (this.utilActions.otpPreviewReached) {
      return {
        status: false,
        message: 'recovery_otp_ready',
        newMailRecovery: null,
        newPasswordMail: null,
      }
    }
    this.resultLogin = { ...defaultResultLoginMail }
    this.shouldContinueLoop = true
    this.retryCount = 0
    this.currentSelector = ''
    this.credentialAction = createCredentialActionService(this.utilActions)
    this.utilActions.setOtpPreviewMode(Boolean(optionLogin?.stopBeforeOtpSubmit))
    try {
      if (!(await this.utilActions.checkValidMail())) {
        this.logger.warn('[LoginHmail] Invalid email format', {
          email: this.utilActions.account.email,
        })
        this.finishLogin('invalid_mail')
        return { ...this.resultLogin, newMailRecovery: null, newPasswordMail: null }
      }

      await this.utilActions.logUpdate({
        action: 'login_mail',
        key: 'start_login_mail',
        mess: 'start_login_mail',
      })

      if (!(await this.credentialAction.prepare())) {
        await this.utilActions.browserDriver
          .getActions()
          .navigation.needGoto(this.utilActions.endpoints.login)
      }

      await this.actionLoginMail(optionChangePassword, optionLogin)
    } catch (error) {
      this.logger.error('[LoginHmail.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return {
      ...this.resultLogin,
      newMailRecovery: this.resultLogin.status ? this.credentialAction.confirmedRecoveryMail : null,
      newPasswordMail: this.isPasswordChanged ? this.newPasswordMail : null,
    }
  }

  private async runLoginIteration(optionChangePassword: ChangePasswordOptions): Promise<boolean> {
    try {
      await dispatchLoginSelectorStep({
        selector: this.selector,
        utilActions: this.utilActions,
        errorPageHandler: this.errorPageHandler,
        optionChangePassword,
        getNewPasswordMail: () => this.newPasswordMail,
        setNewPasswordMail: (value) => {
          this.newPasswordMail = value
        },
        markPasswordChanged: () => {
          this.isPasswordChanged = true
        },
        resetRetryCount: () => {
          this.retryCount = 0
        },
        checkMaxReload: () => this.checkMaxReload(),
        finishLogin: this.finishLogin.bind(this),
      })
      return true
    } catch (error) {
      if (isFatalBrowserError(error)) {
        this.logger.warn('[LoginHmail.actionLoginMail] Browser disconnected, aborting', {
          email: this.utilActions.account.email,
        })
        this.finishLogin('browser_disconnected')
        return false
      }
      this.retryCount++
      this.logger.warn('[LoginHmail.actionLoginMail] Iteration error', {
        email: this.utilActions.account.email,
        selector: this.selector,
        message: String(error),
      })
      return true
    }
  }

  private async checkPreLoginLoopState(
    options: BrowserLoginOptions,
  ): Promise<'continue' | 'break' | 'proceed'> {
    const credentialStep = await this.credentialAction.step(options)
    if (credentialStep.message) {
      this.finishLogin(credentialStep.message)
      return 'break'
    }
    if (credentialStep.handled) {
      await delay(1000)
      return 'continue'
    }
    if (await isPostLoginUrlReady(this.utilActions, this.credentialAction.activePage)) {
      this.finishLogin('login_success', true)
      return 'break'
    }
    if (
      this.credentialAction.activePage
      && this.credentialAction.activePage !== this.utilActions.browserDriver.getPage()
    ) {
      this.finishLogin('recovery_continuation_required')
      return 'break'
    }
    return 'proceed'
  }

  private async actionLoginMail(
    optionChangePassword: ChangePasswordOptions,
    options: BrowserLoginOptions = {},
  ): Promise<void> {
    const { maxTimeWaitMs = 120000, maxRetry = 10 } = options
    const endTime = Date.now() + maxTimeWaitMs

    while (this.shouldContinueLoop && Date.now() < endTime) {
      const preState = await this.checkPreLoginLoopState(options)
      if (preState === 'break') {
        break
      }
      if (preState === 'continue') {
        continue
      }

      this.selector = await this.utilActions.browserDriver
        .getActions()
        .pageActions.getElementExistFromListDisplayed(SELECTOR_LOGIN)

      this.logger.info(`[${this.utilActions.account.email}] Login hmail selector: ${this.selector}`)

      if (this.retryCount > maxRetry) {
        this.finishLogin(`too_many_retry|${this.selector}`)
        break
      }

      const isOtpSelector
        = Boolean(this.selector && this.selector.includes('codeEntry'))
          || this.selector === '#otc-confirmation-input'
          || this.selector === '#iVerifyText'
          || this.selector === '#iOttText'

      if (this.currentSelector !== this.selector) {
        this.retryCount = 0
        this.reloadCount = 0
        this.currentSelector = this.selector
      } else if (!isOtpSelector) {
        this.retryCount++
      }

      const keepRunning = await this.runLoginIteration(optionChangePassword)
      if (!keepRunning) {
        break
      }

      await delay(1000)
    }
  }

  private checkMaxReload(): void {
    this.reloadCount++
    if (this.reloadCount > 3) {
      this.finishLogin('too_many_reload')
    }
  }

  private finishLogin(result: string, status: boolean = false): void {
    if (result === 'recovery_otp_ready') {
      this.utilActions.otpPreviewReached = true
    }
    this.shouldContinueLoop = false
    this.resultLogin.status = status
    this.resultLogin.message = result
  }
}
