import { delay, isEmpty, randomInt, regexMatch } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import type { BrowserInputService } from '../input'

async function attemptPhoneCodeFetch(
  ctx: BrowserUtilActionContext,
  attempt: number,
  maxRetries: number,
): Promise<string | undefined> {
  const phoneVerifier = ctx.phoneVerifier
  if (!phoneVerifier) {
    throw new Error('PhoneVerifier is required for phone OTP retrieval')
  }
  try {
    const result = await phoneVerifier.getCode(6)
    const code = result?.code || regexMatch(result?.sms ?? '', '(\\d{4})')
    return code || undefined
  } catch (error) {
    ctx.logger.warn('[OtpRetrieval.getOtpPhone] Attempt failed', {
      attempt,
      maxRetries,
      message: String(error),
    })
    return undefined
  }
}

export async function fetchPhoneOtpCode(
  ctx: BrowserUtilActionContext,
  phone: string,
  maxRetries: number = 3,
): Promise<string | undefined> {
  if (!phone || maxRetries < 0) {
    return undefined
  }
  if (!ctx.phoneVerifier) {
    throw new Error('PhoneVerifier is required for phone OTP retrieval')
  }

  await ctx.logUpdate({
    action: 'login_mail',
    key: 'get_otp_mail',
    mess: 'get_otp_mail',
  })

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const code = await attemptPhoneCodeFetch(ctx, attempt, maxRetries)
    if (code) {
      return code
    }

    await delay(randomInt(15000, 30000))
    await ctx.logUpdate({
      action: 'get_otp_phone',
      key: 'retry_get_otp_phone',
      mess: `retry_get_otp_phone|${attempt}`,
    })
  }

  return undefined
}

export async function fillPhoneOtpCode(
  ctx: BrowserUtilActionContext,
  browserInput: BrowserInputService,
  selector: string,
  phone: string | undefined,
  callbackFinish: (result: string, status?: boolean) => void,
): Promise<void> {
  if (isEmpty(phone) || !phone) {
    callbackFinish('no_phone_input_get_code')
    await ctx.logUpdate({
      action: 'check_input_code',
      key: 'no_phone_input_get_code',
      mess: 'no_phone_input_get_code',
    })
    return
  }

  if (!ctx.phoneVerifier) {
    callbackFinish('phone_verifier_required')
    throw new Error('PhoneVerifier is required for phone OTP retrieval')
  }

  const page = ctx.browserDriver.getPage()
  await page.smartActions.smartLocator(selector).click()

  const code = await fetchPhoneOtpCode(ctx, phone)
  if (!code) {
    callbackFinish('get_otp_phone_failed')
    await ctx.logUpdate({
      action: 'check_input_code',
      key: 'get_otp_phone_failed',
      mess: 'get_otp_phone_failed',
    })
    return
  }

  await page.smartActions.smartLocator(selector).clear()
  await page.smartActions.smartLocator(selector).fill(code)

  const selectorClick = await ctx.browserDriver
    .getActions()
    .pageActions.getElementExistFromListDisplayed(['#nextButton'])
  if (selectorClick) {
    await page.smartActions.smartLocator(selectorClick).click()
  }

  await delay(1000)

  const textError = await browserInput.checkErrorMail()
  if (textError) {
    callbackFinish(`custom_failed|${textError}`)
  }
}
