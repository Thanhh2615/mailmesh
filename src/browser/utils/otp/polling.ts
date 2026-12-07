import type { TempMailSite } from '../../../contracts'
import type { SmartActions } from '../../../contracts/browser'
import { delay, isEmpty, randomInt } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import type { BrowserInputService } from '../input'
import { checkMailTempContainsSite } from '../mail-site-detector'
import { displayOtpWithoutSubmit } from '../otp-preview'
import { pageActionScripts } from '../script'
import { fetchOtpForSite } from './email-otp'
import { fillPhoneOtpCode } from './phone-otp'
import {
  fillMultiDigitOtp,
  readVisibleFluentOtpError,
  settleOrSubmitMultiBoxOtp,
  trySwitchFromWrongCodeView,
} from './proof-selection'
import type { FviainboxesPollState, OtpTrackerState } from './types'

const SINGLE_DIGIT_FIELD_SCRIPT = `function(sel) {
  try {
    const el = document.querySelector(sel);
    return el ? (el.getAttribute('maxlength') === '1' || (el.id && el.id.startsWith('codeEntry-'))) : false;
  } catch (e) {
    return false;
  }
}`

export class OtpRetrievalService {
  private readonly ctx: BrowserUtilActionContext
  private readonly tracker: OtpTrackerState = {
    usedSmvmailIds: new Set<string>(),
    usedFviainboxesIds: new Set<string>(),
    switchedWrongProofForMail: new Set<string>(),
  }

  private stopBeforeOtpSubmit = false

  constructor(
    ctx: BrowserUtilActionContext,
    private readonly browserInput: BrowserInputService,
  ) {
    this.ctx = ctx
  }

  public setOtpPreviewMode(enabled: boolean): void {
    this.stopBeforeOtpSubmit = enabled
  }

  public async fillOtpFromEmail(
    selector: string,
    mail: string,
    pass: string,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    if (isEmpty(mail)) {
      callbackFinish('no_mail_input_get_code')
      await this.ctx.logUpdate({
        action: 'check_input_code',
        key: 'no_mail_input_get_code',
        mess: 'no_mail_input_get_code',
      })
      return
    }

    const page = this.ctx.browserDriver.getPage()
    const switched = await trySwitchFromWrongCodeView(
      this.ctx,
      page.smartActions,
      selector,
      mail.trim().toLowerCase(),
      this.tracker.switchedWrongProofForMail,
    )
    if (switched) {
      return
    }

    await page.smartActions.smartLocator(selector).click().catch(() => {})

    const code = await this.getOtpMail(mail, pass)
    if (!code) {
      this.ctx.logger.warn(
        '[fillOtpFromEmail] Could not retrieve OTP automatically, waiting for manual input or next attempt',
        { mail },
      )
      await this.ctx.logUpdate({
        action: 'check_input_code',
        key: 'wait_otp_code',
        mess: `wait_otp_code|${mail}`,
      })
      return
    }

    if (this.stopBeforeOtpSubmit) {
      const displayed = await displayOtpWithoutSubmit(page, selector, code)
      callbackFinish(displayed ? 'recovery_otp_ready' : 'failed_fill_otp')
      return
    }

    const usedMultiBox = await this.applyCodeToOtpInputs(page.smartActions, selector, mail, code)
    await this.finalizeOtpSubmission(page.smartActions, mail, code, usedMultiBox, callbackFinish)
  }

  private async applyCodeToOtpInputs(
    smartActions: SmartActions,
    selector: string,
    mail: string,
    code: string,
  ): Promise<boolean> {
    const isMultiInputOtp
      = (Boolean(selector)
        && (selector.includes('codeEntry') || selector.includes('otc-confirmation')))
        || (await smartActions.smartLocator('input[id="codeEntry-0"]').count()) > 0
        || (await smartActions.smartEvaluate
          .evaluateWithParams<boolean>(
            'function() { return !!(document.getElementById("codeEntry-0") || document.querySelector("input[id=\\"codeEntry-0\\"]")); }',
            [],
          )
          .catch(() => false))

    this.ctx.logger.info('[OtpRetrieval.fillOtpFromEmail] Filling retrieved OTP', {
      mail,
      selector,
      codeLength: code.length,
      isMultiInputOtp,
    })

    if (isMultiInputOtp) {
      return fillMultiDigitOtp(this.ctx, smartActions, code)
    }

    const isSingleDigitField = await smartActions.smartEvaluate
      .evaluateWithParams<boolean>(SINGLE_DIGIT_FIELD_SCRIPT, [selector])
      .catch(() => false)
    if (isSingleDigitField) {
      return fillMultiDigitOtp(this.ctx, smartActions, code)
    }

    await smartActions.smartLocator(selector).clear().catch(() => undefined)
    await smartActions.smartLocator(selector).fill(code).catch(() => undefined)
    return false
  }

