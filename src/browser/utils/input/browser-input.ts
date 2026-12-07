import { delay, isEmpty } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import { submitProofEmail } from '../fluent-proof'
import { pageActionScripts } from '../script'
import {
  evaluateInnerTextError,
  fillPrimaryEmailInput,
  findUsePasswordFooterButton,
  handlePasswordErrorFallback,
  submitOldRecoveryEmailAndCheckError,
  submitPasswordAndCheckError,
} from './typing-helpers'

function isRecoveryInputSelector(selector: string, mail: string, recoveryEmail: string): boolean {
  const inputMailLower = (mail ?? '').trim().toLowerCase()
  const recoveryMailLower = (recoveryEmail ?? '').trim().toLowerCase()
  return (
    selector === '#iProofEmail'
    || selector === '[name="iProofEmail"]'
    || selector === '#proof-confirmation-email-input'
    || selector === '#proof-confirmation'
    || selector.includes('proof')
    || selector.includes('Proof')
    || selector.includes('confirmation')
    || (selector === 'input[type="email"]' && !!inputMailLower && inputMailLower === recoveryMailLower)
  )
}

export class BrowserInputService {
  private readonly ctx: BrowserUtilActionContext

  constructor(ctx: BrowserUtilActionContext) {
    this.ctx = ctx
  }

  public async checkInputMail(
    selector: string,
    mail: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    const isMailRecovery = isRecoveryInputSelector(
      selector,
      mail,
      this.ctx.account.recoveryEmail,
    )
    const effectiveMail = mail || (isMailRecovery ? this.ctx.account.email : '')

    if (isEmpty(effectiveMail)) {
      callbackFinish('no_mail_input_check')
      await this.ctx.logUpdate({
        action: 'check_input_mail',
        key: 'no_mail_input_check',
        mess: 'no_mail_input_check',
      })
      return
    }

    const normalizedMail = effectiveMail.trim()
    await this.ctx.logUpdate({
      action: 'login_mail',
      key: isMailRecovery ? 'wait_input_mail_recovery' : 'wait_input_email',
      mess: `${isMailRecovery ? 'wait_input_mail_recovery' : 'wait_input_email'}|${normalizedMail}`,
    })

    const normalizedLower = normalizedMail.toLowerCase()
    if (isMailRecovery) {
      if (!(await submitProofEmail(this.ctx, selector, normalizedLower))) {
        return
      }
    } else {
      await fillPrimaryEmailInput(this.ctx, selector, normalizedMail)
    }

    await this.reportEmailInputError(isMailRecovery, callbackFinish)
  }

  private async reportEmailInputError(
    isMailRecovery: boolean,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    const nodeError = await this.ctx.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed([
        '#usernameError',
        '#iSigninNameError',
        '#iProofInputError:not(.Hide)',
      ])
    if (!nodeError) {
      return
    }

    const errorText = await this.ctx.browserDriver
      .getPage()
      .smartActions.smartLocator(nodeError)
      .textContent()
      .catch(() => '')
    if (!errorText || errorText.trim().length === 0) {
      return
    }

    await this.ctx.logUpdate({
      action: 'login_mail',
      key: isMailRecovery ? 'wrong_mail_recovery' : 'wrong_hotmail',
      mess: `${isMailRecovery ? 'wrong_mail_recovery' : 'wrong_hotmail'}|${errorText.trim()}`,
    })
    callbackFinish(isMailRecovery ? 'wrong_mail_recovery' : 'wrong_hotmail')
  }

  public async checkInputPass(
    selector: string,
    pass: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    if (isEmpty(pass)) {
      callbackFinish('no_pass_input')
      await this.ctx.logUpdate({
        action: 'check_input_pass',
        key: 'no_pass_input',
        mess: 'no_pass_input',
      })
    }

    const node = await this.ctx.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed([
        '#passwordError',
        '[data-testid="inputComponentWrapper"] [role="alert"]',
        '[data-testid="passwordEntry"] [role="alert"]',
      ])

    switch (node) {
      case '#passwordError':
      case '[data-testid="inputComponentWrapper"] [role="alert"]':
      case '[data-testid="passwordEntry"] [role="alert"]': {
        await handlePasswordErrorFallback(this.ctx)
        break
      }

      default: {
        await submitPasswordAndCheckError(this.ctx, selector, pass)
        break
      }
    }
  }

