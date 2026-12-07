import { delay } from '../../../utils'
import type { UtilAction } from '../../utils'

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
