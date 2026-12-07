import type {
  ChangePasswordOptions,
  CreateRecoveryMailOptions,
  RecoveryEmailCredential,
} from '../../../contracts/browser'
import { delay, isEmpty, PAGE_SOURCE_ERROR } from '../../../utils'
import {
  type ErrorPageHandler,
  pageUtilScripts,
  type UtilAction,
  waitForProofSubmissionSettle,
} from '../../utils'

export async function handleEmailAddressStep(
  utilActions: UtilAction,
  optionMailRecovery: CreateRecoveryMailOptions,
  currentMailRecovery: RecoveryEmailCredential | null,
  selector: string,
  finishAddMail: (result: string, status?: boolean) => void,
  markAdded: () => void,
  onCreated?: (created: RecoveryEmailCredential) => void,
): Promise<RecoveryEmailCredential | null> {
  if (currentMailRecovery) {
    markAdded()
    finishAddMail('add_mail_recovery_success', true)
    return currentMailRecovery
  }

  const textError = await utilActions.checkErrorMail()
  if (textError) {
    finishAddMail(`custom_failed|${textError}`)
    return null
  }

  const actions = utilActions.browserDriver.getActions()
  const smartActions = utilActions.browserDriver.getPage().smartActions

  const proofOptionsSelector = await actions.pageActions.getElementExistFromListDisplayed([
    '#iProofOptions',
  ])
  if (proofOptionsSelector) {
    await actions.navigation.needGoto(utilActions.endpoints.addMailRecovery)
    return null
  }

  const result = await utilActions.createMailRecovery(optionMailRecovery)
  if (!result?.active) {
    finishAddMail('failed_create_mail_recovery')
    await utilActions.logUpdate({
      action: 'add_mail_recovery',
      key: 'failed_create_mail_recovery',
      mess: 'failed_create_mail_recovery',
    })
    return null
  }

  const createdRecovery: RecoveryEmailCredential = {
    mail: result.mail,
    pass: optionMailRecovery.passMailTemp,
  }
  // Persist immediately so subsequent retries use the created address even if submit/settle throws
  onCreated?.(createdRecovery)
  await smartActions.smartLocator(selector).clear()
  await smartActions.smartLocator(selector).fill(createdRecovery.mail)
  await utilActions.snapshotPreSendFviainboxesIds(createdRecovery.mail)
  await smartActions.smartLocator('#iNext').click()
  await waitForProofSubmissionSettle(utilActions.browserDriver, selector, 12000, utilActions.logger)
  await delay(500)
  return createdRecovery
}

export async function verifyAddedRecoveryOnOutlook(
  utilActions: UtilAction,
  recoveryEmail: RecoveryEmailCredential,
): Promise<boolean> {
  await delay(10000)
  const actions = utilActions.browserDriver.getActions()
  const smartActions = utilActions.browserDriver.getPage().smartActions

  for (let max = 3; max > 0; max--) {
    const added = await smartActions.smartEvaluate.evaluateWithParams<boolean>(
      pageUtilScripts.checkSelectorByInnerText,
      ['a[role="button"] div span', recoveryEmail.mail.toLowerCase()],
    )
    if (added) {
      return true
    }

    await actions.navigation.needGoto(utilActions.endpoints.outlook)
    await delay(5000)
  }

  return false
}

export async function handleAddRecoveryDefaultFallback(
  utilActions: UtilAction,
  errorPageHandler: ErrorPageHandler,
  checkMaxReload: () => void,
): Promise<void> {
  const { handled: errorHandled } = await errorPageHandler.handleErrorUrl({
    extraErrorUrls: ['https://account.live.com/SummaryPage'],
    errorPageSelectors: [
      '#mectrl_main_trigger [role="presentation"]',
      '#uhf-c-nav #c-shellmenu_custom_outline_newtab_signin_bhvr100_right',
    ],
    redirectOnSelectorFound: utilActions.endpoints.login,
    redirectOnNoSelector: utilActions.endpoints.addMailRecovery,
  })

  if (!errorHandled) {
    const consentHandled = await errorPageHandler.handleConsentPage()
    if (!consentHandled && (await errorPageHandler.checkPageSourceAndReload())) {
      checkMaxReload()
    }
  }

  const page = utilActions.browserDriver.getPage()
  const pageSource = await page.smartActions.smartEvaluate.evaluateWithParams<string>(
    pageUtilScripts.getPageSource,
    [],
  )
  if (pageSource && PAGE_SOURCE_ERROR.some((token) => pageSource.includes(token))) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    checkMaxReload()
    return
  }

  const stickySelector = await utilActions.browserDriver
    .getActions()
    .pageActions.getElementExistFromListDisplayed(['#StickyFooter button[type="button"] span#id__0'])
  if (stickySelector) {
    await page.smartActions.smartLocator(stickySelector).click()
    await delay(1000)
    return
  }

  await delay(2000)
}

