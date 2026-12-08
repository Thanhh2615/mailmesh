import type { Page } from 'playwright-core'
import { delay } from '../../../utils'
import type { ErrorPageHandler, UtilAction } from '../../utils'

export async function handleProofListStep(
  utilActions: UtilAction,
  finishLogin: (result: string, status?: boolean) => void,
): Promise<void> {
  const actions = utilActions.browserDriver.getActions()
  const page = utilActions.browserDriver.getPage()

  const inputField = await actions.pageActions.getElementExistFromListDisplayed([
    '#iProofEmail',
    '[name="iProofEmail"]',
    '#proof-confirmation-email-input',
    '#proof-confirmation',
  ])
  if (inputField) {
    await utilActions.checkInputMail(inputField, utilActions.account.recoveryEmail, finishLogin)
    return
  }

  const emailRadio = await actions.pageActions.getElementExistFromListDisplayed([
    '#iProof0',
    '#iProofList input[type="radio"][value*="Email"]',
    '#iProofList input[type="radio"]',
    'input[name="proof"][value*="Email"]',
    'input[name="proof"]',
  ])
  if (emailRadio) {
    await page.smartActions.smartLocator(emailRadio).click().catch(() => undefined)
    await delay(500)
  }
}

export async function handleSelectProofActionStep(
  utilActions: UtilAction,
  finishLogin: (result: string, status?: boolean) => void,
): Promise<void> {
  const inputField = await utilActions.browserDriver
    .getActions()
    .pageActions.getElementExistFromListDisplayed([
      '#iProofEmail',
      '[name="iProofEmail"]',
      '#proof-confirmation-email-input',
      '#proof-confirmation',
      'input[type="email"]',
    ])
  if (inputField) {
    await utilActions.checkInputMail(inputField, utilActions.account.recoveryEmail, finishLogin)
    return
  }

  await utilActions.submitRecoveryProof(finishLogin)
}

export async function handleCodeEntryOrPhoneSwitchStep(
  utilActions: UtilAction,
  selector: string,
  finishLogin: (result: string, status?: boolean) => void,
): Promise<void> {
  const page = utilActions.browserDriver.getPage()
  const isVerifyPhone = await page
    .getByText('Verify your phone number')
    .first()
    .isVisible({ timeout: 1500 })
    .catch(() => false)

  utilActions.logger.debug('[LoginHmail] Is verify phone screen', { isVerifyPhone })

  if (!isVerifyPhone) {
    await utilActions.fillOtpFromEmail(
      selector,
      utilActions.account.recoveryEmail,
      utilActions.account.recoveryEmailPassword,
      finishLogin,
    )
    return
  }

  await utilActions.logUpdate({
    action: 'login_mail',
    key: 'verify_phone',
    mess: 'verify_phone',
  })

  await page
    .getByText('Other ways to sign in')
    .first()
    .click()
    .then(() => {
      utilActions.logger.debug('[LoginHmail] Clicked "Other ways to sign in"')
    })
    .catch(() => {
      utilActions.logger.debug('[LoginHmail] "Other ways to sign in" not found, skipping')
    })

  await delay(2000)

  await page
    .getByText('Use your password')
    .first()
    .click()
    .then(() => {
      utilActions.logger.debug('[LoginHmail] Clicked "Use your password"')
    })
    .catch(() => {
      utilActions.logger.debug('[LoginHmail] "Use your password" not found, proceeding')
    })

  await delay(5000)
}

