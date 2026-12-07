import type { SmartActions, SmartLocator } from '../../../contracts/browser'
import { delay } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import { submitProofEmail } from '../fluent-proof'
import { clickSubmitWithFallback, findVisibleSelectorText } from '../input-util'
import { pageActionScripts, pageUtilScripts } from '../script'

export async function handlePasswordErrorFallback(ctx: BrowserUtilActionContext): Promise<void> {
  const actions = ctx.browserDriver.getActions()
  const page = ctx.browserDriver.getPage()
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
}

export async function submitPasswordAndCheckError(
  ctx: BrowserUtilActionContext,
  selector: string,
  pass: string,
): Promise<void> {
  const actions = ctx.browserDriver.getActions()
  const page = ctx.browserDriver.getPage()

  await ctx.logUpdate({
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
    return
  }

  await ctx.logUpdate({
    action: 'login_mail',
    key: 'wrong_password',
    mess: 'wrong_password',
  })

  const recoveryDomain = ctx.account.recoveryEmail.split('@')[1]
  if (recoveryDomain) {
    await page.smartActions.smartEvaluate.evaluateWithParams(
      pageActionScripts.clickSelectorByInnerText,
      ['[data-testid="viewFooter"] [role="button"]', recoveryDomain],
    )
  }
}

async function matchUsePasswordFooterButton(
  smartActions: SmartActions,
  buttonSelector: string,
): Promise<SmartLocator | undefined> {
  const countButton = await smartActions.smartLocator(buttonSelector).count()
  for (let i = 0; i < countButton; i++) {
    const locator = smartActions.smartLocator(buttonSelector).nth(i)
    const textContent = await locator.textContent()
    if (textContent?.toLowerCase().includes('use your password')) {
      return locator
    }
  }
  return undefined
}

export async function findUsePasswordFooterButton(
  ctx: BrowserUtilActionContext,
  selector: string,
  normalizedEmail: string,
) {
  const page = ctx.browserDriver.getPage()
  const buttonSelector = '#view [data-testid="viewFooter"] span[role="button"]'
  try {
    return await matchUsePasswordFooterButton(page.smartActions, buttonSelector)
  } catch (error) {
    ctx.logger.debug('[BrowserInput.inputOldMailRecovery] Footer button check failed', {
      selector,
      email: normalizedEmail,
      message: String(error),
    })
  }
  return undefined
}

export async function submitOldRecoveryEmailAndCheckError(
  ctx: BrowserUtilActionContext,
  selector: string,
  normalizedEmail: string,
  checkErrorMail: () => Promise<string | undefined>,
  callbackFinish: (result: string, status?: boolean) => void,
): Promise<void> {
  const submitted = await submitProofEmail(ctx, selector, normalizedEmail, [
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

  const existingError = await checkErrorMail()
  if (existingError) {
    callbackFinish(`custom_failed|${existingError}`)
    return
  }

  const fluentError = await findVisibleSelectorText(
    ctx.browserDriver.getPage().smartActions,
    ['.fui-Field__validationMessage', '[role="alert"]'],
    { requireNonEmptyText: true, logger: ctx.logger },
  )
  if (!fluentError?.text) {
    return
  }

  ctx.logger.warn('[BrowserInput.inputOldMailRecovery] Fluent error displayed', {
    selector: fluentError.selector,
    errorMessage: fluentError.text,
  })
  await ctx.logUpdate({
    action: 'add_mail_recovery',
    key: 'error_add_mail',
    mess: `custom_failed|${fluentError.text}`,
  })
  callbackFinish(`custom_failed|${fluentError.text}`)
}

export async function fillPrimaryEmailInput(
  ctx: BrowserUtilActionContext,
  selector: string,
  normalizedMail: string,
): Promise<void> {
  const page = ctx.browserDriver.getPage()
  const locator = page.smartActions.smartLocator(selector)
  await locator.click().catch((error) => {
    ctx.logger.debug('[BrowserInput.checkInputMail] Input click skipped', {
      selector,
      message: String(error),
    })
  })
  await locator.clear().catch((error) => {
    ctx.logger.debug('[BrowserInput.checkInputMail] Input clear skipped', {
      selector,
      message: String(error),
    })
  })
  await locator.fill(normalizedMail)
  await delay(500)

  await clickSubmitWithFallback(ctx.browserDriver, selector, [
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

export async function evaluateInnerTextError(
  ctx: BrowserUtilActionContext,
  selector: string,
): Promise<string | undefined> {
  return ctx.browserDriver
    .getPage()
    .smartActions.smartEvaluate.evaluateWithParams<string | undefined>(
      pageUtilScripts.getInnerText,
      [selector],
    )
}
