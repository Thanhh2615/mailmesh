import { LoggedService, type Logger } from '../../contracts'
import type { BrowserDriver } from '../../contracts/browser'
import { delay, PAGE_SOURCE_ERROR } from '../../utils'
import { pageUtilScripts } from './script'

const ERROR_URLS = [
  'https://www.microsoft.com',
  'https://account.live.com/error.aspx?errcode=',
  'chrome-error://chromewebdata/',
  'https://login.live.com/ppsecure',
]

const CONSENT_URL = 'https://account.live.com/Consent/Update'

export interface ErrorPageContext {
  browserDriver: BrowserDriver
  logger?: Logger | undefined
}

export interface ErrorUrlConfig {
  extraErrorUrls?: string[] | undefined
  errorPageSelectors: string[]
  redirectOnSelectorFound: string
  redirectOnNoSelector: string
}

export class ErrorPageHandler extends LoggedService {
  private readonly ctx: ErrorPageContext

  constructor(ctx: ErrorPageContext) {
    super(ctx.logger)
    this.ctx = ctx
  }

  private async hasActivePpsecureFlow(): Promise<boolean> {
    const page = this.ctx.browserDriver.getPage()
    const smartEvaluate = page?.smartActions?.smartEvaluate
    if (typeof smartEvaluate?.evaluateWithParams !== 'function') {
      return false
    }
    return Boolean(
      await smartEvaluate
        .evaluateWithParams<boolean>(pageUtilScripts.hasActivePpsecureFlow, [])
        .catch((error) => {
          this.logger.debug('[ErrorPageHandler.hasActivePpsecureFlow] Evaluate failed', {
            message: String(error),
          })
          return false
        }),
    )
  }

  private async isPpsecureFlowActive(): Promise<boolean> {
    const initial = await this.hasActivePpsecureFlow()
    if (initial) {
      return true
    }
    await delay(1500)
    return this.hasActivePpsecureFlow()
  }

  public async handleErrorUrl(
    config: ErrorUrlConfig,
  ): Promise<{ handled: boolean; selector: string | null }> {
    const currentUrl = this.ctx.browserDriver.getPage().url()
    const allErrorUrls = [...ERROR_URLS, ...(config.extraErrorUrls || [])]

    if (!allErrorUrls.some((pattern) => currentUrl.includes(pattern))) {
      return { handled: false, selector: null }
    }

    if (
      currentUrl.includes('https://login.live.com/ppsecure')
      && (await this.isPpsecureFlowActive())
    ) {
      return { handled: false, selector: null }
    }

    const actions = this.ctx.browserDriver.getActions()
    const selector = await actions.pageActions.getElementExistFromListDisplayed(
      config.errorPageSelectors,
    )

    await actions.navigation.needGoto(
      selector ? config.redirectOnSelectorFound : config.redirectOnNoSelector,
    )
    return { handled: true, selector }
  }

  public async handleConsentPage(): Promise<boolean> {
    const currentUrl = this.ctx.browserDriver.getPage().url()

    if (!currentUrl.includes(CONSENT_URL)) {
      return false
    }

    await this.ctx.browserDriver
      .getActions()
      .pageActions.scrollToSelectorVisible([
        '#inner #pageContent form[data-testid="appConsentForm"] div[data-testid="inputContainer"] button',
      ])
    await this.ctx.browserDriver.getPage().smartActions.smartLocator('#iNext').nth(1).click()
    return true
  }

  public async checkPageSourceAndReload(): Promise<boolean> {
    await delay(2000)

    const pageSource = await this.ctx.browserDriver
      .getPage()
      .smartActions.smartEvaluate.evaluateWithParams<string | undefined>(
        pageUtilScripts.getPageSource,
        [],
      )

    if (pageSource && PAGE_SOURCE_ERROR.some((errToken) => pageSource.includes(errToken))) {
      await this.ctx.browserDriver.getPage().reload({ waitUntil: 'domcontentloaded' })
      return true
    }

    return false
  }
}
