import { TEMP_MAIL_SITES } from '../../contracts'
import type {
  ActivateTempMailPayload,
  CreateRecoveryMailOptions,
  RecoveryMailCheckResult,
} from '../../contracts/browser'
import { delay, isEmpty, randomInt, randomText } from '../../utils'
import type { BrowserUtilActionContext } from './context'
import { submitProofEmail } from './fluent-proof'
import { checkMailTempContainsSite } from './mail-site-detector'
import type { ValidationService } from './validation'

async function activateSiteRecoveryMail(
  ctx: BrowserUtilActionContext,
  site: RecoveryMailCheckResult['site'] | undefined,
  { mail, pass, isCreateNewMailWithMailTm = false }: ActivateTempMailPayload,
): Promise<RecoveryMailCheckResult | undefined> {
  switch (site) {
    case TEMP_MAIL_SITES.INBOXES: {
      const result = await ctx.tempMail.inboxes.activeInbox(mail)
      if (!result.activated) {
        await ctx.logUpdate({
          action: 'util_action',
          key: 'mail_recovery_not_active',
          mess: 'mail_recovery_not_active',
        })
      }
      await delay(5000)
      return { mail, active: result.activated, site: TEMP_MAIL_SITES.INBOXES }
    }

    case TEMP_MAIL_SITES.FVIAINBOXES:
      return { mail, active: true, site: TEMP_MAIL_SITES.FVIAINBOXES }

    case TEMP_MAIL_SITES.MAIL_TM: {
      if (isCreateNewMailWithMailTm && pass && pass !== '') {
        const created = await ctx.tempMail.mailTm.createAccount({ address: mail, password: pass })
        if (!created.address) {
          await ctx.logUpdate({
            action: 'active_mail_recovery',
            key: 'mail_recovery_not_active',
            mess: created.detail ? `custom_failed|${created.detail}` : 'create_mail_tm_failed',
          })
          return { mail, active: false, site: TEMP_MAIL_SITES.MAIL_TM }
        }
      }
      const token = await ctx.tempMail.mailTm.getTokenAccount({ address: mail, password: pass || '' })
      return { mail, active: Boolean(token?.token), site: TEMP_MAIL_SITES.MAIL_TM }
    }

    case TEMP_MAIL_SITES.SMVMAIL:
      return { mail, active: true, site: TEMP_MAIL_SITES.SMVMAIL }

    case TEMP_MAIL_SITES.GUERRILLA:
      return { mail, active: true, site: TEMP_MAIL_SITES.GUERRILLA }

    case TEMP_MAIL_SITES.MOAKT: {
      const [user = '', domain = ''] = mail.split('@')
      await ctx.tempMail.moakt.createInbox(user, domain)
      return { mail, active: true, site: TEMP_MAIL_SITES.MOAKT }
    }

    case TEMP_MAIL_SITES.EMAILFAKE: {
      const [user = '', domain = ''] = mail.split('@')
      await ctx.tempMail.emailFake.createInbox(user, domain)
      return { mail, active: true, site: TEMP_MAIL_SITES.EMAILFAKE }
    }

    default:
      return site && ctx.tempMail.getProvider(site) ? { mail, active: true, site } : undefined
  }
}

async function findOldMailProofSelector(
  ctx: BrowserUtilActionContext,
  domain: string,
): Promise<string | undefined> {
  const pageActions = ctx.browserDriver.getActions().pageActions
  if (domain) {
    const byDomain = await pageActions.getElementExistFromListDisplayed([
      `div[id="pageContent"] div[role="listitem"] div[aria-label*="${domain}"]`,
      `div[role="listitem"] div[role="group"][aria-label*="${domain}"]`,
      `#iSelectProof div[role="radiogroup"] input[value*="${domain}"]`,
      `div[role="listitem"] div[role="group"]:has-text("${domain}")`,
    ])
    if (byDomain) {
      return byDomain
    }
  }

  return pageActions.getElementExistFromListDisplayed([
    'div[role="listitem"] div[role="group"]:has-text("Email")',
    'div[role="listitem"] div[role="group"]',
    '#pageContent [role="listitem"]',
  ])
}

async function findRecoveryProofInputNode(
  ctx: BrowserUtilActionContext,
  domain: string,
): Promise<string | undefined> {
  const pageActions = ctx.browserDriver.getActions().pageActions
  const page = ctx.browserDriver.getPage()

  const initialNode = await pageActions.getElementExistFromListDisplayed([
    '#iProofEmail',
    '[name="iProofEmail"]',
    '#proof-confirmation-email-input',
    '#proof-confirmation',
    'input[name="proofPickerEmail"]',
    'input[name="proofConfirmation"]',
    'input[name="ProofConfirmation"]',
    'input[id*="proof-confirmation"]',
    '#iProofEmailEntry input',
  ])
  if (initialNode) {
    return initialNode
  }

  const radioSelectors = [
    domain ? `#iProofList input[type="radio"][value*="${domain}"]` : '',
    domain ? `div[role="listitem"]:has-text("${domain}")` : '',
    '#iProof0',
    '#iProofList input[type="radio"][value*="Email"]',
    '#iProofList input[type="radio"]',
    'input[name="proof"][value*="Email"]',
    'input[name="proof"]',
    'div[role="listitem"]:has-text("Email")',
    '#iProofList label',
  ].filter(Boolean)

  const radioSelector = await pageActions.getElementExistFromListDisplayed(radioSelectors)
  if (radioSelector) {
    await page.smartActions
      .smartLocator(radioSelector)
      .click()
      .catch(() => undefined)
    await delay(1000)
  }

  return pageActions.getElementExistFromListDisplayed([
    '#iProofEmail',
    '[name="iProofEmail"]',
    '#proof-confirmation-email-input',
    '#proof-confirmation',
    'input[name="proofPickerEmail"]',
    'input[name="proofConfirmation"]',
    'input[name="ProofConfirmation"]',
    'input[id*="proof-confirmation"]',
    '#iProofEmailEntry input',
    'input[type="email"]',
  ])
}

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
      let data: RecoveryMailCheckResult | undefined
      try {
        data = await activateSiteRecoveryMail(this.ctx, detected?.site, payload)
      } catch (error) {
        this.ctx.logger.warn('[RecoveryHelper.activateMailRecovery] Attempt failed', {
          mail: payload.mail,
          site: detected?.site,
          message: String(error),
        })
      }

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

    return await this.ctx.browserDriver
      .getPage()
      .smartActions.smartLocator(selector)
      .click()
      .then(() => true)
      .catch(() => false)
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