  private async submitSingleBoxOtp(smartActions: SmartActions): Promise<void> {
    const selectorClick = await this.ctx.browserDriver
      .getActions()
      .pageActions.getElementExistFromListDisplayed([
        'button[type="submit"]',
        '#iNext',
        '#iVerifyCodeAction',
        '#iVerifyIdentityAction',
      ])

    if (selectorClick) {
      await smartActions
        .smartLocator(selectorClick)
        .click()
        .catch((error) => {
          this.ctx.logger.debug('[OtpRetrieval.fillOtpFromEmail] Submit click failed', {
            selectorClick,
            message: String(error),
          })
        })
      await delay(1000)
      return
    }

    await smartActions.smartEvaluate
      .evaluateWithParams(pageActionScripts.submitFluentForm, [])
      .catch((error) => {
        this.ctx.logger.debug('[OtpRetrieval.fillOtpFromEmail] submitFluentForm failed', {
          message: String(error),
        })
      })
    await delay(1000)
  }

  private async finalizeOtpSubmission(
    smartActions: SmartActions,
    mail: string,
    code: string,
    usedMultiBox: boolean,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    if (usedMultiBox) {
      await settleOrSubmitMultiBoxOtp(this.ctx, smartActions, mail, code.trim())
    } else {
      await this.submitSingleBoxOtp(smartActions)
    }

    const textError = await this.browserInput.checkErrorMail()
    if (textError) {
      callbackFinish(`custom_failed|${textError}`)
      return
    }

    if (!usedMultiBox) {
      return
    }

    const fluentError = await readVisibleFluentOtpError(this.ctx, smartActions)
    if (!fluentError) {
      return
    }

    this.ctx.logger.warn('[OtpRetrieval.fillOtpFromEmail] OTP validation error displayed', {
      mail,
      errorMessage: fluentError,
    })
    await this.ctx.logUpdate({
      action: 'add_mail_recovery',
      key: 'error_add_mail',
      mess: `custom_failed|${fluentError}`,
    })
    callbackFinish(`custom_failed|${fluentError}`)
  }

  public async fillOtpFromPhone(
    selector: string,
    phone: string | undefined,
    callbackFinish: (result: string, status?: boolean) => void,
  ): Promise<void> {
    await fillPhoneOtpCode(this.ctx, this.browserInput, selector, phone, callbackFinish)
  }

  public async getOtpMail(
    mail: string,
    pass: string,
    maxRetry: number = 6,
  ): Promise<string | undefined> {
    if (!mail || maxRetry < 0) {
      return undefined
    }

    const result = await checkMailTempContainsSite(this.ctx, { mail, maxRetries: maxRetry })
    if (!result?.site) {
      return undefined
    }

    const fviainboxesState: FviainboxesPollState = {
      hasSnapshotted: false,
      preExistingSeenIds: new Set<string>(),
    }

    for (let attempt = 1; attempt <= maxRetry; attempt++) {
      const outcome = await this.attemptMailOtpFetch(
        result.site,
        mail,
        pass,
        fviainboxesState,
        attempt,
        maxRetry,
      )
      if (outcome.stopPolling) {
        return undefined
      }
      if (outcome.code) {
        return outcome.code
      }

      await delay(randomInt(8000, 15000))
      await this.ctx.logUpdate({
        action: 'get_otp_mail',
        key: 'retry_get_otp_mail',
        mess: `retry_get_otp_mail|${attempt}`,
      })
    }

    return undefined
  }

  private async attemptMailOtpFetch(
    site: TempMailSite,
    mail: string,
    pass: string,
    fviainboxesState: FviainboxesPollState,
    attempt: number,
    maxRetry: number,
  ): Promise<{ code?: string | undefined; stopPolling?: boolean | undefined }> {
    try {
      return await fetchOtpForSite(
        this.ctx,
        site,
        mail,
        pass,
        fviainboxesState,
        this.tracker,
      )
    } catch (error) {
      this.ctx.logger.warn('[OtpRetrieval.getOtpMail] Attempt failed', {
        mail,
        attempt,
        maxRetry,
        message: String(error),
      })
      return {}
    }
  }
}
