import type {
  ActivateTempMailPayload,
  CreateRecoveryMailOptions,
  RecoveryMailCheckResult,
} from '../../../contracts/browser'
import { delay, isEmpty, randomInt, randomText } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import { submitProofEmail } from '../fluent-proof'
import { checkMailTempContainsSite } from '../mail-site-detector'
import type { ValidationService } from '../validation'
import {
  activateSiteRecoveryMail,
  findOldMailProofSelector,
  findRecoveryProofInputNode,
} from './proof-matching'

export class RecoveryHelperService {
  private readonly ctx: BrowserUtilActionContext

  constructor(
    ctx: BrowserUtilActionContext,
    private readonly validation: ValidationService,
  ) {
    this.ctx = ctx
  }

  public async createMailRecovery(
    option: CreateRecoveryMailOptions,
  ): Promise<RecoveryMailCheckResult | undefined> {
    if (!(await this.validation.checkValidMail())) {
      return undefined
    }

    const [username] = this.ctx.account.email.split('@') || []
    if (!username) {
      return undefined
    }

    let mailRecovery = username
    if (option.addCharacter) {
      const characterSuffix
        = option.addCharacterType === 'random'
          ? randomText(randomInt(option.random.from, option.random.to))
          : option.keyword
      mailRecovery += characterSuffix
    }

    mailRecovery = `${mailRecovery}@${option.domain}`

    await this.ctx.logUpdate({
      action: 'add_mail_recovery',
      key: 'create_mail_recovery',
      mess: `create_mail_recovery|${mailRecovery}`,
    })

    const result = await checkMailTempContainsSite(this.ctx, {
      mail: mailRecovery,
      maxRetries: option.maxRetries,
    })
    if (!result?.site) {
      return undefined
    }

    return await this.activateMailRecovery({
      mail: mailRecovery,
      pass: option.passMailTemp,
      isCreateNewMailWithMailTm: true,
      maxRetries: option.maxRetries,
    })
  }

  public async activateMailRecovery(
    payload: ActivateTempMailPayload,
  ): Promise<RecoveryMailCheckResult | undefined> {
    const { mail } = payload
    if (isEmpty(mail)) {
      await this.ctx.logUpdate({
        action: 'active_mail_recovery',
        key: 'no_mail_active',
        mess: 'no_mail_active',
      })
      return undefined
    }

    await this.ctx.logUpdate({
      action: 'active_mail_recovery',
      key: 'active_mail_recovery',
      mess: `active_mail_recovery|${mail}`,
    })

    let maxRetries = payload.maxRetries ?? 3
    const detected = await checkMailTempContainsSite(this.ctx, { mail, maxRetries })

    while (maxRetries-- > 0) {
      const data = await this.attemptActivation(detected?.site, payload)
      if (data?.active) {
        await this.ctx.logUpdate({
          action: 'active_mail_recovery',
          key: 'active_mail_recovery_success',
          mess: `active_mail_recovery_success|${mail}|${data.site}`,
        })
        return data
      }

      await delay(randomInt(5000, 15000))
      await this.ctx.logUpdate({
        action: 'active_mail_recovery',
        key: 'retry_active_mail_recovery',
        mess: `retry_active_mail_recovery|${mail}|${data?.site}`,
      })
    }

    await this.ctx.logUpdate({
      action: 'active_mail_recovery',
      key: 'active_mail_recovery_failed',
      mess: `active_mail_recovery_failed|${mail}`,
    })

    return undefined
  }

  private async attemptActivation(
    site: RecoveryMailCheckResult['site'] | undefined,
    payload: ActivateTempMailPayload,
  ): Promise<RecoveryMailCheckResult | undefined> {
    try {
      return await activateSiteRecoveryMail(this.ctx, site, payload)
    } catch (error) {
      this.ctx.logger.warn('[RecoveryHelper.activateMailRecovery] Attempt failed', {
        mail: payload.mail,
        site,
        message: String(error),
      })
      return undefined
    }
  }

