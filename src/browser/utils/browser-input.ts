import type { SmartLocator } from '../../contracts/browser'
import { delay, isEmpty } from '../../utils'
import type { BrowserUtilActionContext } from './context'
import { submitProofEmail } from './fluent-proof'
import { clickSubmitWithFallback, findVisibleSelectorText } from './input-util'
import { pageActionScripts, pageUtilScripts } from './script'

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
      const locator = this.ctx.browserDriver.getPage().smartActions.smartLocator(selector)
      await locator.click().catch((error) => {
        this.ctx.logger.debug('[BrowserInput.checkInputMail] Input click skipped', {
          selector,
          message: String(error),
        })
      })
      await locator.clear().catch((error) => {
        this.ctx.logger.debug('[BrowserInput.checkInputMail] Input clear skipped', {
          selector,
          message: String(error),
        })
      })
      await locator.fill(normalizedMail)
      await delay(500)

      await clickSubmitWithFallback(this.ctx.browserDriver, selector, [
        '#iSelectProofAction',
        'input[id="iSelectProofAction"]',
        'button[id="iSelectProofAction"]',
        'input[value="Send code"]',
        '#idSIButton9',
        'button[data-testid="primaryButton"]',
        'button[type="submit"]',
        'input[type="submit"]',
        '#iNext',
        '#proof-confirmation-btn',
      ])
      await delay(1000)
    }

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

    const actions = this.ctx.browserDriver.getActions()
    const page = this.ctx.browserDriver.getPage()
    const node = await actions.pageActions.getElementExistFromListDisplayed([
      '#passwordError',
      '[data-testid="inputComponentWrapper"] [role="alert"]',
      '[data-testid="passwordEntry"] [role="alert"]',
    ])

    switch (node) {
      case '#passwordError':
      case '[data-testid="inputComponentWrapper"] [role="alert"]':
      case '[data-testid="passwordEntry"] [role="alert"]': {
        const forgotSelector = await actions.pageActions.getElementExistFromListDisplayed([
          '[data-testid="passwordEntryForm"] div button[type="button"][class*="fui-Link"]',
          '#idA_PWD_ForgotPassword',
        ])
        if (
          forgotSelector === '[data-testid="passwordEntryForm"] div button[type="button"][class*="fui-Link"]'
          || forgotSelector === '#idA_PWD_ForgotPassword'
        ) {
          await page.smartActions.smartLocator(forgotSelector).click()
        }
        break
      }

      default: {
        await this.ctx.logUpdate({
          action: 'login_mail',
          key: 'wait_input_password',
          mess: 'wait_input_password',
        })

        await page.smartActions.smartLocator(selector).clear()
        await page.smartActions.smartLocator(selector).fill(pass)

        const nodeClick = await actions.pageActions.getElementExistFromListDisplayed([
          '#idSIButton9',
          'button[data-testid="primaryButton"]',
          'button[type="submit"]',
        ])

        if (nodeClick) {
          await page.smartActions.smartLocator(nodeClick).click()
        }
        await delay(1000)

        const validationNode = await actions.pageActions.getElementExistFromListDisplayed([
          'div[id*="__validationMessage"] span',
        ])
        if (!validationNode) {
          break
        }

        await this.ctx.logUpdate({
          action: 'login_mail',
          key: 'wrong_password',
          mess: 'wrong_password',
        })

        const recoveryDomain = this.ctx.account.recoveryEmail.split('@')[1]
        if (recoveryDomain) {
          await page.smartActions.smartEvaluate.evaluateWithParams(
            pageActionScripts.clickSelectorByInnerText,
            ['[data-testid="viewFooter"] [role="button"]', recoveryDomain],
          )
        }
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

    const textError = await this.ctx.browserDriver
      .getPage()
      .smartActions.smartEvaluate.evaluateWithParams<string | undefined>(
        pageUtilScripts.getInnerText,
        [selector],
      )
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

    const buttonLocator = await this.findUsePasswordFooterButton(selector, normalizedEmail)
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

    const submitted = await submitProofEmail(this.ctx, selector, normalizedEmail, [
      'button[type="submit"]',
      '#idSIButton9',
      '#iNext',
      'button[data-testid="primaryButton"]',
      '#proof-confirmation-btn',
      'input[type="submit"]',
    ])
    if (!submitted) {
      return
    }
    await delay(500)

    const existingError = await this.checkErrorMail()
    if (existingError) {
      callbackFinish(`custom_failed|${existingError}`)
      return
    }

    const fluentError = await findVisibleSelectorText(
      this.ctx.browserDriver.getPage().smartActions,
      ['.fui-Field__validationMessage', '[role="alert"]'],
      { requireNonEmptyText: true, logger: this.ctx.logger },
    )
    if (!fluentError?.text) {
      return
    }

    this.ctx.logger.warn('[BrowserInput.inputOldMailRecovery] Fluent error displayed', {
      selector: fluentError.selector,
      errorMessage: fluentError.text,
    })
    await this.ctx.logUpdate({
      action: 'add_mail_recovery',
      key: 'error_add_mail',
      mess: `custom_failed|${fluentError.text}`,
    })
    callbackFinish(`custom_failed|${fluentError.text}`)
  }

  private async findUsePasswordFooterButton(
    selector: string,
    normalizedEmail: string,
  ): Promise<SmartLocator | undefined> {
    const smartActions = this.ctx.browserDriver.getPage().smartActions
    const buttonSelector = '#view [data-testid="viewFooter"] span[role="button"]'
    try {
      const countButton = await smartActions.smartLocator(buttonSelector).count()
      for (let i = 0; i < countButton; i++) {
        const locator = smartActions.smartLocator(buttonSelector).nth(i)
        const textContent = await locator.textContent()
        if (textContent?.toLowerCase().includes('use your password')) {
          return locator
        }
      }
    } catch (error) {
      this.ctx.logger.debug('[BrowserInput.inputOldMailRecovery] Footer button check failed', {
        selector,
        email: normalizedEmail,
        message: String(error),
      })
    }
    return undefined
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
