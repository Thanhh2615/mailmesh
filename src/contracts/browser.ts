/**
 * Playwright-coupled browser driver contracts.
 * Exported exclusively through `mailmesh/browser` so root, tempmail, and http
 * entrypoints stay free of playwright-core type imports.
 */

import type { Browser, ElementHandle, Frame, Page } from 'playwright-core'
import type { TempMail } from '../tempmail'
import type { BrowserAccountData } from './credentials'
import type { MailEndpoints } from './endpoints'
import type { Logger } from './logger'
import type {
  BrowserLoginOptions,
  BrowserRefreshTokenResponse,
  BrowserTokenPayload,
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
  ReadOtpCodePayload,
} from './options'
import type { PhoneVerifier } from './phone'
import type { ProgressCallback } from './progress'
import type { MailProviderType } from './provider-types'
import type {
  BrowserAddRecoveryResult,
  BrowserChangePasswordResult,
  BrowserGetTokenResult,
  BrowserLoginResult,
  BrowserRemoveAllResult,
  BrowserRemoveRecoveryResult,
  BrowserUnlockResult,
} from './results'
import type { TempMailOptions } from './tempmail'

export * from './index'

export interface SmartLocatorFilterOptions {
  hasText?: string | RegExp | undefined
  hasNotText?: string | RegExp | undefined
  has?: string | undefined
  fn?: ((element: Element | ElementHandle) => Promise<boolean>) | undefined
}

export interface SmartLocator {
  first: () => SmartLocator
  last: () => SmartLocator
  nth: (index: number) => SmartLocator
  filter: (options: SmartLocatorFilterOptions) => SmartLocator
  locator: (selector: string) => SmartLocator
  and: (otherLocator: SmartLocator) => SmartLocator
  or: (otherLocator: SmartLocator) => SmartLocator
  frameLocator: (iframeSelector: string) => SmartLocator
  contentFrame: () => Promise<Frame | null>
  click: (options?: Record<string, unknown>) => Promise<void>
  dblclick: (options?: Record<string, unknown>) => Promise<void>
  fill: (value: string, options?: Record<string, unknown>) => Promise<void>
  check: (options?: Record<string, unknown>) => Promise<void>
  uncheck: (options?: Record<string, unknown>) => Promise<void>
  hover: (options?: Record<string, unknown>) => Promise<void>
  press: (key: string, options?: Record<string, unknown>) => Promise<void>
  pressSequentially: (text: string, options?: Record<string, unknown>) => Promise<void>
  selectOption: (values: string | string[], options?: Record<string, unknown>) => Promise<void>
  focus: (options?: Record<string, unknown>) => Promise<void>
  blur: () => Promise<void>
  clear: (options?: Record<string, unknown>) => Promise<void>
  textContent: (options?: Record<string, unknown>) => Promise<string>
  innerText: (options?: Record<string, unknown>) => Promise<string>
  innerHTML: (options?: Record<string, unknown>) => Promise<string>
  getAttribute: (name: string, options?: Record<string, unknown>) => Promise<string | null>
  inputValue: (options?: Record<string, unknown>) => Promise<string>
  isVisible: () => Promise<boolean>
  isEnabled: () => Promise<boolean>
  isChecked: () => Promise<boolean>
  isEditable: () => Promise<boolean>
  isDisabled: (options?: Record<string, unknown>) => Promise<boolean>
  isHidden: (options?: Record<string, unknown>) => Promise<boolean>
  count: () => Promise<number>
  all: (options?: { timeout?: number | undefined }) => Promise<SmartLocator[]>
  allInnerTexts: () => Promise<string[]>
  allTextContents: () => Promise<string[]>
  waitFor: (options?: {
    state?: 'attached' | 'detached' | 'visible' | 'hidden' | undefined
    timeout?: number | undefined
  }) => Promise<void>
}

export interface SmartEvaluate {
  evaluate?: <T = unknown>(fn: string) => Promise<T>
  evaluateWithParams: <T = unknown, U extends unknown[] = unknown[]>(
    fn: string,
    params: U,
  ) => Promise<T>
  evaluateElement?: <T = unknown>(element: ElementHandle, fnBody: string) => Promise<T>
  evaluateElementWithParams?: <T = unknown, U extends unknown[] = unknown[]>(
    element: ElementHandle,
    fnBody: string,
    params: U,
  ) => Promise<T>
}

export interface SmartActions {
  smartLocator: (selector: string) => SmartLocator
  getByRole: (role: string, options?: Record<string, unknown>) => SmartLocator
  getByLabel: (text: string | RegExp, options?: Record<string, unknown>) => SmartLocator
  getByText: (text: string | RegExp, options?: Record<string, unknown>) => SmartLocator
  getByPlaceholder: (text: string | RegExp, options?: Record<string, unknown>) => SmartLocator
  smartEvaluate: SmartEvaluate
  dispose?: () => void
}

export interface SelectorQuery {
  selector: string
  index?: number | undefined
  timeOutScroll?: number | undefined
  scroll?: boolean | undefined
  customCheck?:
    | {
        display?: string | undefined
        visibility?: string | undefined
        offsetParent?: string | undefined
        mode?: 1 | 2 | undefined
      }
    | undefined
}

export interface XpathQueryOptions {
  textContent?: string | undefined
  xpath: string
  conditions?: string[] | undefined
  scroll?: boolean | undefined
  controllerRace?: AbortController | undefined
  timeoutCheckSelector?: number | undefined
  state?: 'attached' | 'visible' | 'hidden' | 'detached' | undefined
  timeOutScroll?: number | undefined
  throwOnError?: boolean | undefined
}

