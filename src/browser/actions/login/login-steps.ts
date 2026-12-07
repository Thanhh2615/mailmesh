import type { ChangePasswordOptions } from '../../../contracts/browser'
import { delay } from '../../../utils'
import type { ErrorPageHandler, UtilAction } from '../../utils'
import {
  handleCodeEntryOrPhoneSwitchStep,
  handleProofListStep,
  handleRecoveryProofInputStep,
  handleSelectProofActionStep,
} from './challenge-handlers'
import {
  handleDefaultLoginFallback,
  handleProfileLoggedInSelector,
  selectLoginAccountTile,
} from './post-login'

export interface LoginSelectorStepContext {
  selector: string
  utilActions: UtilAction
  errorPageHandler: ErrorPageHandler
  optionChangePassword: ChangePasswordOptions
  getNewPasswordMail: () => string | null
  setNewPasswordMail: (value: string | null) => void
  markPasswordChanged: () => void
  resetRetryCount: () => void
  checkMaxReload: () => void
  finishLogin: (result: string, status?: boolean) => void
}

export async function dispatchLoginSelectorStep(ctx: LoginSelectorStepContext): Promise<void> {
  const { selector, utilActions, finishLogin } = ctx
  const smartActions = utilActions.browserDriver.getPage().smartActions

  switch (selector) {
    case 'div[role="listitem"] div[role="group"]':
    case '#pageContent [role="listitem"]':
    case 'div[role="listitem"]': {
      await utilActions.checkOldMailRecovery(utilActions.account.recoveryEmail, finishLogin)
      break
    }
    case '#iProofEmail':
    case '[name="iProofEmail"]':
    case '#proof-confirmation-email-input':
    case '#proof-confirmation': {
      await utilActions.checkInputMail(selector, utilActions.account.recoveryEmail, finishLogin)
      break
    }
    case '#iProofList':
    case '[name="proof"]': {
      await handleProofListStep(utilActions, finishLogin)
      break
    }
    case '[name="loginfmt"][aria-required="true"]':
    case '#usernameEntry':
    case '[name="loginfmt"]': {
      await utilActions.checkInputMail(selector, utilActions.account.email, finishLogin)
      break
    }
    case '[name="passwd"][aria-required="true"]':
    case '[name="passwd"]': {
      await utilActions.checkInputPass(
        selector,
        ctx.getNewPasswordMail() ?? utilActions.account.password,
        finishLogin,
      )
      break
    }
    case 'span div a[href*="Password"]': {
      await smartActions.smartLocator(selector).click()
      finishLogin('login_failed', true)
      break
    }
    case '#iSelectProofAction': {
      await handleSelectProofActionStep(utilActions, finishLogin)
      break
    }
    case '#iPasswordViewAction':
    case '#iResetPasswordAction': {
      ctx.setNewPasswordMail(
        await utilActions.submitNewPassword(selector, ctx.optionChangePassword, finishLogin),
      )
      break
    }
    case '#iResetSuccessPwdChanged': {
      ctx.markPasswordChanged()
      await smartActions.smartLocator('#iResetSuccess button').click()
      break
    }
    case '[data-testid="codeEntryField"] input[id="codeEntry-0"]':
    case '[data-testid="codeEntry"] input[id="codeEntry-0"]':
    case 'div[data-testid="codeInputWrapper"] input[id="codeEntry-0"]':
    case 'input[id="codeEntry-0"]':
    case '#otc-confirmation-input': {
      await handleCodeEntryOrPhoneSwitchStep(utilActions, selector, finishLogin)
      break
    }
    case '#iVerifyText': {
      await utilActions.fillOtpFromEmail(
        selector,
        utilActions.account.recoveryEmail,
        utilActions.account.recoveryEmailPassword,
        finishLogin,
      )
      break
    }
    case '#O365_MainLink_Me':
    case '#mectrl_currentAccount_primary':
    case '#mectrl_headerPicture':
    case 'div[data-testid="profile-section"]':
    case '#meControl':
    case 'a[href*="password/change"]': {
      await handleProfileLoggedInSelector(utilActions, selector, finishLogin)
      break
    }
    case '#tilesHolder .table-row':
    case 'div[data-test="table-row"]':
    case 'div[role="button"][data-testid="accountTile"]': {
      await selectLoginAccountTile(utilActions, selector)
      ctx.resetRetryCount()
      break
    }
    case '#uhf-c-nav a[id*="c-shellmenu_custom_outline_signin"]':
    case 'a[data-bi-cn="SignIn"]':
    case '[data-task="signin"]': {
      utilActions.logger.info(`[${utilActions.account.email}] Clicking sign in button: ${selector}`)
      await smartActions.smartLocator(selector).first().click().catch(() => undefined)
      ctx.resetRetryCount()
      await delay(2000)
      break
    }
    case '[name="DontShowAgain"]': {
      await utilActions.dismissDontShowAgain(selector)
      break
    }
    case '[name="EmailAddress"]':
    case 'form[action*="login.live.com"][id="frmVerifyProof"]': {
      await handleRecoveryProofInputStep(utilActions, selector, finishLogin)
      break
    }
    case '#loadingScreen': {
      await utilActions.browserDriver.getPage().reload({ waitUntil: 'domcontentloaded' })
      ctx.checkMaxReload()
      break
    }
    case '#StartAction': {
      await utilActions.logUpdate({ action: 'login_mail', key: 'hotmail_lock', mess: 'hotmail_lock' })
      finishLogin('hotmail_lock')
      break
    }
    case '[data-testid="humanCaptchaIframe"]': {
      await utilActions.logUpdate({
        action: 'login_mail',
        key: 'human_captcha_detected',
        mess: 'human_captcha_detected',
      })
      if (!(await utilActions.handleHumanCaptcha('login_mail'))) {
        finishLogin('human_captcha_failed')
      }
      break
    }
    case 'img[data-testid="accessibleImg"][src*="block_verify"]': {
      await utilActions.logUpdate({
        action: 'login_mail',
        key: 'account_recovery_blocked',
        mess: 'account_recovery_blocked',
      })
      finishLogin('account_recovery_blocked')
      break
    }
    case '#iOttText': {
      await utilActions.fillOtpFromEmail(
        selector,
        utilActions.account.recoveryEmail,
        utilActions.account.recoveryEmailPassword,
        finishLogin,
      )
      break
    }
    default: {
      await handleDefaultLoginFallback(
        utilActions,
        ctx.errorPageHandler,
        finishLogin,
        ctx.resetRetryCount,
        ctx.checkMaxReload,
      )
      break
    }
  }
}
