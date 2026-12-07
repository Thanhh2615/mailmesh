import type { ElementHandle, Page } from 'playwright-core'
import { delay } from '../../../utils'
import type { UtilAction } from '../../utils'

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

export async function executeDeleteProofsViaApi(
  utilActions: UtilAction,
  page: Page,
  newMailLower: string,
  oldMailLower: string,
  finishRemoveMail: (result: string, status?: boolean) => void,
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
          if (oldMail) {
            return disp === oldMail
          }
          return false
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

        const deleteSingleProof = async (target: {
          proofId: string
          proofType: string
          displayProofId: string
        }): Promise<void> => {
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

        for (const target of proofsToDelete) {
          await deleteSingleProof(target)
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

    utilActions.logger.info(`[${utilActions.account.email}] Delete proofs evaluate result`, apiResult)

    if (!apiResult.success) {
      return false
    }

    if (apiResult.deletedList && apiResult.deletedList.length > 0) {
      await utilActions.logUpdate({
        action: 'delete_recovery_mail',
        key: 'delete_recovery_mail_success',
        mess: `Removed old recovery email successfully: ${apiResult.deletedList.join(', ')}`,
      })
      await delay(1000)
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {})
    }
    finishRemoveMail('delete_recovery_mail_success', true)
    return true
  } catch (err) {
    utilActions.logger.warn(
      `[${utilActions.account.email}] API delete proofs in browser failed, falling back to UI`,
      { error: String(err) },
    )
    return false
  }
}

export async function executeDeleteProofViaUi(
  utilActions: UtilAction,
  page: Page,
  targetMail: string,
  finishRemoveMail: (result: string, status?: boolean) => void,
): Promise<boolean> {
  try {
    const rowLocator = page.locator(`text="${escapeHasTextLiteral(targetMail)}"`).first()
    const isVisible = await rowLocator.isVisible().catch(() => false)
    if (!isVisible) {
      return false
    }

    await rowLocator.click().catch(() => {})
    await delay(1500)

    const { buttonSelector, dialogConfirmSelector } = buildRemoveButtonSelectors(
      utilActions.removeButtonLabels,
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
    finishRemoveMail('delete_recovery_mail_success', true)
    return true
  } catch (err) {
    utilActions.logger.warn(`[${utilActions.account.email}] Fallback UI remove failed`, {
      error: String(err),
    })
    return false
  }
}

export async function legacyRemoveProofElements(
  utilActions: UtilAction,
  elements: ElementHandle[],
): Promise<void> {
  while (elements.length > 1) {
    const element = elements.shift()
    if (!element) {
      continue
    }
    await clickLegacyRemoveItem(utilActions, element)
  }
}

async function clickLegacyRemoveItem(
  utilActions: UtilAction,
  element: ElementHandle,
): Promise<void> {
  try {
    await element.click()
    await delay(1000)
    const page = utilActions.browserDriver.getPage()
    const removeEl = await page.$('#Remove')
    if (!removeEl) {
      return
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
