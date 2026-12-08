import type {
  BrowserChangePasswordResult,
  BrowserLoginOptions,
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
  RecoveryEmailCredential,
} from '../../contracts/browser'
import { delay } from '../../utils'
import { defaultResultChangePasswordMail } from '../../utils/data'
import {
  BrowserBaseAction,
  isFatalBrowserError,
  pageUtilScripts,
  SELECTOR_CHANGE_PASSWORD_MAIL,
  type UtilAction,
} from '../utils'
import type { AddMailRecovery } from './add-mail-recovery'

export class ChangePasswordMail extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private readonly addMailRecovery: AddMailRecovery
  private resultChangePasswordMail: BrowserChangePasswordResult = {
    ...defaultResultChangePasswordMail,
  }

  private isMailRecoveryAdded: boolean = false
  private isPasswordChanged: boolean = false
  private newPasswordMail: string | null = null
  private newMailRecovery: RecoveryEmailCredential | null = null

  constructor(utilActions: UtilAction, addMailRecovery: AddMailRecovery) {
    super(utilActions.logger)
    this.utilActions = utilActions
    this.addMailRecovery = addMailRecovery
  }

  public async start(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    optionLogin: BrowserLoginOptions,
  ): Promise<BrowserChangePasswordResult> {
    this.resultChangePasswordMail = { ...defaultResultChangePasswordMail }
    this.shouldContinueLoop = true
    this.retryCount = 0
    this.currentSelector = ''
    try {
      if (!(await this.utilActions.checkValidMail())) {
        this.finishChangePasswordMail('invalid_mail')
        return { ...this.resultChangePasswordMail, newPasswordMail: null, newMailRecovery: null }
      }

      await this.utilActions.logUpdate({
        action: 'login_mail',
        key: 'start_change_password_mail',
        mess: 'start_change_password_mail',
      })

      await this.utilActions.browserDriver
        .getActions()
        .navigation.needGoto(this.utilActions.endpoints.changePasswordMail)

      await this.actionChangePasswordMail(optionChangePassword, optionMailRecovery, optionLogin)
    } catch (error) {
      this.logger.error('[ChangePasswordMail.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return {
      ...this.resultChangePasswordMail,
      newPasswordMail: this.isPasswordChanged ? this.newPasswordMail : null,
      newMailRecovery: this.isMailRecoveryAdded ? this.newMailRecovery : null,
    }
  }

  private finishChangePasswordMail(result: string, status: boolean = false): void {
    this.shouldContinueLoop = false
    this.resultChangePasswordMail.status = status
    this.resultChangePasswordMail.message = result
  }

  private async checkErrorChangePasswordMail(): Promise<string | undefined> {
    const listNodeError = ['#EmailError', '#pPwdErrorArea', '#pNewPwdErrorArea']
    const selector = await this.utilActions.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed(listNodeError)
    if (!selector) {
      return undefined
    }

    const textError = await this.utilActions.browserDriver
      .getPage()
      .smartActions.smartEvaluate.evaluateWithParams<string | undefined>(
        pageUtilScripts.getInnerText,
        [selector],
      )
    await this.utilActions.logUpdate({
      action: 'change_password_mail',
      key: 'error_change_password_mail',
      mess: `custom_failed|${textError}`,
    })
    return textError
  }

  private async submitPasswordForm(optionChangePassword: ChangePasswordOptions): Promise<boolean> {
    const textError = await this.checkErrorChangePasswordMail()
    if (textError) {
      this.finishChangePasswordMail(textError)
      return false
    }

    const nextPassword = await this.utilActions.createNewPassword(optionChangePassword)
    this.newPasswordMail = nextPassword
    const smartActions = this.utilActions.browserDriver.getPage().smartActions

    if (this.selector === '#iCurPassword') {
      await smartActions.smartLocator(this.selector).clear()
      await smartActions.smartLocator(this.selector).fill(this.utilActions.account.password)
    }

    await smartActions.smartLocator('#iPassword').clear()
    await smartActions.smartLocator('#iPassword').fill(nextPassword)
    await smartActions.smartLocator('#iRetypePassword').clear()
    await smartActions.smartLocator('#iRetypePassword').fill(nextPassword)
    await smartActions.smartLocator('#UpdatePasswordAction').click()
    await delay(1000)

    const postError = await this.checkErrorChangePasswordMail()
    if (postError) {
      this.finishChangePasswordMail(postError)
    } else {
      this.isPasswordChanged = true
    }
    return true
  }

  private async handleSelectorStep(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
  ): Promise<boolean> {
    const actions = this.utilActions.browserDriver.getActions()
    const finish = this.finishChangePasswordMail.bind(this)

    switch (this.selector) {
      case '[name="passwd"]': {
        await this.utilActions.checkInputPass(
          this.selector,
          this.newPasswordMail ?? this.utilActions.account.password,
          finish,
        )
        const target = this.newPasswordMail
          ? this.utilActions.endpoints.outlook
          : this.utilActions.endpoints.changePasswordMail
        await actions.navigation.needGoto(target)
        return true
      }
      case '#StartAction': {
        await this.utilActions.logUpdate({
          action: 'login_mail',
          key: 'hotmail_lock',
          mess: 'hotmail_lock',
        })
        this.finishChangePasswordMail('hotmail_lock')
        return true
      }
      case 'div[role="listitem"] div[role="group"]':
      case '#pageContent [role="listitem"]': {
        await this.utilActions.checkOldMailRecovery(this.utilActions.account.recoveryEmail, finish)
        return true
      }
      case '#proof-confirmation-email-input':
      case '#proof-confirmation': {
        await this.utilActions.checkInputMail(
          this.selector,
          this.utilActions.account.recoveryEmail,
          finish,
        )
        return true
      }
      case '[data-testid="codeEntryField"] input[id="codeEntry-0"]':
      case 'div[data-testid="codeInputWrapper"] input[id="codeEntry-0"]':
      case 'input[id="codeEntry-0"]':
      case '#otc-confirmation-input': {
        await this.utilActions.fillOtpFromEmail(
          this.selector,
          this.utilActions.account.recoveryEmail,
          this.utilActions.account.recoveryEmailPassword,
          finish,
        )
        return true
      }
      case '[name="EmailAddress"]': {
        if (!optionMailRecovery.isUse) {
          this.finishChangePasswordMail('add_mail_recovery')
          return true
        }
        const result = await this.addMailRecovery.start(
          optionChangePassword,
          optionMailRecovery,
          { maxTimeWaitMs: 120000, maxRetry: 3 },
        )
        this.isMailRecoveryAdded = Boolean(result.newMailRecovery)
        this.newMailRecovery = result.newMailRecovery
        return true
      }
      case '#iPassword':
      case '#iCurPassword':
        return this.submitPasswordForm(optionChangePassword)
      case '#O365_MainLink_Me': {
        if (!this.newPasswordMail || !this.isPasswordChanged) {
          this.retryCount++
          await actions.navigation.needGoto(this.utilActions.endpoints.changePasswordMail)
          return true
        }
        this.finishChangePasswordMail('change_password_mail_success', true)
        return true
      }
      default: {
        const cancelSel = await actions.pageActions.getElementExistFromListDisplayed(['#iCancel'])
        if (cancelSel) {
          await this.utilActions.browserDriver
            .getPage()
            .smartActions.smartLocator(cancelSel)
            .click()
          await delay(1000)
          return true
        }
        await delay(2000)
        return true
      }
    }
  }

  private async runIterationSafely(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
  ): Promise<boolean> {
    try {
      return await this.handleSelectorStep(optionChangePassword, optionMailRecovery)
    } catch (error) {
      if (isFatalBrowserError(error)) {
        this.logger.warn('[ChangePasswordMail] Browser disconnected, aborting', {
          email: this.utilActions.account.email,
        })
        this.finishChangePasswordMail('browser_disconnected')
        return false
      }
      this.logger.warn('[ChangePasswordMail] Iteration error', {
        email: this.utilActions.account.email,
        selector: this.selector,
        message: String(error),
      })
      this.retryCount++
      return true
    }
  }

  private async actionChangePasswordMail(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    { maxRetry = 3, maxTimeWaitMs = 120000 }: BrowserLoginOptions,
  ): Promise<void> {
    const endTime = Date.now() + maxTimeWaitMs

    while (this.shouldContinueLoop && Date.now() < endTime) {
      this.selector = await this.utilActions.browserDriver
        .getActions()
        .pageActions.getElementExistFromListDisplayed(SELECTOR_CHANGE_PASSWORD_MAIL)
      this.logger.info(
        `[${this.utilActions.account.email}] Change password mail selector: ${this.selector}`,
      )

      if (this.retryCount > maxRetry) {
        this.finishChangePasswordMail(`too_many_retry|${this.selector}`)
        break
      }

      if (this.currentSelector !== this.selector) {
        this.retryCount = 0
        this.currentSelector = this.selector
      } else {
        this.retryCount++
      }

      const keepRunning = await this.runIterationSafely(optionChangePassword, optionMailRecovery)
      if (!keepRunning) {
        break
      }
      await delay(1000)
    }
  }
}