  public async checkErrorTextByXpath(
    xpath: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    const textError = await this.ctx.browserDriver
      .getPage()
      .smartActions.smartEvaluate.evaluateWithParams<string>(
        pageActionScripts.getAttributeTextByXPath,
        [xpath],
      )
    if (!textError) {
      return
    }

    callbackFinish(`custom_failed|${textError}`)
    await this.ctx.logUpdate({
      action: 'login_mail',
      key: 'custom_failed',
      mess: `custom_failed|${textError}`,
    })
  }

  public async checkErrorMail(): Promise<string | undefined> {
    const listNodeError = [
      '#EmailError',
      '#otc-confirmation-inputError',
      '#iVerifyTextError',
      '#iVerificationErr',
      '#proofInput0Error',
      '#iVerifyCodeError',
    ]
    const selector = await this.ctx.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed(listNodeError)
    if (!selector) {
      return undefined
    }

    const textError = await evaluateInnerTextError(this.ctx, selector)
    await this.ctx.logUpdate({
      action: 'add_mail_recovery',
      key: 'error_add_mail',
      mess: `custom_failed|${textError}`,
    })
    return textError
  }

  public async dismissDontShowAgain(selector: string): Promise<void> {
    await this.ctx.logUpdate({
      action: 'check_dont_show_again',
      key: 'check_dont_show_again',
      mess: 'check_dont_show_again',
    })

    const page = this.ctx.browserDriver.getPage()
    try {
      await page.smartActions.smartLocator(selector).click()
    } catch (error) {
      // KMSI confirmation screens may omit the DontShowAgain checkbox; ignore to continue confirming
      this.ctx.logger.debug('[BrowserInput.dismissDontShowAgain] Checkbox click skipped', {
        selector,
        message: String(error),
      })
    }

    await delay(5000)
    const selectorClick = await this.ctx.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed([
        '#idSIButton9',
        '#acceptButton',
        'button[data-testid="primaryButton"]',
        'button[type="submit"]',
      ])
    if (selectorClick) {
      await page.smartActions.smartLocator(selectorClick).click()
      await delay(5000)
    }
  }

  public async inputOldMailRecovery(
    selector: string,
    email: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    const normalizedEmail = (email || this.ctx.account.email || '').trim().toLowerCase()
    if (isEmpty(normalizedEmail)) {
      callbackFinish('no_mail_input')
      await this.ctx.logUpdate({
        action: 'add_mail_recovery',
        key: 'no_mail_input',
        mess: 'no_mail_input',
      })
      return
    }

    const textError = await this.checkErrorMail()
    if (textError) {
      callbackFinish(`custom_failed|${textError}`)
      return
    }

    const buttonLocator = await findUsePasswordFooterButton(this.ctx, selector, normalizedEmail)
    if (buttonLocator) {
      await this.ctx.logUpdate({
        action: 'add_mail_recovery',
        key: 'check_old_mail_recovery_success',
        mess: `check_old_mail_recovery_success|${email || normalizedEmail}`,
      })
      await buttonLocator.click()
      await delay(1000)
      return
    }

    await submitOldRecoveryEmailAndCheckError(
      this.ctx,
      selector,
      normalizedEmail,
      () => this.checkErrorMail(),
      callbackFinish,
    )
  }

  public async selectAccountTile(selector: string): Promise<boolean> {
    const page = this.ctx.browserDriver.getPage()
    const email = (this.ctx.account.email || '').toLowerCase()
    const matchingTile = page.locator(selector).filter({ hasText: email }).first()
    const exists = await matchingTile
      .count()
      .then((c) => c > 0)
      .catch(() => false)
    if (exists) {
      await matchingTile.click().catch(() => undefined)
      return true
    }
    await page.smartActions
      .smartLocator(selector)
      .first()
      .click()
      .catch(() => undefined)
    return true
  }
}
