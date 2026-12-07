import type {
  BrowserLoginOptions,
  BrowserUnlockResult,
  ChangePasswordOptions,
} from '../../contracts/browser'
import { delay, isEmpty, remove } from '../../utils'
import { defaultResultUnlockMail } from '../../utils/data'
import {
  BrowserBaseAction,
  pageUtilScripts,
  SELECTOR_UNLOCK_MAIL_BASE,
  type UtilAction,
} from '../utils'

export class UnlockHmail extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private resultUnlock: BrowserUnlockResult = { ...defaultResultUnlockMail }
  private isUnlocked: boolean = false
  private newPasswordMail: string | null = null
  private phoneRecoveryNumber: string | undefined = undefined
  private unlockWithMail: boolean = false
  private selectorList: string[] = [...SELECTOR_UNLOCK_MAIL_BASE]

  constructor(utilAction: UtilAction) {
    super(utilAction.logger)
    this.utilActions = utilAction
  }

  private finishUnlock(result: string, status: boolean = false): void {
    this.shouldContinueLoop = false
    this.resultUnlock.status = status
    this.resultUnlock.message = result
  }

  public async start(
    optionChangePassword: ChangePasswordOptions,
    optionLogin: BrowserLoginOptions,
  ): Promise<BrowserUnlockResult> {
    this.resultUnlock = { ...defaultResultUnlockMail }
    this.shouldContinueLoop = true
    this.retryCount = 0
    this.currentSelector = ''
    this.selectorList = [...SELECTOR_UNLOCK_MAIL_BASE]
    try {
      if (!(await this.utilActions.checkValidMail())) {
        this.finishUnlock('invalid_mail')
        return { ...this.resultUnlock, newPasswordMail: null }
      }

      await this.utilActions.browserDriver
        .getActions()
        .navigation.needGoto(this.utilActions.endpoints.login)

      await this.utilActions.logUpdate({
        action: 'unlock_mail',
        key: 'start_unlock_mail',
        mess: 'start_unlock_mail',
      })

      await this.actionUnlockMail(optionChangePassword, optionLogin)
    } catch (error) {
      this.logger.error('[UnlockHmail.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return {
      ...this.resultUnlock,
      newPasswordMail: this.isUnlocked ? this.newPasswordMail : null,
    }
  }

  private async handlePhoneNumberField(): Promise<void> {
    const smartActions = this.utilActions.browserDriver.getPage().smartActions
    if (this.isUnlocked) {
      await smartActions.smartLocator('#iCollectProofsViewAlternate').click()
      return
    }

    const phoneVerifier = this.utilActions.phoneVerifier
    if (!phoneVerifier) {
      this.finishUnlock('phone_verifier_required')
      throw new Error('PhoneVerifier is required for SMS verification in UnlockHmail')
    }

    const result = await phoneVerifier.getNumber({ appId: 6 })
    this.phoneRecoveryNumber = result?.number?.replace(/^1/, '')
    if (!this.phoneRecoveryNumber) {
      this.finishUnlock('invalid_phone')
      return
    }

    await this.utilActions.logUpdate({
      action: 'unlock_mail',
      key: 'phone_number',
      mess: `phone_number|${this.phoneRecoveryNumber}`,
    })

    await smartActions.smartLocator(this.selector).clear()
    await smartActions.smartLocator(this.selector).fill(this.phoneRecoveryNumber)
    await smartActions.smartLocator('#nextButton').click()
    await delay(1000)
  }

  private async handleProofEmailEntry(): Promise<void> {
    const result = await this.utilActions.activateMailRecovery({
      mail: this.utilActions.account.recoveryEmail,
      pass: this.utilActions.account.recoveryEmailPassword,
    })
    if (!result?.active) {
      this.finishUnlock('mail_recovery_not_active')
      return
    }

    const smartActions = this.utilActions.browserDriver.getPage().smartActions
    await smartActions.smartLocator(this.selector).clear()
    await smartActions.smartLocator(this.selector).fill(this.utilActions.account.recoveryEmail)
    await smartActions.smartLocator(this.selector).press('Enter')
    await delay(1000)

    await this.utilActions.checkErrorTextByXpath(
      '//*[@id="iProofInputError"]',
      this.finishUnlock.bind(this),
    )
    this.unlockWithMail = true
  }

  private async handleProofListSelection(): Promise<void> {
    const resultCheckMail = await this.utilActions.checkOldMailRecovery(
      this.utilActions.account.recoveryEmail,
    )
    if (resultCheckMail) {
      await this.utilActions.logUpdate({
        action: 'unlock_mail',
        key: 'unlock_with_old_mail',
        mess: `unlock_with_old_mail|${this.utilActions.account.recoveryEmail}`,
      })
      return
    }

    const resultCheckPhone = await this.utilActions.checkOldPhoneRecovery(
      this.utilActions.account.phoneNumber,
    )
    if (resultCheckPhone) {
      await this.utilActions.logUpdate({
        action: 'unlock_mail',
        key: 'unlock_with_old_phone',
        mess: `unlock_with_old_phone|${this.utilActions.account.phoneNumber}`,
      })
    }
  }

  private async handleDefaultUnlockNodes(): Promise<void> {
    const actions = this.utilActions.browserDriver.getActions()
    const smartActions = this.utilActions.browserDriver.getPage().smartActions
    const listNode = [
      '[data-testid="SmsBlockDescription"]',
      '#inner div[data-testid="routeAnimationFluent"] #view button[data-testid="primaryButton"]',
      'form button[data-testid="secondaryButton"]',
      'button span[data-automationid="splitbuttonprimary"] #id__0',
    ]
    const node = await actions.pageActions.getElementExistFromListDisplayed(listNode)

    if (node === '[data-testid="SmsBlockDescription"]') {
      const text = await smartActions.smartEvaluate.evaluateWithParams<string | undefined>(
        pageUtilScripts.getInnerText,
        [node],
      )
      await this.utilActions.logUpdate({
        action: 'unlock_mail',
        key: 'custom_failed',
        mess: `custom_failed|${text}`,
      })
      this.finishUnlock(`custom_failed|${text}`)
      return
    }

    if (
      node === 'form button[data-testid="secondaryButton"]'
      || node === 'button span[data-automationid="splitbuttonprimary"] #id__0'
      || node === '#inner div[data-testid="routeAnimationFluent"] #view button[data-testid="primaryButton"]'
    ) {
      await smartActions.smartLocator(node).click()
      await delay(1000)
    }
  }

  private async handleSelectorStep(optionChangePassword: ChangePasswordOptions): Promise<void> {
    const smartActions = this.utilActions.browserDriver.getPage().smartActions

    switch (this.selector) {
      case '#iVerifyPhoneViewAction':
      case '#iLandingViewAction':
      case '#FinishAction':
      case '#StartAction': {
        await smartActions.smartLocator(this.selector).click()
        await delay(1000)
        break
      }
      case '#DisplayPhoneNumber':
      case '#proofField[type="phone"]': {
        await this.handlePhoneNumberField()
        break
      }
      case '#iOttText':
      case '#enter-code-input':
      case '#otc-confirmation-input':
      case '[data-testid="codeEntryField"] input[id="codeEntry-0"]':
      case 'div[data-testid="codeInputWrapper"] input[id="codeEntry-0"]':
      case 'input[id="codeEntry-0"]': {
        if (this.unlockWithMail) {
          await this.utilActions.fillOtpFromEmail(
            this.selector,
            this.utilActions.account.recoveryEmail,
            this.utilActions.account.recoveryEmailPassword,
            this.finishUnlock.bind(this),
          )
        } else {
          await this.utilActions.fillOtpFromPhone(
            this.selector,
            this.phoneRecoveryNumber,
            this.finishUnlock.bind(this),
          )
        }
        break
      }
      case '#iPasswordViewAction': {
        this.newPasswordMail = await this.utilActions.submitNewPassword(
          this.selector,
          optionChangePassword,
          this.finishUnlock.bind(this),
        )
        break
      }
      case '#iFinishViewAction': {
        await smartActions.smartLocator(this.selector).click()
        this.finishUnlock('unlock_hmail_success', true)
        break
      }
      case '[data-testid="switch-arkose"]': {
        await delay(30000)
        break
      }
      case '#iReviewProofsViewAction': {
        this.isUnlocked = true
        await smartActions.smartLocator(this.selector).click()
        break
      }
      case '[name="iProofEmail"]': {
        await this.handleProofEmailEntry()
        break
      }
      case '[name="iProofPhone"]': {
        const phone = this.utilActions.account.phoneNumber?.slice(-4) ?? null
        if (isEmpty(phone) || !phone) {
          this.finishUnlock('no_phone_input')
          break
        }
        await this.utilActions.logUpdate({
          action: 'unlock_mail',
          key: 'wait_input_phone',
          mess: `wait_input_phone|${phone}`,
        })
        await smartActions.smartLocator(this.selector).clear()
        await smartActions.smartLocator(this.selector).fill(phone)
        break
      }
      case '#iProofList': {
        await this.handleProofListSelection()
        break
      }
      default: {
        await this.handleDefaultUnlockNodes()
        break
      }
    }
  }

  private async actionUnlockMail(
    optionChangePassword: ChangePasswordOptions,
    { maxTimeWaitMs = 120000 }: BrowserLoginOptions,
  ): Promise<void> {
    const endTime = Date.now() + maxTimeWaitMs
    const actions = this.utilActions.browserDriver.getActions()

    while (this.shouldContinueLoop && Date.now() < endTime) {
      this.selector = await actions.pageActions.getElementExistFromListDisplayed(this.selectorList)
      this.logger.info(
        `[${this.utilActions.account.email}] Unlock hmail selector: ${this.selector}`,
      )

      if (!this.selector) {
        this.retryCount++
      } else if (this.currentSelector === this.selector) {
        this.retryCount++
      } else {
        this.retryCount = 0
        this.currentSelector = this.selector
        remove(this.selectorList, (x) => x === this.selector)
        this.selectorList.push(this.selector)
      }

      await this.handleSelectorStep(optionChangePassword)
      await delay(1000)
    }
  }
}
