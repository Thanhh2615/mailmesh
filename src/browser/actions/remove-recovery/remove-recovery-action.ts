import type {
  BrowserLoginOptions,
  BrowserRemoveRecoveryResult,
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
} from '../../../contracts/browser'
import { delay } from '../../../utils'
import { defaultResultRemoveMailRecovery } from '../../../utils/data'
import { BrowserBaseAction, SELECTOR_REMOVE_MAIL_RECOVERY, type UtilAction } from '../../utils'
import type { AddMailRecovery } from '../add-recovery'
import {
  executeDeleteProofsViaApi,
  executeDeleteProofViaUi,
  legacyRemoveProofElements,
} from './ui-fallback'

export class RemoveRecoveryMail extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private resultRemoveMail: BrowserRemoveRecoveryResult = { ...defaultResultRemoveMailRecovery }
  private readonly addMailRecovery: AddMailRecovery

  constructor(utilActions: UtilAction, addMailRecovery: AddMailRecovery) {
    super(utilActions.logger)
    this.utilActions = utilActions
    this.addMailRecovery = addMailRecovery
  }

  public async start(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    optionLogin: BrowserLoginOptions,
  ): Promise<BrowserRemoveRecoveryResult> {
    try {
      this.shouldContinueLoop = true
      this.retryCount = 0
      this.resultRemoveMail = { ...defaultResultRemoveMailRecovery }

      if (!(await this.utilActions.checkValidMail())) {
        this.finishRemoveMail('invalid_mail')
        return this.resultRemoveMail
      }

      await this.utilActions.logUpdate({
        action: 'login_mail',
        key: 'start_remove_mail_recovery',
        mess: 'start_remove_mail_recovery',
      })

      const page = this.utilActions.browserDriver.getPage()
      if (!page.url().toLowerCase().includes('/proofs/manage')) {
        await this.utilActions.browserDriver
          .getActions()
          .navigation.needGoto(this.utilActions.endpoints.removeMailRecovery)
      }

      await this.actionRemoveMail(optionChangePassword, optionMailRecovery, optionLogin)
    } catch (error) {
      this.logger.error('[RemoveRecoveryMail.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return this.resultRemoveMail
  }

  private finishRemoveMail(result: string, status: boolean = false): void {
    this.shouldContinueLoop = false
    this.resultRemoveMail.status = status
    this.resultRemoveMail.message = result
  }

  private async handleRemoveProofsOnManagePage(): Promise<boolean> {
    const page = this.utilActions.browserDriver.getPage()
    const newMail = this.addMailRecovery.addedRecoveryMail?.mail?.trim().toLowerCase() ?? ''
    const oldMail = this.utilActions.account.recoveryEmail?.trim().toLowerCase() ?? ''
    const finish = this.finishRemoveMail.bind(this)

    this.logger.info(`[${this.utilActions.account.email}] Handling remove proofs on manage page`, {
      newMail,
      oldMail,
    })

    if (await executeDeleteProofsViaApi(this.utilActions, page, newMail, oldMail, finish)) {
      return true
    }

    if (oldMail && (await executeDeleteProofViaUi(this.utilActions, page, oldMail, finish))) {
      return true
    }

    return false
  }

  private async handleLegacyRemoveFallback(): Promise<void> {
    const page = this.utilActions.browserDriver.getPage()
    for (let max = 3; max > 0; max--) {
      const elementMails = (await page.$$(this.selector)) ?? []
      if (elementMails.length <= 1) {
        break
      }
      await legacyRemoveProofElements(this.utilActions, elementMails)
      await page.reload({ waitUntil: 'domcontentloaded' })
    }

    const result = (await page.$$(this.selector))?.length === 1
    this.finishRemoveMail(
      result ? 'delete_recovery_mail_success' : 'remove_mail_failed',
      result,
    )
  }

  private async handleSelectorStep(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    maxRetry: number,
    maxTimeWaitMs: number,
  ): Promise<void> {
    const actions = this.utilActions.browserDriver.getActions()
    const finish = this.finishRemoveMail.bind(this)

    switch (this.selector) {
      case '[name="passwd"]': {
        await this.utilActions.checkInputPass(this.selector, this.utilActions.account.password, finish)
        await actions.navigation.needGoto(this.utilActions.endpoints.removeMailRecovery)
        break
      }
      case 'div[role="listitem"] div[role="group"]':
      case '#pageContent [role="listitem"]': {
        await this.utilActions.checkOldMailRecovery(this.utilActions.account.recoveryEmail, finish)
        break
      }
      case '#StartAction': {
        await this.utilActions.logUpdate({
          action: 'login_mail',
          key: 'hotmail_lock',
          mess: 'hotmail_lock',
        })
        this.finishRemoveMail('hotmail_lock')
        break
      }
      case '#proof-confirmation-email-input':
      case '#proof-confirmation': {
        await this.utilActions.inputOldMailRecovery(
          this.selector,
          this.utilActions.account.recoveryEmail,
          finish,
        )
        break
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
        break
      }
      case '[name="EmailAddress"]': {
        if (!optionMailRecovery.isUse) {
          this.finishRemoveMail('add_mail_recovery')
          break
        }
        await this.addMailRecovery.start(optionChangePassword, optionMailRecovery, {
          maxRetry,
          maxTimeWaitMs,
        })
        break
      }
      case 'div[role="listitem"]':
      case 'div[role="button"][aria-expanded]':
      case 'button[data-bi-cn*="remove"]':
      case '[id*="Email"] [role="button"]': {
        if (!(await this.handleRemoveProofsOnManagePage())) {
          await this.handleLegacyRemoveFallback()
        }
        break
      }
      default: {
        const cancelSel = await actions.pageActions.getElementExistFromListDisplayed(['#iCancel'])
        if (cancelSel) {
          await this.utilActions.browserDriver
            .getPage()
            .smartActions.smartLocator(cancelSel)
            .click()
          await delay(1000)
          break
        }
        await delay(2000)
        break
      }
    }
  }

  private async actionRemoveMail(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    { maxTimeWaitMs = 120000, maxRetry = 3 }: BrowserLoginOptions,
  ): Promise<void> {
    const endTime = Date.now() + maxTimeWaitMs
    const actions = this.utilActions.browserDriver.getActions()

    while (this.shouldContinueLoop && Date.now() < endTime) {
      const currentUrl = this.utilActions.browserDriver.getPage().url()
      if (
        currentUrl.toLowerCase().includes('/proofs/manage')
        && (await this.handleRemoveProofsOnManagePage())
      ) {
        break
      }

      this.selector = await actions.pageActions.getElementExistFromListDisplayed(
        SELECTOR_REMOVE_MAIL_RECOVERY,
      )
      this.logger.info(
        `[${this.utilActions.account.email}] Remove recovery mail selector: ${this.selector}`,
      )

      await this.handleSelectorStep(optionChangePassword, optionMailRecovery, maxRetry, maxTimeWaitMs)
      await delay(1000)
    }
  }
}
