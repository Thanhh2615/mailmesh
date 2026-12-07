import type { AxiosInstance } from 'axios'
import { describe, expect, it, vi } from 'vitest'
import {
  followAutoSubmitForm,
  isAutoSubmitForm,
} from '../../../../src/client/features/login/steps/auto-submit'
import type { Logger, LoginFlowData } from '../../../../src/contracts'
import { LOGIN_STATUS } from '../../../../src/contracts'

const logger: Logger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

function loginData(cookies = 'a=1'): LoginFlowData {
  return { flowToken: 'ft', uaid: 'u', opId: 'o', cookies }
}

describe('isAutoSubmitForm', () => {
  it('detects a privacy-notice auto-submit form (onload submit)', () => {
    const html
      = '<body onload="DoSubmit();"><form name="fmHF" action="https://privacynotice.account.microsoft.com/notice"><input name="code" value="x"></form></body>'
    expect(isAutoSubmitForm(html)).toBe(true)
  })

  it('detects via privacynotice host even without onload', () => {
    const html = '<form action="https://privacynotice.account.microsoft.com/notice?ru=x"></form>'
    expect(isAutoSubmitForm(html)).toBe(true)
  })

  it('detects document.forms[0].submit()', () => {
    const html = '<form action="/x"></form><script>document.forms[0].submit()</script>'
    expect(isAutoSubmitForm(html)).toBe(true)
  })

  it('returns false for a normal page without a form', () => {
    expect(isAutoSubmitForm('<html><body>Hello</body></html>')).toBe(false)
  })

  it('returns false for a form without auto-submit signals', () => {
    const html = '<form action="/login"><input name="user"></form>'
    expect(isAutoSubmitForm(html)).toBe(false)
  })

  it('returns false for a form without an action', () => {
    expect(isAutoSubmitForm('<form onload="submit()"></form>')).toBe(false)
  })
})

describe('followAutoSubmitForm', () => {
  it('follows the form to a 302 and returns success with cookies', async () => {
    const post = vi.fn().mockResolvedValue({
      status: 302,
      headers: { location: 'https://login.live.com/landing', 'set-cookie': ['SID=xyz; Path=/'] },
      data: '',
    })
    const get = vi.fn().mockResolvedValue({ status: 200, headers: {}, data: '<html>Account</html>' })
    const client = { post, get } as unknown as AxiosInstance

    const data = loginData()
    const html
      = '<form action="https://privacynotice.account.microsoft.com/notice"><input name="code" value="abc"></form>'
    const result = await followAutoSubmitForm(client, logger, html, data, {})

    expect(result.isSuccess).toBe(true)
    expect(result.status).toBe(LOGIN_STATUS.SUCCESS)
    expect(result.cookies).toContain('SID=xyz')
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('treats a terminal 200 with cookies as success', async () => {
    const post = vi.fn().mockResolvedValue({
      status: 200,
      headers: { 'set-cookie': ['AUTH=1'] },
      data: '<html><body>Microsoft account</body></html>',
    })
    const client = { post, get: vi.fn() } as unknown as AxiosInstance

    const result = await followAutoSubmitForm(
      client,
      logger,
      '<form action="/notice"><input name="x" value="1"></form>',
      loginData(''),
      {},
    )

    expect(result.isSuccess).toBe(true)
  })

  it('returns error when no form action present', async () => {
    const client = { post: vi.fn(), get: vi.fn() } as unknown as AxiosInstance
    const result = await followAutoSubmitForm(client, logger, '<html>no form</html>', loginData(), {})
    expect(result.isSuccess).toBe(false)
  })

  it('returns error message when the POST throws', async () => {
    const post = vi.fn().mockRejectedValue(new Error('network down'))
    const client = { post, get: vi.fn() } as unknown as AxiosInstance
    const result = await followAutoSubmitForm(
      client,
      logger,
      '<form action="/notice"><input name="x" value="1"></form>',
      loginData(),
      {},
    )
    expect(result.isSuccess).toBe(false)
    expect(result.message).toContain('network down')
  })
})