  public async checkOldMailRecovery(
    email: string,
    callbackFinish?: (result: string, status?: boolean) => void,
  ): Promise<boolean> {
    if (isEmpty(email)) {
      callbackFinish?.('no_mail_check')
      await this.ctx.logUpdate({
        action: 'check_old_mail_recovery',
        key: 'no_mail_check',
        mess: 'no_mail_check',
      })
      return false
    }

    await this.ctx.logUpdate({
      action: 'check_old_mail_recovery',
      key: 'wait_check_old_mail_recovery',
      mess: `wait_check_old_mail_recovery|${email}`,
    })

    const domain = email && email.includes('@') ? (email.split('@')[1] ?? '') : ''
    const selector = await findOldMailProofSelector(this.ctx, domain)

    if (!selector) {
      return this.clickFooterFallbackProof(email, callbackFinish)
    }

    return await this.ctx.browserDriver
      .getPage()
      .smartActions.smartLocator(selector)
      .click()
      .then(() => true)
      .catch(() => false)
  }

  private async clickFooterFallbackProof(
    email: string,
    callbackFinish?: (result: string, status?: boolean) => void,
  ): Promise<boolean> {
    const clicked = await this.ctx.browserDriver
      .getPage()
      .smartActions.smartLocator('[data-testid="viewFooter"] span[role="button"]')
      .nth(1)
      .click()
      .then(() => true)
      .catch(() => false)

    if (!clicked) {
      callbackFinish?.('verify_old_mail_recovery')
      await this.ctx.logUpdate({
        action: 'add_mail_recovery',
        key: 'verify_old_mail_recovery',
        mess: 'verify_old_mail_recovery',
      })
      return false
    }

    await this.ctx.logUpdate({
      action: 'check_old_mail_recovery',
      key: 'check_old_mail_recovery_success',
      mess: `check_old_mail_recovery_success|${email}`,
    })
    return true
  }

  public async submitRecoveryProof(
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    const normalizedMail = (this.ctx.account.recoveryEmail || this.ctx.account.email || '')
      .trim()
      .toLowerCase()
    if (isEmpty(normalizedMail)) {
      callbackFinish('no_mail_recovery')
      return
    }

    const domain = normalizedMail.includes('@') ? (normalizedMail.split('@')[1] ?? '') : ''
    const node = await findRecoveryProofInputNode(this.ctx, domain)
    if (!node) {
      this.ctx.logger.warn('[submitRecoveryProof] Input node not found, waiting for next loop')
      return
    }

    if (!(await submitProofEmail(this.ctx, node, normalizedMail))) {
      return
    }

    const nodeError = await this.ctx.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed([
        '#iProofInputError:not(.Hide)',
        'div[aria-live="assertive"] div[id*="proofInput"]:not(.Hide)',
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

    callbackFinish('mail_recovery_not_match')
    await this.ctx.logUpdate({
      action: 'login_mail',
      key: 'error_mail_recovery',
      mess: `error_mail_recovery|${errorText}`,
    })
  }

  public async checkOldPhoneRecovery(
    phone: string,
    callbackFinish?: (result: string, status?: boolean) => void,
  ): Promise<boolean> {
    if (isEmpty(phone)) {
      callbackFinish?.('no_phone_check')
      await this.ctx.logUpdate({
        action: 'check_old_phone_recovery',
        key: 'no_phone_check',
        mess: 'no_phone_check',
      })
      return false
    }

    const selector = await this.ctx.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed([
        '#iSelectProof div[role="radiogroup"] input[value*="SMS"]',
      ])
    if (!selector) {
      callbackFinish?.('verify_old_phone_recovery')
      await this.ctx.logUpdate({
        action: 'check_old_phone',
        key: 'verify_old_phone_recovery',
        mess: 'verify_old_phone_recovery',
      })
      return false
    }

    await this.ctx.browserDriver.getPage().smartActions.smartLocator(selector).click()
    await delay(1000)
    return true
  }
}
