import type { ChangePasswordOptions } from '../../contracts/browser'
import { randomInt, randomText } from '../../utils'
import type { BrowserUtilActionContext } from './context'
import type { BrowserInputService } from './browser-input'

export class PasswordHelperService {
  private readonly ctx: BrowserUtilActionContext

  constructor(
    ctx: BrowserUtilActionContext,
    private readonly browserInput: BrowserInputService,
  ) {
    this.ctx = ctx
  }

  public async createNewPassword({ type, assign }: ChangePasswordOptions): Promise<string> {
    let newPasswordMail
      = type === 'random' ? randomText(randomInt(assign.from, assign.to)) : assign.password

    if (assign.isUse) {
      newPasswordMail = newPasswordMail + randomText(randomInt(assign.from, assign.to))
    }

    await this.ctx.logUpdate({
      action: 'login_mail',
      key: 'create_new_password',
      mess: 'create_new_password',
    })

    return newPasswordMail
  }

  public async submitNewPassword(
    selectorClick: string,
    optionChangePassword: ChangePasswordOptions,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<string | null> {
    const actions = this.ctx.browserDriver.getActions()
    const page = this.ctx.browserDriver.getPage()
    const selector = await actions.pageActions.getElementExistFromListDisplayed([
      '#iPasswordError',
      '#iRetypePasswordError',
      '#pNewPwdErrorArea',
    ])

    await this.ctx.logUpdate({
      action: 'login_mail',
      key: 'check_input_new_pass',
      mess: `check_input_new_pass|${selector}`,
    })

    switch (selector) {
      case '#iPasswordError': {
        await this.browserInput.checkErrorTextByXpath('//*[@id="iPasswordError"]', callbackFinish)
        return null
      }

      case '#iRetypePasswordError': {
        await this.browserInput.checkErrorTextByXpath(
          '//*[@id="iRetypePasswordError"]',
          callbackFinish,
        )
        return null
      }

      default: {
        const newPasswordMail = await this.createNewPassword(optionChangePassword)

        await this.ctx.logUpdate({
          action: 'login_mail',
          key: 'wait_input_password',
          mess: 'wait_input_password',
        })

        await page.smartActions.smartLocator('#iPassword').clear()
        await page.smartActions.smartLocator('#iPassword').fill(newPasswordMail)

        const selectorRetypePassword = await actions.pageActions.getElementExistFromListDisplayed([
          '#iRetypePassword',
        ])

        if (selectorRetypePassword) {
          await page.smartActions.smartLocator('#iRetypePassword').clear()
          await page.smartActions.smartLocator('#iRetypePassword').fill(newPasswordMail)
        }

        await page.smartActions.smartLocator(selectorClick).click()
        return newPasswordMail
      }
    }
  }
}
