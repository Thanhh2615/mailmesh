import type { Logger } from '../../contracts'
import type { BrowserDriver, SmartActions, SmartLocator } from '../../contracts/browser'
import { isFviainboxesKnownDomain, parseEmailParts } from '../../tempmail/fviainboxes'
import { delay } from '../../utils'
import type { BrowserUtilActionContext } from './context'
import { pageActionScripts } from './script'

/**
 * Snapshot existing fviainboxes message IDs right before requesting a new OTP code.
 * Fails open on network errors so proof submission never stalls.
 */
export async function snapshotPreSendFviainboxesIds(
  ctx: BrowserUtilActionContext,
  email: string,
): Promise<void> {
  const parsed = parseEmailParts(email)
  if (!parsed || !isFviainboxesKnownDomain(parsed.domain)) {
    return
  }

  const getListMessages = ctx.tempMail?.fviainboxes?.getListMessages
  if (typeof getListMessages !== 'function') {
    return
  }

  const key = `${parsed.username.toLowerCase()}@${parsed.domain}`
  try {
    const response = await getListMessages.call(ctx.tempMail.fviainboxes, {
      username: parsed.username,
      domain: parsed.domain,
    })
    const ids = new Set(
      (response?.result ?? []).map((msg) => msg?.id).filter((id): id is string => Boolean(id)),
    )
    ctx.preExistingFviainboxesIds ??= new Map<string, Set<string>>()
    ctx.preExistingFviainboxesIds.set(key, ids)
  } catch (error) {
    ctx.logger?.debug?.('[InputUtil.snapshotPreSendFviainboxesIds] Snapshot skipped', {
      email: key,
      message: String(error),
    })
  }
}

export async function pollUntil(
  predicate: () => Promise<boolean>,
  maxWaitMs: number,
  pollIntervalMs: number = 200,
): Promise<boolean> {
  const maxChecks = Math.max(1, Math.ceil(maxWaitMs / pollIntervalMs))
  for (let check = 0; check < maxChecks; check++) {
    if (await predicate()) {
      return true
    }
    if (check < maxChecks - 1) {
      await delay(pollIntervalMs)
    }
  }
  return false
}

export async function getVisibleLocators(
  smartActions: SmartActions,
  selector: string,
  logger?: Pick<Logger, 'debug'>,
): Promise<SmartLocator[]> {
  if (!smartActions?.smartLocator) {
    return []
  }

  const rawLoc = smartActions.smartLocator(selector)
  const count = await rawLoc.count().catch((error) => {
    logger?.debug?.('[InputUtil.getVisibleLocators] count failed', {
      selector,
      message: String(error),
    })
    return 0
  })
  if (count === 0) {
    return []
  }

  const limit = typeof rawLoc.nth === 'function' ? count : 1
  const visibleLocators: SmartLocator[] = []
  for (let i = 0; i < limit; i++) {
    const target
      = typeof rawLoc.nth === 'function'
        ? rawLoc.nth(i)
        : typeof rawLoc.first === 'function'
          ? rawLoc.first()
          : rawLoc
    const visible = await target.isVisible().catch((error) => {
      logger?.debug?.('[InputUtil.getVisibleLocators] isVisible failed', {
        selector,
        index: i,
        message: String(error),
      })
      return false
    })
    if (visible) {
      visibleLocators.push(target)
    }
  }
  return visibleLocators
}

async function readFirstVisibleTextForSelector(
  smartActions: SmartActions,
  selector: string,
  requireNonEmptyText: boolean,
  logger?: Pick<Logger, 'debug'>,
): Promise<{ selector: string; text: string } | undefined> {
  const visibleLocators = await getVisibleLocators(smartActions, selector, logger)
  for (const target of visibleLocators) {
    const text
      = typeof target.textContent === 'function'
        ? (
            await target.textContent().catch((error) => {
              logger?.debug?.('[InputUtil.findVisibleSelectorText] textContent failed', {
                selector,
                message: String(error),
              })
              return ''
            })
          ).trim()
        : ''

    if (!requireNonEmptyText || text) {
      return { selector, text }
    }
  }
  return undefined
}

export async function findVisibleSelectorText(
  smartActions: SmartActions,
  selectors: readonly string[],
  options: { requireNonEmptyText?: boolean | undefined; logger?: Pick<Logger, 'debug'> | undefined } = {},
): Promise<{ selector: string; text: string } | undefined> {
  if (!smartActions?.smartLocator) {
    return undefined
  }

  const { requireNonEmptyText = false, logger } = options

  for (const sel of selectors) {
    const match = await readFirstVisibleTextForSelector(
      smartActions,
      sel,
      requireNonEmptyText,
      logger,
    )
    if (match) {
      return match
    }
  }

  return undefined
}

/**
 * Wait after submitting recovery proof email until the proof input hides,
 * an OTP screen renders, or a validation error appears (handles slow proxies).
 */
export async function waitForProofSubmissionSettle(
  browserDriver: BrowserDriver,
  inputSelector: string,
  maxWaitMs: number = 12000,
  logger?: Pick<Logger, 'debug'>,
): Promise<void> {
  const smartActions = browserDriver.getPage()?.smartActions
  if (!smartActions?.smartLocator) {
    await delay(1000)
    return
  }

  await pollUntil(
    async () => {
      if (!(await findVisibleSelectorText(smartActions, [inputSelector], { logger }))) {
        return true
      }
      if (
        await findVisibleSelectorText(
          smartActions,
          ['input[id="codeEntry-0"]', '#otc-confirmation-input', '#iOttText', '#iVerifyText'],
          { logger },
        )
      ) {
        return true
      }
      return Boolean(
        await findVisibleSelectorText(
          smartActions,
          [
            '[role="alert"]',
            '.fui-Field__validationMessage',
            '#usernameError',
            '#iSigninNameError',
            '#iProofInputError:not(.Hide)',
          ],
          { requireNonEmptyText: true, logger },
        ),
      )
    },
    maxWaitMs,
    250,
  )
}

/**
 * Resolve the email value to fill into an input: full address by default,
 * shortened to local-part only when a visible domain suffix element is attached next to it.
 */
export async function resolveEffectiveEmailValue(
  browserDriver: BrowserDriver,
  selector: string,
  email: string,
): Promise<string> {
  if (!email || !email.includes('@')) {
    return email
  }

  try {
    const hasDomainSuffix = await browserDriver
      .getPage()
      .smartActions.smartEvaluate.evaluateWithParams<boolean>(
        pageActionScripts.hasVisibleDomainSuffix,
        [selector],
      )
      .catch(() => false)

    if (hasDomainSuffix) {
      return email.split('@')[0] ?? email
    }
  } catch {
    // Always fall back safely to full email
  }

  return email
}

export async function clickSubmitWithFallback(
  browserDriver: BrowserDriver,
  inputSelector: string,
  candidateSelectors: string[],
): Promise<void> {
  const page = browserDriver.getPage()
  const selectorClick = await browserDriver
    .getActions()
    .pageActions.getElementExistFromListDisplayed(candidateSelectors)

  if (selectorClick) {
    await page.smartActions
      .smartLocator(selectorClick)
      .click()
      .catch(() => undefined)
    return
  }

  const clicked = await page.smartActions.smartEvaluate
    .evaluateWithParams<boolean>(pageActionScripts.clickButtonByText, [['send code', 'next']])
    .catch(() => false)

  if (!clicked) {
    await page.smartActions
      .smartLocator(inputSelector)
      .press('Enter')
      .catch(() => undefined)
  }
}