export interface AddRecoveryStepContext {
  selector: string
  utilActions: UtilAction
  errorPageHandler: ErrorPageHandler
  optionChangePassword: ChangePasswordOptions
  optionMailRecovery: CreateRecoveryMailOptions
  getNewMailRecovery: () => RecoveryEmailCredential | null
  setNewMailRecovery: (value: RecoveryEmailCredential) => void
  setMailRecoveryAdded: (value: boolean) => void
  markPasswordChanged: () => void
  getNewPasswordMail: () => string | null
  setNewPasswordMail: (value: string | null) => void
  incrementRetry: () => void
  checkMaxReload: () => void
  finishAddMail: (result: string, status?: boolean) => void
}

export async function dispatchAddRecoverySelectorStep(ctx: AddRecoveryStepContext): Promise<void> {
  const { selector, utilActions, finishAddMail } = ctx
  const smartActions = utilActions.browserDriver.getPage().smartActions
  const currentRecovery = ctx.getNewMailRecovery()

  switch (selector) {
    case '[name="loginfmt"][aria-required="true"]':
    case '#usernameEntry':
    case '[name="loginfmt"]': {
      await utilActions.checkInputMail(selector, utilActions.account.email, finishAddMail)
      break
    }
    case '#iSelectProofAction': {
      const textError = await utilActions.checkErrorMail()
      if (textError) {
        finishAddMail(`custom_failed|${textError}`)
        break
      }
      await utilActions.submitRecoveryProof(finishAddMail)
      break
    }
    case '#iResetPasswordAction': {
      ctx.setNewPasswordMail(
        await utilActions.submitNewPassword(selector, ctx.optionChangePassword, finishAddMail),
      )
      break
    }
    case '#iResetSuccessPwdChanged': {
      ctx.markPasswordChanged()
      await smartActions.smartLocator('#iResetSuccess button').click()
      break
    }
    case '#StartAction': {
      await utilActions.logUpdate({ action: 'login_mail', key: 'hotmail_lock', mess: 'hotmail_lock' })
      finishAddMail('hotmail_lock')
      break
    }
    case '[name="EmailAddress"]': {
      await handleEmailAddressStep(
        utilActions,
        ctx.optionMailRecovery,
        currentRecovery,
        selector,
        finishAddMail,
        () => ctx.setMailRecoveryAdded(true),
        (created) => ctx.setNewMailRecovery(created),
      )
      break
    }
    case '#iOttText':
    case '#otc-confirmation-input':
    case '[data-testid="codeEntryField"] input[id="codeEntry-0"]':
    case '[data-testid="codeEntry"] input[id="codeEntry-0"]':
    case 'div[data-testid="codeInputWrapper"] input[id="codeEntry-0"]':
    case 'input[id="codeEntry-0"]': {
      await utilActions.fillOtpFromEmail(
        selector,
        currentRecovery?.mail ?? utilActions.account.recoveryEmail,
        currentRecovery?.pass ?? utilActions.account.recoveryEmailPassword,
        finishAddMail,
      )
      break
    }
    case '#iVerifyText': {
      await utilActions.fillOtpFromEmail(
        selector,
        utilActions.account.recoveryEmail,
        utilActions.account.recoveryEmailPassword,
        finishAddMail,
      )
      break
    }
    case '[name="passwd"]': {
      await utilActions.checkInputPass(
        selector,
        ctx.getNewPasswordMail() ?? utilActions.account.password,
        finishAddMail,
      )
      break
    }
    case '[name="DontShowAgain"]': {
      await utilActions.dismissDontShowAgain(selector)
      break
    }
    case 'div[role="listitem"] div[role="group"]':
    case '#pageContent [role="listitem"]': {
      const found = await utilActions.checkOldMailRecovery(
        currentRecovery?.mail ?? utilActions.account.recoveryEmail,
        finishAddMail,
      )
      if (found && currentRecovery) {
        ctx.setMailRecoveryAdded(true)
        finishAddMail('add_mail_recovery_success', true)
      }
      break
    }
    case '#proof-confirmation-email-input':
    case '#proof-confirmation': {
      if (currentRecovery) {
        ctx.setMailRecoveryAdded(true)
      }
      await utilActions.inputOldMailRecovery(
        selector,
        currentRecovery?.mail ?? utilActions.account.recoveryEmail,
        finishAddMail,
      )
      break
    }
    case '#O365_MainLink_Me': {
      if (isEmpty(currentRecovery) || !currentRecovery) {
        ctx.incrementRetry()
        break
      }
      const verified = await verifyAddedRecoveryOnOutlook(utilActions, currentRecovery)
      ctx.setMailRecoveryAdded(verified)
      finishAddMail(verified ? 'add_mail_recovery_success' : 'failed_add_mail_recovery', verified)
      break
    }
    default: {
      await handleAddRecoveryDefaultFallback(utilActions, ctx.errorPageHandler, ctx.checkMaxReload)
      break
    }
  }
}
