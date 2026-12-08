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
import {
  handleCodeEntryOrPhoneSwitchStep,
  handleDefaultLoginFallback,
  handleProfileLoggedInSelector,
  handleProofListStep,
  handleRecoveryProofInputStep,
  handleSelectProofActionStep,
  isPostLoginUrlReady,
  selectLoginAccountTile,
} from './login-helpers'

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

  private async dispatchSelectorStep(optionChangePassword: ChangePasswordOptions): Promise<void> {
    const finishLogin = this.finishLogin.bind(this)
    const smartActions = this.utilActions.browserDriver.getPage().smartActions

    switch (this.selector) {
      case 'div[role="listitem"] div[role="group"]':
      case '#pageContent [role="listitem"]':
      case 'div[role="listitem"]': {
        await this.utilActions.checkOldMailRecovery(
          this.utilActions.account.recoveryEmail,
          finishLogin,
        )
        break
      }
      case '#iProofEmail':
      case '[name="iProofEmail"]':
      case '#proof-confirmation-email-input':
      case '#proof-confirmation': {
        await this.utilActions.checkInputMail(
          this.selector,
          this.utilActions.account.recoveryEmail,
          finishLogin,
        )
        break
      }
      case '#iProofList':
      case '[name="proof"]': {
        await handleProofListStep(this.utilActions, finishLogin)
        break
      }
      case '[name="loginfmt"][aria-required="true"]':
      case '#usernameEntry':
      case '[name="loginfmt"]': {
        await this.utilActions.checkInputMail(
          this.selector,
          this.utilActions.account.email,
          finishLogin,
        )
        break
      }
      case '[name="passwd"][aria-required="true"]':
      case '[name="passwd"]': {
        await this.utilActions.checkInputPass(
          this.selector,
          this.newPasswordMail ?? this.utilActions.account.password,
          finishLogin,
        )
        break
      }
      case 'span div a[href*="Password"]': {
        await smartActions.smartLocator(this.selector).click()
        this.finishLogin('login_failed', true)
        break
      }
      case '#iSelectProofAction': {
        await handleSelectProofActionStep(this.utilActions, finishLogin)
        break
      }
      case '#iPasswordViewAction':
      case '#iResetPasswordAction': {
        this.newPasswordMail = await this.utilActions.submitNewPassword(
          this.selector,
          optionChangePassword,
          finishLogin,
        )
        break
      }
      case '#iResetSuccessPwdChanged': {
        this.isPasswordChanged = true
        await smartActions.smartLocator('#iResetSuccess button').click()
        break
      }
      case '[data-testid="codeEntryField"] input[id="codeEntry-0"]':
      case '[data-testid="codeEntry"] input[id="codeEntry-0"]':
      case 'div[data-testid="codeInputWrapper"] input[id="codeEntry-0"]':
      case 'input[id="codeEntry-0"]':
      case '#otc-confirmation-input': {
        await handleCodeEntryOrPhoneSwitchStep(this.utilActions, this.selector, finishLogin)
        break
      }
      case '#iVerifyText': {
        await this.utilActions.fillOtpFromEmail(
          this.selector,
          this.utilActions.account.recoveryEmail,
          this.utilActions.account.recoveryEmailPassword,
          finishLogin,
        )
        break
      }
      case '#O365_MainLink_Me':
      case '#mectrl_currentAccount_primary':
      case '#mectrl_headerPicture':
      case 'div[data-testid="profile-section"]':
      case '#meControl':
      case 'a[href*="password/change"]': {
        await handleProfileLoggedInSelector(this.utilActions, this.selector, finishLogin)
        break
      }
      case '#tilesHolder .table-row':
      case 'div[data-test="table-row"]':
      case 'div[role="button"][data-testid="accountTile"]': {
        await selectLoginAccountTile(this.utilActions, this.selector)
        this.retryCount = 0
        break
      }
      case '#uhf-c-nav a[id*="c-shellmenu_custom_outline_signin"]':
      case 'a[data-bi-cn="SignIn"]':
      case '[data-task="signin"]': {
        this.logger.info(
          `[${this.utilActions.account.email}] Clicking sign in button: ${this.selector}`,
        )
        await smartActions.smartLocator(this.selector).first().click().catch(() => undefined)
        this.retryCount = 0
        await delay(2000)
        break
      }
      case '[name="DontShowAgain"]': {
        await this.utilActions.dismissDontShowAgain(this.selector)
        break
      }
      case '[name="EmailAddress"]':
      case 'form[action*="login.live.com"][id="frmVerifyProof"]': {
        await handleRecoveryProofInputStep(this.utilActions, this.selector, finishLogin)
        break
      }
      case '#loadingScreen': {
        await this.utilActions.browserDriver.getPage().reload({ waitUntil: 'domcontentloaded' })
        this.checkMaxReload()
        break
      }
      case '#StartAction': {
        await this.utilActions.logUpdate({
          action: 'login_mail',
          key: 'hotmail_lock',
          mess: 'hotmail_lock',
        })
        this.finishLogin('hotmail_lock')
        break
      }
      case '[data-testid="humanCaptchaIframe"]': {
        await this.utilActions.logUpdate({
          action: 'login_mail',
          key: 'human_captcha_detected',
          mess: 'human_captcha_detected',
        })
        if (!(await this.utilActions.handleHumanCaptcha('login_mail'))) {
          this.finishLogin('human_captcha_failed')
        }
        break
      }
      case 'img[data-testid="accessibleImg"][src*="block_verify"]': {
        await this.utilActions.logUpdate({
          action: 'login_mail',
          key: 'account_recovery_blocked',
          mess: 'account_recovery_blocked',
        })
        this.finishLogin('account_recovery_blocked')
        break
      }
      case '#iOttText': {
        await this.utilActions.fillOtpFromEmail(
          this.selector,
          this.utilActions.account.recoveryEmail,
          this.utilActions.account.recoveryEmailPassword,
          finishLogin,
        )
        break
      }
      default: {
        await handleDefaultLoginFallback(
          this.utilActions,
          this.errorPageHandler,
          finishLogin,
          () => {
            this.retryCount = 0
          },
          () => this.checkMaxReload(),
        )
        break
      }
    }
  }

  private async actionLoginMail(
    optionChangePassword: ChangePasswordOptions,
    options: BrowserLoginOptions = {},
  ): Promise<void> {
    const { maxTimeWaitMs = 120000, maxRetry = 10 } = options
    const endTime = Date.now() + maxTimeWaitMs

    while (this.shouldContinueLoop && Date.now() < endTime) {
      const credentialStep = await this.credentialAction.step(options)
      if (credentialStep.message) {
        this.finishLogin(credentialStep.message)
        break
      }
      if (credentialStep.handled) {
        await delay(1000)
        continue
      }
      if (await isPostLoginUrlReady(this.utilActions, this.credentialAction.activePage)) {
        this.finishLogin('login_success', true)
        break
      }
      if (
        this.credentialAction.activePage
        && this.credentialAction.activePage !== this.utilActions.browserDriver.getPage()
      ) {
        this.finishLogin('recovery_continuation_required')
        break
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

      try {
        await this.dispatchSelectorStep(optionChangePassword)
      } catch (error) {
        if (isFatalBrowserError(error)) {
          this.logger.warn('[LoginHmail.actionLoginMail] Browser disconnected, aborting', {
            email: this.utilActions.account.email,
          })
          this.finishLogin('browser_disconnected')
          break
        }
        this.retryCount++
        this.logger.warn('[LoginHmail.actionLoginMail] Iteration error', {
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
