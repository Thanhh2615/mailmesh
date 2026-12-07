import type { Page } from 'playwright-core'
import { delay } from '../../../utils'
import type { ErrorPageHandler, UtilAction } from '../../utils'

const SIGN_IN_SELECTORS = [
  '#uhf-c-nav a[id*="c-shellmenu_custom_outline_signin"]',
  'a[data-bi-cn="SignIn"]',
  '[data-task="signin"]',
]

const FALLBACK_SELECTORS = [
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

const CLICK_RESET_SELECTORS = new Set([
  'form button[data-testid="secondaryButton"]',
  'button span[data-automationid="splitbuttonprimary"] #id__0',
  'button[id="landing-page-dialog.close"]',
  '#inner div[data-testid="routeAnimationFluent"] #view button[data-testid="primaryButton"]',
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
])

const ERROR_PAGE_PATTERNS = [
  'https://www.microsoft.com',
  'https://account.live.com/error.aspx?errcode=',
  'chrome-error://chromewebdata/',
  'https://login.live.com/ppsecure',
]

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

  const hasSignInButton = activePage
    ? await activePage.locator(SIGN_IN_SELECTORS.join(',')).first().isVisible()
    : await utilActions.browserDriver
        .getActions()
        .pageActions.getElementExistFromListDisplayed(SIGN_IN_SELECTORS)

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
  const actions = utilActions.browserDriver.getActions()
  const matched = await actions.pageActions.getElementExistFromListDisplayed(FALLBACK_SELECTORS)

  if (matched === 'div[role="listitem"] div[role="group"]') {
    await utilActions.checkOldMailRecovery(utilActions.account.recoveryEmail, finishLogin)
  } else if (matched === '.refreshPageButton') {
    await utilActions.browserDriver.getPage().reload({ waitUntil: 'domcontentloaded' })
    checkMaxReload()
  } else if (matched === '#iCollectPhoneViewSkip') {
    finishLogin('login_success', true)
  } else if (matched && CLICK_RESET_SELECTORS.has(matched)) {
    await actions.mouse.clickForSelector({ selector: matched })
    resetRetryCount()
    await delay(1000)
  }

  const currentUrl = utilActions.browserDriver.getPage().url()
  const resetPasswordSelector
    = '[data-testid="routeAnimationFluent"] a[href*="https://account.live.com/ResetPassword.aspx"]'
  if (ERROR_PAGE_PATTERNS.some((pattern) => currentUrl.includes(pattern))) {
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