export interface ElementMatchResult<T> {
  is_show: boolean
  element: T | null
  selector?: string | null | undefined
  xpath?: string | null | undefined
}

export interface WaitSelectorOptions {
  state?: 'attached' | 'detached' | 'visible' | 'hidden' | undefined
  timeout?: number | undefined
  strict?: boolean | undefined
}

export interface WaitRetryOptions {
  is_use: boolean
  count: number
  delay: number
}

export interface BrowserPageActions {
  getElementExistFromListDisplayed: (selectors: string[], waitTime?: number) => Promise<string>
  getAllElementsBySelector: (
    options: Omit<SelectorQuery, 'index' | 'scroll' | 'timeOutScroll'>,
  ) => Promise<ElementHandle<SVGElement | HTMLElement>[] | null>
  waitForSelector: (
    selector: string,
    options?: WaitSelectorOptions,
    retryOptions?: WaitRetryOptions,
  ) => Promise<ElementHandle<SVGElement | HTMLElement> | null>
  getElementForXpath: (
    options: XpathQueryOptions,
  ) => Promise<ElementMatchResult<ElementHandle<SVGElement | HTMLElement>>>
  scrollToSelectorVisible: (selectors: string[], deltaY?: number, time?: number) => Promise<void>
}

export interface NavigationGoToOptions {
  timeout?: number | undefined
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit' | undefined
  referer?: string | undefined
  retry?:
    | {
        is_use: boolean
        count: number
        delay: number
      }
    | undefined
}

export interface BrowserNavigationActions {
  needGoto: (url: string, options?: NavigationGoToOptions) => Promise<boolean>
}

export interface BrowserMouseActions {
  clickForSelector: (options: SelectorQuery) => Promise<boolean>
  clickForXpath: (
    options: XpathQueryOptions,
  ) => Promise<ElementHandle<SVGElement | HTMLElement> | null>
  down: () => Promise<void>
  move: (x: number, y: number, options?: { steps?: number | undefined }) => Promise<void>
  up: () => Promise<void>
}

export interface BrowserActions {
  pageActions: BrowserPageActions
  navigation: BrowserNavigationActions
  mouse: BrowserMouseActions
}

export type BrowserPage = Page & {
  smartActions: SmartActions
  dispose?: () => void
}

export interface BrowserDriver {
  start: () => Promise<boolean>
  stop: (force?: boolean) => Promise<void>
  getBrowser: () => Browser
  getPage: () => BrowserPage
  getActions: () => BrowserActions
  getPort: () => number
}

export interface BrowserDriverConfig {
  browserDriver: BrowserDriver
  phoneVerifier?: PhoneVerifier | undefined
  logUpdate?: ProgressCallback | undefined
  logger?: Logger | undefined
  tempMailOptions?: TempMailOptions | undefined
  endpoints?: MailEndpoints | undefined
  locale?: string | undefined
  removeButtonLabels?: readonly string[] | undefined
  timezoneOffsetHours?: number | undefined
}

export interface BrowserMailConfig {
  type: MailProviderType
  data: BrowserAccountData
  config: BrowserDriverConfig
}

export interface BrowserUtilSummary {
  otpPreviewReached: boolean
  uidTarget: string | undefined
  readonly account: BrowserAccountData
  setUidTarget: (uidTarget: string) => void
  readCodeHotMail: (payload: ReadOtpCodePayload) => Promise<string | undefined>
  getTokenHotMail: (page?: Page) => Promise<BrowserTokenPayload | undefined>
  refreshTokenHotMail: () => Promise<BrowserRefreshTokenResponse | undefined>
}

export interface BrowserMailProviderContract {
  readonly login: {
    start: (
      optionChangePassword: ChangePasswordOptions,
      optionLogin: BrowserLoginOptions,
    ) => Promise<BrowserLoginResult>
  }
  readonly changePasswordMail: {
    start: (
      optionChangePassword: ChangePasswordOptions,
      optionMailRecovery: CreateRecoveryMailOptions,
      optionLogin: BrowserLoginOptions,
    ) => Promise<BrowserChangePasswordResult>
  }
  readonly addMailRecovery: {
    start: (
      optionChangePassword: ChangePasswordOptions,
      optionMailRecovery: CreateRecoveryMailOptions,
      optionLogin: BrowserLoginOptions,
    ) => Promise<BrowserAddRecoveryResult>
  }
  readonly removeAllMail: {
    start: (optionLogin: BrowserLoginOptions) => Promise<BrowserRemoveAllResult>
  }
  readonly unlockHmail: {
    start: (
      optionChangePassword: ChangePasswordOptions,
      optionLogin: BrowserLoginOptions,
    ) => Promise<BrowserUnlockResult>
  }
  readonly removeRecoveryMail: {
    start: (
      optionChangePassword: ChangePasswordOptions,
      optionMailRecovery: CreateRecoveryMailOptions,
      optionLogin: BrowserLoginOptions,
    ) => Promise<BrowserRemoveRecoveryResult>
  }
  readonly getTokenMail: {
    start: (option: BrowserLoginOptions) => Promise<BrowserGetTokenResult>
  }
  readonly util: BrowserUtilSummary
  readonly mailTemp: TempMail
}

export interface BrowserMailProviderFactory {
  create: (config: BrowserMailConfig) => BrowserMailProviderContract
}