export async function handleRecoveryProofInputStep(
  utilActions: UtilAction,
  selector: string,
  finishLogin: (result: string, status?: boolean) => void,
): Promise<void> {
  const actions = utilActions.browserDriver.getActions()
  const smartActions = utilActions.browserDriver.getPage().smartActions

  const skipNode = await actions.pageActions.getElementExistFromListDisplayed(['#iShowSkip'])
  if (skipNode) {
    await smartActions.smartLocator(skipNode).click()
    await delay(1000)
    return
  }

  if (!(await utilActions.checkValidMailRecovery())) {
    finishLogin('no_mail_recovery')
    return
  }

  await utilActions.logUpdate({
    action: 'login_mail',
    key: 'verify_mail_recovery',
    mess: `verify_mail_recovery|${utilActions.account.recoveryEmail}`,
  })

  const domain = utilActions.account.recoveryEmail.split('@')[1] ?? ''
  const safeDomain = domain.replace(/["'[\]]/g, '')
  const xpath = `input[@value="${safeDomain}"][@type="radio"]`
  if (safeDomain && (await actions.pageActions.getElementForXpath({ xpath }))) {
    await actions.mouse.clickForXpath({ xpath, textContent: '' })
    await delay(1000)
    await smartActions.smartLocator('#iNext').click()
    return
  }

  await smartActions.smartLocator(selector).click()
  await delay(1000)
  await smartActions.smartLocator(selector).clear()
  await smartActions.smartLocator(selector).fill(utilActions.account.recoveryEmail)
  await smartActions.smartLocator(selector).press('Enter')
  await delay(1000)
}

export async function isPostLoginUrlReady(
  utilActions: UtilAction,
  activePage: Page | undefined,
): Promise<boolean> {
  const currentUrl = (activePage ?? utilActions.browserDriver.getPage()).url() || ''
  const isTargetDomain
    = (currentUrl.includes('account.microsoft.com') || currentUrl.includes('outlook.live.com'))
      && !currentUrl.includes('error')
      && !currentUrl.includes('ResetPassword')
      && !currentUrl.includes('login.live.com')

  if (!isTargetDomain) {
    return false
  }

  const signInSelectors = [
    '#uhf-c-nav a[id*="c-shellmenu_custom_outline_signin"]',
    'a[data-bi-cn="SignIn"]',
    '[data-task="signin"]',
  ]
  const hasSignInButton = activePage
    ? await activePage.locator(signInSelectors.join(',')).first().isVisible()
    : await utilActions.browserDriver
        .getActions()
        .pageActions.getElementExistFromListDisplayed(signInSelectors)

  if (hasSignInButton) {
    return false
  }

  utilActions.logger.info(`[${utilActions.account.email}] Detected logged in URL: ${currentUrl}`)
  return true
}

export async function handleProfileLoggedInSelector(
  utilActions: UtilAction,
  selector: string,
  finishLogin: (result: string, status?: boolean) => void,
): Promise<void> {
  if (selector !== '#O365_MainLink_Me') {
    await delay(2000)
    finishLogin('login_success', true)
    return
  }

  await delay(10000)
  const dialogButton = await utilActions.browserDriver
    .getActions()
    .pageActions.getElementExistFromListDisplayed(['div[role="dialog"] button[type="button"]'])
  if (dialogButton) {
    await utilActions.browserDriver
      .getPage()
      .smartActions.smartLocator(dialogButton)
      .nth(1)
      .click()
    await delay(5000)
  }
  finishLogin('login_success', true)
}

export async function selectLoginAccountTile(
  utilActions: UtilAction,
  selector: string,
): Promise<void> {
  utilActions.logger.info(`[${utilActions.account.email}] Pick account tile detected: ${selector}`)
  const page = utilActions.browserDriver.getPage()
  const email = (utilActions.account.email || '').toLowerCase()
  const matchingTile = page.locator(selector).filter({ hasText: email }).first()
  const exists = await matchingTile
    .count()
    .then((c) => c > 0)
    .catch(() => false)
  if (exists) {
    await matchingTile.click().catch(() => undefined)
  } else {
    await page.smartActions.smartLocator(selector).first().click().catch(() => undefined)
  }
  await delay(2000)
}

export async function handleDefaultLoginFallback(
  utilActions: UtilAction,
  errorPageHandler: ErrorPageHandler,
  finishLogin: (result: string, status?: boolean) => void,
  resetRetryCount: () => void,
  checkMaxReload: () => void,
): Promise<void> {
  const clickResetSelectors = [
    '[data-task="signin"]',
    '#mectrl_main_trigger',
    '#idA_PWD_SwitchToPassword',
    '#iFinishViewAction',
    '#iLooksGood',
    '#btnAskLater',
    '#iCancel',
    '#iResetSuccessAction',
    '#iLandingViewAction',
    '#iNext',
    '#iCollectProofsViewAlternate',
    '#iReviewProofsViewAction',
    '#iRepeatCompromisedViewAction',
    '#app button',
    '#inner div[data-testid="routeAnimationFluent"] #view button[data-testid="primaryButton"]',
    'form button[data-testid="secondaryButton"]',
    'button[id="landing-page-dialog.close"]',
    'button span[data-automationid="splitbuttonprimary"] #id__0',
  ]
  const fallbackSelectors = [
    '[data-task="signin"]',
    '#mectrl_main_trigger',
    '#idA_PWD_SwitchToPassword',
    '#iFinishViewAction',
    '#iLooksGood',
    '#btnAskLater',
    '#iCancel',
    '#iResetSuccessAction',
    '#iLandingViewAction',
    '#iNext',
    '#iCollectProofsViewAlternate',
    '#iReviewProofsViewAction',
    '#iRepeatCompromisedViewAction',
    '#app button',
    '#iCollectPhoneViewSkip',
    '.refreshPageButton',
    '#inner div[data-testid="routeAnimationFluent"] #view button[data-testid="primaryButton"]',
    'form button[data-testid="secondaryButton"]',
    'div[role="listitem"] div[role="group"]',
    'button[id="landing-page-dialog.close"]',
    'button span[data-automationid="splitbuttonprimary"] #id__0',
  ]
  const actions = utilActions.browserDriver.getActions()
  const matched = await actions.pageActions.getElementExistFromListDisplayed(fallbackSelectors)

  if (matched === 'div[role="listitem"] div[role="group"]') {
    await utilActions.checkOldMailRecovery(utilActions.account.recoveryEmail, finishLogin)
  } else if (matched === '.refreshPageButton') {
    await utilActions.browserDriver.getPage().reload({ waitUntil: 'domcontentloaded' })
    checkMaxReload()
  } else if (matched === '#iCollectPhoneViewSkip') {
    finishLogin('login_success', true)
  } else if (matched && clickResetSelectors.includes(matched)) {
    await actions.mouse.clickForSelector({ selector: matched })
    resetRetryCount()
    await delay(1000)
  }

  const currentUrl = utilActions.browserDriver.getPage().url()
  const resetPasswordSelector
    = '[data-testid="routeAnimationFluent"] a[href*="https://account.live.com/ResetPassword.aspx"]'
  const errorPagePatterns = [
    'https://www.microsoft.com',
    'https://account.live.com/error.aspx?errcode=',
    'chrome-error://chromewebdata/',
    'https://login.live.com/ppsecure',
  ]
  if (errorPagePatterns.some((pattern) => currentUrl.includes(pattern))) {
    const found = await actions.pageActions.getElementExistFromListDisplayed([
      resetPasswordSelector,
    ])
    if (found === resetPasswordSelector) {
      await utilActions.logUpdate({
        action: 'login_mail',
        key: 'reset_password',
        mess: 'reset_password',
      })
      return
    }
  }

  const { handled: errorHandled } = await errorPageHandler.handleErrorUrl({
    errorPageSelectors: [
      '#mectrl_main_trigger [role="presentation"]',
      '#uhf-c-nav a[id*="c-shellmenu_custom_outline_signin"]',
      '#uhf-c-nav a[id*="c-shellmenu_custom_outline_newtab"]',
    ],
    redirectOnSelectorFound: utilActions.endpoints.login,
    redirectOnNoSelector: utilActions.endpoints.outlook,
  })

  if (!errorHandled) {
    const consentHandled = await errorPageHandler.handleConsentPage()
    if (!consentHandled && (await errorPageHandler.checkPageSourceAndReload())) {
      checkMaxReload()
    }
  }
}
