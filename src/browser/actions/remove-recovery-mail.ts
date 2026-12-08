import type { Page } from 'playwright-core'
import type {
  BrowserLoginOptions,
  BrowserRemoveRecoveryResult,
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
} from '../../contracts/browser'
import { delay } from '../../utils'
import { defaultResultRemoveMailRecovery } from '../../utils/data'
import { BrowserBaseAction, SELECTOR_REMOVE_MAIL_RECOVERY, type UtilAction } from '../utils'
import type { AddMailRecovery } from './add-mail-recovery'

export interface EvaluateProofsParams {
  newMailLower: string
  oldMailLower: string
}

export interface EvaluateProofsResult {
  success: boolean
  reason?: string | undefined
  deletedList?: string[] | undefined
  errorList?: string[] | undefined
  totalRemaining?: number | undefined
  totalProofs?: number | undefined
}

export interface RemoveButtonSelectors {
  buttonSelector: string
  dialogConfirmSelector: string
}

function escapeHasTextLiteral(label: string): string {
  return label.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * Build Playwright remove-proof button & confirmation dialog selectors from configured labels,
 * safely escaping quotes and backslashes while always preserving confirm IDs.
 */
export function buildRemoveButtonSelectors(
  removeButtonLabels: readonly string[] = ['Remove'],
): RemoveButtonSelectors {
  const cleaned = removeButtonLabels.map((label) => label.trim()).filter(Boolean)
  const labels = cleaned.length > 0 ? cleaned : ['Remove']
  const escaped = labels.map(escapeHasTextLiteral)

  const buttonSelector = escaped.map((label) => `button:has-text("${label}")`).join(', ')
  const dialogButtons = escaped
    .map((label) => `div[role="dialog"] button:has-text("${label}")`)
    .join(', ')

  return {
    buttonSelector,
    dialogConfirmSelector: `${dialogButtons}, button[id*="confirm"], #iBtn_action`,
  }
}

export class RemoveRecoveryMail extends BrowserBaseAction {
  private readonly utilActions: UtilAction
  private resultRemoveMail: BrowserRemoveRecoveryResult = { ...defaultResultRemoveMailRecovery }
  private readonly addMailRecovery: AddMailRecovery

  constructor(utilActions: UtilAction, addMailRecovery: AddMailRecovery) {
    super(utilActions.logger)
    this.utilActions = utilActions
    this.addMailRecovery = addMailRecovery
  }

  public async start(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    optionLogin: BrowserLoginOptions,
  ): Promise<BrowserRemoveRecoveryResult> {
    try {
      this.shouldContinueLoop = true
      this.retryCount = 0
      this.resultRemoveMail = { ...defaultResultRemoveMailRecovery }

      if (!(await this.utilActions.checkValidMail())) {
        this.finishRemoveMail('invalid_mail')
        return this.resultRemoveMail
      }

      await this.utilActions.logUpdate({
        action: 'login_mail',
        key: 'start_remove_mail_recovery',
        mess: 'start_remove_mail_recovery',
      })

      const page = this.utilActions.browserDriver.getPage()
      if (!page.url().toLowerCase().includes('/proofs/manage')) {
        await this.utilActions.browserDriver
          .getActions()
          .navigation.needGoto(this.utilActions.endpoints.removeMailRecovery)
      }

      await this.actionRemoveMail(optionChangePassword, optionMailRecovery, optionLogin)
    } catch (error) {
      this.logger.error('[RemoveRecoveryMail.start] Failed', {
        email: this.utilActions.account.email,
        message: error instanceof Error ? error.message : String(error),
      })
    }

    return this.resultRemoveMail
  }

  private finishRemoveMail(result: string, status: boolean = false): void {
    this.shouldContinueLoop = false
    this.resultRemoveMail.status = status
    this.resultRemoveMail.message = result
  }

  private async deleteProofsViaApi(
    page: Page,
    newMailLower: string,
    oldMailLower: string,
  ): Promise<boolean> {
    try {
      const apiResult = await page.evaluate(
        async (params: EvaluateProofsParams): Promise<EvaluateProofsResult> => {
          const { newMailLower: newMail, oldMailLower: oldMail } = params
          const html = document.documentElement.innerHTML

          const canaryMatch = html.match(/"apiCanary":"((?:[^"\\]|\\.)+)"/)
          const tcxtMatch = html.match(/"tcxt":"((?:[^"\\]|\\.)+)"/)
          const uaidMatch = html.match(/"uaid":"([0-9a-f]{32})"/i)
          const deleteApiIdMatch = html.match(/"deleteProof"\s*:\s*\{[^}]*?"apiId"\s*:\s*(\d+)/)
          const hpgidMatch = html.match(/"hpgid":\s*(\d+)/)
          const scidMatch = html.match(/"scid":\s*(\d+)/)
          const uiflvrMatch = html.match(/"uiflvr":\s*(\d+)/)
          const emailProofsMatch = html.match(/"emailProofs":(\[(?:\{[^[\]]*\})*\])/)

          if (!canaryMatch?.[1] || !emailProofsMatch?.[1]) {
            return { success: false, reason: 'server_data_not_found' }
          }

          const decodeJsonU = (s: string): string =>
            s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) =>
              String.fromCharCode(Number.parseInt(h, 16)),
            )

          const canary = decodeJsonU(canaryMatch[1])
          const tcxt = tcxtMatch?.[1] ? decodeJsonU(tcxtMatch[1]) : ''
          const uaid = uaidMatch?.[1] ?? ''
          const deleteProofApiId = deleteApiIdMatch?.[1] ?? '201035'
          const hpgid = hpgidMatch?.[1] ?? '201030'
          const scid = scidMatch?.[1] ?? '100109'
          const uiflvr = uiflvrMatch?.[1] ?? '1001'

          let proofs: Array<{ proofId: string; proofType: string; displayProofId: string }> = []
          try {
            proofs = JSON.parse(emailProofsMatch[1]) as Array<{
              proofId: string
              proofType: string
              displayProofId: string
            }>
          } catch {
            return { success: false, reason: 'parse_proofs_failed' }
          }

          if (!Array.isArray(proofs) || proofs.length <= 1) {
            return {
              success: true,
              reason: 'no_redundant_proofs',
              totalProofs: proofs?.length ?? 0,
            }
          }

          const proofsToDelete = proofs.filter((p) => {
            const disp = (p.displayProofId || '').trim().toLowerCase()
            if (newMail) {
              return disp !== newMail
            }
            return oldMail ? disp === oldMail : false
          })

          if (proofsToDelete.length === 0) {
            return {
              success: true,
              reason: 'no_matching_proofs_to_delete',
              totalProofs: proofs.length,
            }
          }

          if (proofs.length - proofsToDelete.length < 1) {
            return { success: false, reason: 'safety_guard_prevent_delete_all' }
          }

          const deletedList: string[] = []
          const errorList: string[] = []

          for (const target of proofsToDelete) {
            try {
              const res = await fetch('https://account.live.com/API/Proofs/DeleteProof', {
                method: 'POST',
                headers: {
                  Accept: 'application/json',
                  'Content-Type': 'application/json; charset=utf-8',
                  canary,
                  hpgact: deleteProofApiId,
                  hpgid,
                  scid,
                  uiflvr,
                  tcxt,
                  uaid,
                  'client-request-id': uaid,
                  'x-ms-correlation-id': uaid,
                  'x-ms-apiVersion': '3',
                  'x-ms-apiTransport': 'fetch',
                },
                body: JSON.stringify({
                  proofId: target.proofId,
                  proofType: target.proofType,
                  displayProofId: target.displayProofId,
                }),
              })

              const resText = await res.text()
              let resJson: { error?: { code?: string; message?: string } } | null = null
              try {
                resJson = JSON.parse(resText) as { error?: { code?: string; message?: string } }
              } catch {
                // Ignore non-JSON error text
              }

              if (res.ok && (!resJson || !resJson.error)) {
                deletedList.push(target.displayProofId)
              } else {
                errorList.push(
                  `${target.displayProofId}: ${resJson?.error?.code || res.status} - ${resJson?.error?.message || resText}`,
                )
              }
            } catch (err) {
              errorList.push(
                `${target.displayProofId}: ${err instanceof Error ? err.message : String(err)}`,
              )
            }
          }

          return {
            success: deletedList.length > 0 || proofs.length <= 1,
            deletedList,
            errorList,
            totalRemaining: proofs.length - deletedList.length,
          }
        },
        { newMailLower, oldMailLower },
      )

      this.logger.info(`[${this.utilActions.account.email}] Delete proofs evaluate result`, apiResult)
      if (!apiResult.success) {
        return false
      }

      if (apiResult.deletedList && apiResult.deletedList.length > 0) {
        await this.utilActions.logUpdate({
          action: 'delete_recovery_mail',
          key: 'delete_recovery_mail_success',
          mess: `Removed old recovery email successfully: ${apiResult.deletedList.join(', ')}`,
        })
        await delay(1000)
        await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {})
      }
      this.finishRemoveMail('delete_recovery_mail_success', true)
      return true
    } catch (err) {
      this.logger.warn(
        `[${this.utilActions.account.email}] API delete proofs in browser failed, falling back to UI`,
        { error: String(err) },
      )
      return false
    }
  }

  private async deleteProofViaUi(page: Page, targetMail: string): Promise<boolean> {
    try {
      const rowLocator = page.locator(`text="${escapeHasTextLiteral(targetMail)}"`).first()
      if (!(await rowLocator.isVisible().catch(() => false))) {
        return false
      }

      await rowLocator.click().catch(() => {})
      await delay(1500)

      const { buttonSelector, dialogConfirmSelector } = buildRemoveButtonSelectors(
        this.utilActions.removeButtonLabels,
      )
      const removeBtn = page.locator(buttonSelector).first()
      if (!(await removeBtn.isVisible().catch(() => false))) {
        return false
      }

      await removeBtn.click().catch(() => {})
      await delay(1500)

      const confirmBtn = page.locator(dialogConfirmSelector).first()
      if (!(await confirmBtn.isVisible().catch(() => false))) {
        return false
      }

      await confirmBtn.click().catch(() => {})
      await delay(2000)
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {})
      this.finishRemoveMail('delete_recovery_mail_success', true)
      return true
    } catch (err) {
      this.logger.warn(`[${this.utilActions.account.email}] Fallback UI remove failed`, {
        error: String(err),
      })
      return false
    }
  }

  private async handleRemoveProofsOnManagePage(): Promise<boolean> {
    const page = this.utilActions.browserDriver.getPage()
    const newMail = this.addMailRecovery.addedRecoveryMail?.mail?.trim().toLowerCase() ?? ''
    const oldMail = this.utilActions.account.recoveryEmail?.trim().toLowerCase() ?? ''

    this.logger.info(`[${this.utilActions.account.email}] Handling remove proofs on manage page`, {
      newMail,
      oldMail,
    })

    if (await this.deleteProofsViaApi(page, newMail, oldMail)) {
      return true
    }

    return Boolean(oldMail && (await this.deleteProofViaUi(page, oldMail)))
  }

  private async handleLegacyRemoveFallback(): Promise<void> {
    const page = this.utilActions.browserDriver.getPage()
    for (let max = 3; max > 0; max--) {
      const elementMails = (await page.$$(this.selector)) ?? []
      if (elementMails.length <= 1) {
        break
      }
      while (elementMails.length > 1) {
        const element = elementMails.shift()
        if (!element) {
          continue
        }
        try {
          await element.click()
          await delay(1000)
          const removeEl = await page.$('#Remove')
          if (!removeEl) {
            continue
          }
          await removeEl.click()
          await delay(1000)
          const actionBtn = await page.$('#iBtn_action')
          if (actionBtn) {
            await actionBtn.click()
            await delay(2000)
          }
        } catch {
          // Ignore stale legacy selector error
        }
      }
      await page.reload({ waitUntil: 'domcontentloaded' })
    }

    const result = (await page.$$(this.selector))?.length === 1
    this.finishRemoveMail(
      result ? 'delete_recovery_mail_success' : 'remove_mail_failed',
      result,
    )
  }

  private async handleSelectorStep(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    maxRetry: number,
    maxTimeWaitMs: number,
  ): Promise<void> {
    const actions = this.utilActions.browserDriver.getActions()
    const finish = this.finishRemoveMail.bind(this)

    switch (this.selector) {
      case '[name="passwd"]': {
        await this.utilActions.checkInputPass(this.selector, this.utilActions.account.password, finish)
        await actions.navigation.needGoto(this.utilActions.endpoints.removeMailRecovery)
        break
      }
      case 'div[role="listitem"] div[role="group"]':
      case '#pageContent [role="listitem"]': {
        await this.utilActions.checkOldMailRecovery(this.utilActions.account.recoveryEmail, finish)
        break
      }
      case '#StartAction': {
        await this.utilActions.logUpdate({
          action: 'login_mail',
          key: 'hotmail_lock',
          mess: 'hotmail_lock',
        })
        this.finishRemoveMail('hotmail_lock')
        break
      }
      case '#proof-confirmation-email-input':
      case '#proof-confirmation': {
        await this.utilActions.inputOldMailRecovery(
          this.selector,
          this.utilActions.account.recoveryEmail,
          finish,
        )
        break
      }
      case '[data-testid="codeEntryField"] input[id="codeEntry-0"]':
      case 'div[data-testid="codeInputWrapper"] input[id="codeEntry-0"]':
      case 'input[id="codeEntry-0"]':
      case '#otc-confirmation-input': {
        await this.utilActions.fillOtpFromEmail(
          this.selector,
          this.utilActions.account.recoveryEmail,
          this.utilActions.account.recoveryEmailPassword,
          finish,
        )
        break
      }
      case '[name="EmailAddress"]': {
        if (!optionMailRecovery.isUse) {
          this.finishRemoveMail('add_mail_recovery')
          break
        }
        await this.addMailRecovery.start(optionChangePassword, optionMailRecovery, {
          maxRetry,
          maxTimeWaitMs,
        })
        break
      }
      case 'div[role="listitem"]':
      case 'div[role="button"][aria-expanded]':
      case 'button[data-bi-cn*="remove"]':
      case '[id*="Email"] [role="button"]': {
        if (!(await this.handleRemoveProofsOnManagePage())) {
          await this.handleLegacyRemoveFallback()
        }
        break
      }
      default: {
        const cancelSel = await actions.pageActions.getElementExistFromListDisplayed(['#iCancel'])
        if (cancelSel) {
          await this.utilActions.browserDriver
            .getPage()
            .smartActions.smartLocator(cancelSel)
            .click()
          await delay(1000)
          break
        }
        await delay(2000)
        break
      }
    }
  }

  private async actionRemoveMail(
    optionChangePassword: ChangePasswordOptions,
    optionMailRecovery: CreateRecoveryMailOptions,
    { maxTimeWaitMs = 120000, maxRetry = 3 }: BrowserLoginOptions,
  ): Promise<void> {
    const endTime = Date.now() + maxTimeWaitMs
    const actions = this.utilActions.browserDriver.getActions()

    while (this.shouldContinueLoop && Date.now() < endTime) {
      const currentUrl = this.utilActions.browserDriver.getPage().url()
      if (
        currentUrl.toLowerCase().includes('/proofs/manage')
        && (await this.handleRemoveProofsOnManagePage())
      ) {
        break
      }

      this.selector = await actions.pageActions.getElementExistFromListDisplayed(
        SELECTOR_REMOVE_MAIL_RECOVERY,
      )
      this.logger.info(
        `[${this.utilActions.account.email}] Remove recovery mail selector: ${this.selector}`,
      )

      await this.handleSelectorStep(optionChangePassword, optionMailRecovery, maxRetry, maxTimeWaitMs)
      await delay(1000)
    }
  }
}
