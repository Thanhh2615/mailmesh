import type { Page } from 'playwright-core'

export async function displayOtpWithoutSubmit(
  page: Pick<Page, 'locator'>,
  selector: string,
  code: string,
): Promise<boolean> {
  if (!/^\d{4,8}$/.test(code)) {
    return false
  }
  const digitInputs = page.locator('input[id^="codeEntry-"]:visible')
  const digitCount = await digitInputs.count()
  const inputs = digitCount ? digitInputs : page.locator(selector)
  if (digitCount && digitCount !== code.length) {
    return false
  }
  // The last input event can trigger auto-verify; preview only paints native input values.
  await inputs.evaluateAll((elements, digits) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    if (!setter) {
      throw new Error('Native input setter unavailable')
    }
    elements.forEach((element, index) =>
      setter.call(element, elements.length === 1 ? digits : digits[index]),
    )
  }, code)
  const displayed = await inputs.evaluateAll((elements) =>
    elements.map((element) => (element instanceof HTMLInputElement ? element.value : '')).join(''),
  )
  return displayed === code
}
