import type { SmartActions, SmartLocator } from '../../../contracts/browser'
import { delay } from '../../../utils'
import type { BrowserUtilActionContext } from '../context'
import { pageActionScripts } from '../script'

async function clearAndFocusDigitBox(
  ctx: BrowserUtilActionContext,
  digitInput: SmartLocator,
  index: number,
): Promise<void> {
  const existingVal = await digitInput.inputValue().catch((error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] inputValue read failed', {
      index,
      message: String(error),
    })
    return ''
  })
  if (existingVal !== '' && typeof digitInput.clear === 'function') {
    await digitInput.clear().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] clear failed', {
        index,
        message: String(error),
      })
    })
  }

  if (index === 0 || typeof digitInput.focus !== 'function') {
    await digitInput.click().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] click failed', {
        index,
        message: String(error),
      })
    })
    return
  }

  await digitInput.focus().catch(async (error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] focus fallback to click', {
      index,
      message: String(error),
    })
    await digitInput.click().catch((clickError) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fallback click failed', {
        index,
        message: String(clickError),
      })
    })
  })
}

async function fillSequentialDigitBox(
  ctx: BrowserUtilActionContext,
  digitInput: SmartLocator,
  digit: string,
  index: number,
  isLast: boolean,
): Promise<boolean> {
  await clearAndFocusDigitBox(ctx, digitInput, index)

  let typed = await digitInput
    .pressSequentially(digit, { delay: 35 })
    .then(() => true)
    .catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] pressSequentially failed', {
        index,
        message: String(error),
      })
      return false
    })

  if (isLast) {
    return typed
  }

  const committedVal = await digitInput.inputValue().catch((error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] verify inputValue failed', {
      index,
      message: String(error),
    })
    return digit
  })
  if (!typed || committedVal !== digit) {
    typed = await digitInput
      .fill(digit)
      .then(() => true)
      .catch((error) => {
        ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fill fallback failed', {
          index,
          message: String(error),
        })
        return false
      })
  }
  return typed
}

async function fillDigitDirect(
  ctx: BrowserUtilActionContext,
  digitInput: SmartLocator,
  digit: string,
  index: number,
): Promise<boolean> {
  await digitInput.click().catch((error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] click failed', {
      index,
      message: String(error),
    })
  })
  return digitInput
    .fill(digit)
    .then(() => true)
    .catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fill failed', {
        index,
        message: String(error),
      })
      return false
    })
}

async function fillSingleBoxFallback(
  ctx: BrowserUtilActionContext,
  smartActions: SmartActions,
  cleanCode: string,
): Promise<boolean> {
  const singleInput = smartActions.smartLocator('#otc-confirmation-input')
  const singleCount = await singleInput.count().catch((error) => {
    ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] single input count failed', {
      message: String(error),
    })
    return 0
  })
  if (singleCount > 0) {
    await singleInput.clear().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] single input clear failed', {
        message: String(error),
      })
    })
    await singleInput.fill(cleanCode).catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] single input fill failed', {
        message: String(error),
      })
    })
    return false
  }

  await smartActions.smartEvaluate
    .evaluateWithParams(pageActionScripts.fillMultiBoxOtp, [cleanCode])
    .catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] fallback script failed', {
        message: String(error),
      })
    })
  return false
}

export async function fillMultiDigitOtp(
  ctx: BrowserUtilActionContext,
  smartActions: SmartActions,
  code: string,
): Promise<boolean> {
  const cleanCode = code.trim()
  const digits = cleanCode.split('')
  let filledCount = 0

  for (let i = 0; i < digits.length; i++) {
    const digit = digits[i] ?? ''
    const digitInput = smartActions.smartLocator(`input[id="codeEntry-${i}"]`)
    const boxCount = await digitInput.count().catch((error) => {
      ctx.logger.debug('[OtpRetrieval.fillMultiDigitOtp] count failed', {
        index: i,
        message: String(error),
      })
      return 0
    })
    if (boxCount === 0) {
      break
    }

    const filled
      = typeof digitInput.pressSequentially === 'function'
        ? await fillSequentialDigitBox(ctx, digitInput, digit, i, i >= digits.length - 1)
        : await fillDigitDirect(ctx, digitInput, digit, i)

    if (filled) {
      filledCount++
    }
    await delay(typeof digitInput.pressSequentially === 'function' ? 90 : 80)
  }

  if (filledCount > 0) {
    return true
  }
  return fillSingleBoxFallback(ctx, smartActions, cleanCode)
}
