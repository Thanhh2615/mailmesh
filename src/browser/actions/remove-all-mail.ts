import type { BrowserLoginOptions, BrowserRemoveAllResult } from '../../contracts/browser'
import { delay } from '../../utils'
import { defaultResultRemoveAllDataMail } from '../../utils/data'
import { BrowserBaseAction, type UtilAction } from '../utils'

export class RemoveAllMail extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private resultRemoveAllMail: BrowserRemoveAllResult = { ...defaultResultRemoveAllDataMail }

  constructor(utilAction: UtilAction) {
    super(utilAction.logger)
    this.utilActions = utilAction
  }

  public async start(optionLogin: BrowserLoginOptions): Promise<BrowserRemoveAllResult> {
    this.resultRemoveAllMail = { ...defaultResultRemoveAllDataMail }
    this.shouldContinueLoop = true
    try {
      await this.utilActions.logUpdate({
        action: 'login_mail',
        key: 'start_remove_all_mail',
        mess: 'start_remove_all_mail',
      })

      await this.utilActions.browserDriver
        .getActions()
        .navigation.needGoto(this.utilActions.endpoints.outlook)

      await this.actionRemoveAllMail(optionLogin)
    } catch (error) {
      this.logger.error('[RemoveAllMail.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return this.resultRemoveAllMail
  }

  private finishRemoveAllMail(result: string, status: boolean = false): void {
    this.shouldContinueLoop = false
    this.resultRemoveAllMail.status = status
    this.resultRemoveAllMail.message = result
  }

  private async handleSelectorStep(): Promise<void> {
    const page = this.utilActions.browserDriver.getPage()
    const actions = this.utilActions.browserDriver.getActions()

    switch (this.selector) {
      case 'div[data-unique-id="114"] i[data-icon-name="DeleteRegular"]': {
        await page.smartActions.smartLocator(this.selector).click()
        const buttonSubmit = await actions.pageActions.waitForSelector(
          'div[role="dialog"][aria-describedby="confirmDialogDescription"] button',
        )
        if (buttonSubmit) {
          await buttonSubmit.click()
        }
        break
      }
      case '[id="MailList"] [id="EmptyState_MainMessage"]': {
        this.finishRemoveAllMail('remove_all_mail_success')
        break
      }
      default: {
        await delay(1000)
        break
      }
    }
  }

  private async actionRemoveAllMail({ maxTimeWaitMs = 120000 }: BrowserLoginOptions): Promise<void> {
    const endTime = Date.now() + maxTimeWaitMs
    const actions = this.utilActions.browserDriver.getActions()

    while (this.shouldContinueLoop && Date.now() < endTime) {
      this.selector = await actions.pageActions.getElementExistFromListDisplayed([
        'div[data-unique-id="114"] i[data-icon-name="DeleteRegular"]',
        '[id="MailList"] [id="EmptyState_MainMessage"]',
      ])
      this.logger.info(
        `[${this.utilActions.account.email}] Remove all mail selector: ${this.selector}`,
      )
      await this.handleSelectorStep()
    }
  }
}
