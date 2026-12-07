import { TEMP_MAIL_SITES } from '../../../contracts'
import type {
  ActivateTempMailPayload,
  RecoveryMailCheckResult,
} from '../../../contracts/browser'
import { delay } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'

async function activateMailTmAccount(
  ctx: BrowserUtilActionContext,
  mail: string,
  pass: string | undefined,
  isCreateNewMailWithMailTm: boolean,
): Promise<RecoveryMailCheckResult> {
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

export async function activateSiteRecoveryMail(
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

    case TEMP_MAIL_SITES.MAIL_TM:
      return activateMailTmAccount(ctx, mail, pass, isCreateNewMailWithMailTm)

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

    default: {
      if (site && ctx.tempMail.getProvider(site)) {
        return { mail, active: true, site }
      }
      return undefined
    }
  }
}

export async function findOldMailProofSelector(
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

export async function findRecoveryProofInputNode(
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
