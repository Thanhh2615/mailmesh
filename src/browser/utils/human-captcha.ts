import type { Locator } from 'playwright-core'
import { delay } from '../../utils'
import type { BrowserUtilActionContext } from './context'

const IFRAME_SELECTOR = 'iframe[data-testid="humanCaptchaIframe"]'
const MAX_ATTEMPTS = 3
const HOLD_MS = 15000
const WAIT_AFTER_HOLD_MS = 30000

const rand = (min: number, max: number): number => min + Math.random() * (max - min)
const randInt = (min: number, max: number): number => Math.floor(rand(min, max + 1))

export class HumanCaptchaService {
  private readonly ctx: BrowserUtilActionContext

  constructor(ctx: BrowserUtilActionContext) {
    this.ctx = ctx
  }

  public async handle(actionKey: 'login_mail' | 'unlock_mail'): Promise<boolean> {
    const page = this.ctx.browserDriver.getPage()
    const iframe = page.locator(IFRAME_SELECTOR)

    await iframe.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {})
    await delay(rand(1500, 2500))

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const solved = await this.attemptCaptchaSolve(actionKey, iframe, attempt)
      if (solved) {
        return true
      }
    }

    await this.ctx.logUpdate({
      action: actionKey,
      key: 'human_captcha_failed',
      mess: 'human_captcha_failed',
    })
    return false
  }

  private async attemptCaptchaSolve(
    actionKey: 'login_mail' | 'unlock_mail',
    iframe: Locator,
    attempt: number,
  ): Promise<boolean> {
    await this.ctx.logUpdate({
      action: actionKey,
      key: 'human_captcha_attempt',
      mess: `human_captcha_attempt|${attempt}`,
    })

    const box = await iframe.boundingBox().catch(() => null)
    if (!box) {
      this.ctx.logger.warn(`[captcha] attempt ${attempt}: boundingBox null`)
      await delay(2000)
      return false
    }

    // Slight offset inside the hold button to mimic natural pointer landing
    const cx = box.x + box.width / 2 + rand(-3, 3)
    const cy = box.y + box.height / 2 + rand(-3, 3)
    this.ctx.logger.info(
      `[captcha] attempt ${attempt}: target (${cx.toFixed(0)}, ${cy.toFixed(0)}) iframe ${box.width}x${box.height}`,
    )

    await this.pressAndHold(iframe, cx, cy)
    this.ctx.logger.info(
      `[captcha] attempt ${attempt}: waiting ${WAIT_AFTER_HOLD_MS}ms after release`,
    )
    await delay(WAIT_AFTER_HOLD_MS)

    const stillOnCaptcha = await iframe.isVisible().catch(() => false)
    this.ctx.logger.info(`[captcha] attempt ${attempt}: stillOnCaptcha=${stillOnCaptcha}`)

    if (!stillOnCaptcha) {
      await this.ctx.logUpdate({
        action: actionKey,
        key: 'human_captcha_success',
        mess: 'human_captcha_success',
      })
      return true
    }

    await this.ctx.logUpdate({
      action: actionKey,
      key: 'human_captcha_retry',
      mess: `human_captcha_retry|${attempt}`,
    })
    return false
  }

  private async pressAndHold(iframe: Locator, cx: number, cy: number): Promise<void> {
    const page = this.ctx.browserDriver.getPage()

    const startX = cx + rand(-250, -100)
    const startY = cy + rand(-150, 150)
    await page.mouse.move(startX, startY)
    await delay(rand(100, 250))

    await page.mouse.move(cx, cy, { steps: randInt(20, 35) })
    await delay(rand(150, 350))

    await page.mouse.down()
    await delay(rand(50, 120))
    await page.mouse.up()
    await delay(rand(400, 700))

    await page.mouse.move(cx + rand(-1, 1), cy + rand(-1, 1), { steps: 3 })
    await delay(rand(200, 400))

    await page.mouse.down()

    try {
      await this.holdWithJitter(iframe, cx, cy)
    } finally {
      await page.mouse.up().catch(() => {})
    }
  }

  private async holdWithJitter(iframe: Locator, cx: number, cy: number): Promise<void> {
    const page = this.ctx.browserDriver.getPage()
    const holdDuration = HOLD_MS + rand(-2000, 2000)
    const start = Date.now()

    while (Date.now() - start < holdDuration) {
      const jx = cx + rand(-1.5, 1.5)
      const jy = cy + rand(-1.5, 1.5)
      await page.mouse.move(jx, jy)

      const stillVisible = await iframe.isVisible().catch(() => false)
      if (!stillVisible) {
        break
      }

      await delay(rand(150, 400))
    }
  }
}
