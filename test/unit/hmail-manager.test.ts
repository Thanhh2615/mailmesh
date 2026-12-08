import type { AxiosInstance } from 'axios'
import axios from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MailMesh, MailMeshContext } from '../../src'
import { LOGIN_STATUS, type MailMeshCredentials } from '../../src/contracts'
import * as accountFeatures from '../../src/client/features/account'
import * as loginFeatures from '../../src/client/features/login'
import * as tokenFeatures from '../../src/client/features/token'
import * as graphShared from '../../src/client/shared/graph'

function createCredentials(overrides?: Partial<MailMeshCredentials>): MailMeshCredentials {
  return {
    email: 'user@outlook.com',
    password: 'secret-password',
    recoveryEmail: 'recovery@fviainboxes.com',
    recoveryEmailPassword: 'recovery-password',
    apiKeyInboxes: 'secret-inboxes-key',
    ...overrides,
  }
}

describe('MailMesh', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('initializes with credentials and options and protects private context from serialization', () => {
    const client = new MailMesh(createCredentials(), {
      cookies: 'MSPAuth=init',
      accessToken: 'init-access',
      refreshToken: 'init-refresh',
    })

    expect(client.email).toBe('user@outlook.com')
    expect(client.isLoggedIn).toBe(true)
    expect(client.cookies).toBe('MSPAuth=init')
    expect(client.accessToken).toBe('init-access')
    expect(client.refreshTokenValue).toBe('init-refresh')
    expect(client.tokens).toEqual({
      accessToken: 'init-access',
      refreshToken: 'init-refresh',
    })
    expect(client.state).toEqual({
      email: 'user@outlook.com',
      isLoggedIn: true,
      cookies: 'MSPAuth=init',
    })

    expect(JSON.stringify(client)).toBe('{}')
    expect(Object.keys(client)).toEqual([])

    const ctx = new MailMeshContext(createCredentials(), {
      cookies: 'MSPAuth=init',
      accessToken: 'init-access',
      refreshToken: 'init-refresh',
    })
    const serializedCtx = JSON.stringify(ctx)
    expect(serializedCtx).not.toContain('secret-password')
    expect(serializedCtx).not.toContain('secret-inboxes-key')
    expect(serializedCtx).not.toContain('init-access')
    expect(serializedCtx).not.toContain('init-refresh')
    expect(serializedCtx).not.toContain('MSPAuth=init')
    expect(ctx.credentials.password).toBe('secret-password')
    expect(ctx.accessToken).toBe('init-access')
  })

  it('forwards emailFakeBaseUrl option into TempMail emailFake adapter', () => {
    const defaultClient = new MailMesh(createCredentials())
    expect(defaultClient.tempMail.emailFake.getBaseUrl()).toBe('https://emailfake.com')

    const customClient = new MailMesh(createCredentials(), {
      emailFakeBaseUrl: 'https://mirror.emailfake.test/',
    })
    expect(customClient.tempMail.emailFake.getBaseUrl()).toBe('https://mirror.emailfake.test')
  })

  it('updates and resets token and login state via public methods', () => {
    const client = new MailMesh(createCredentials())

    expect(client.isLoggedIn).toBe(false)
    expect(client.state).toEqual({
      email: 'user@outlook.com',
      isLoggedIn: false,
      cookies: '',
    })

    client.setAccessToken('next-access')
    client.setRefreshToken('next-refresh')
    expect(client.tokens).toEqual({
      accessToken: 'next-access',
      refreshToken: 'next-refresh',
    })

    client.reset()
    expect(client.isLoggedIn).toBe(false)
    expect(client.cookies).toBe('')
  })

  it('passes default timezoneOffsetHours (7) and custom override to parseGraphEmails in readMail', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      value: [
        {
          subject: 'Security alert',
          receivedDateTime: '2026-12-07T00:00:00.000Z',
          from: { emailAddress: { address: 'noreply@microsoft.com' } },
          body: { content: 'Code: 123456', contentType: 'text' },
        },
      ],
    })
    const fakeGraphClient = { get: mockGet } as unknown as {
      get: AxiosInstance['get']
    }
    vi.spyOn(graphShared, 'createGraphClient').mockReturnValue(fakeGraphClient as never)

    const defaultClient = new MailMesh(createCredentials(), { accessToken: 'tok-1' })
    const defaultResult = await defaultClient.readMail({ minutes: 0 })

    expect(defaultResult.isSuccess).toBe(true)
    expect(defaultResult.emails?.[0]?.receivedTime).toBe('2026-12-07T07:00:00.000Z')

    const customClient = new MailMesh(createCredentials(), {
      accessToken: 'tok-1',
      timezoneOffsetHours: -5,
    })
    const customResult = await customClient.readMail({ minutes: 0 })

    expect(customResult.isSuccess).toBe(true)
    expect(customResult.emails?.[0]?.receivedTime).toBe('2026-12-06T19:00:00.000Z')
  })

  it('refreshes expired token and retries Graph readMail on HTTP 401', async () => {
    const mockGet = vi
      .fn()
      .mockRejectedValueOnce({ response: { status: 401 } })
      .mockResolvedValueOnce({
        value: [
          {
            subject: 'Retry success',
            receivedDateTime: '2026-12-07T01:00:00.000Z',
            from: { emailAddress: { address: 'noreply@microsoft.com' } },
            body: { content: 'Body', contentType: 'text' },
          },
        ],
      })
    vi.spyOn(graphShared, 'createGraphClient').mockReturnValue({ get: mockGet } as never)

    const refreshPostSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      status: 200,
      data: {
        access_token: 'refreshed-access',
        refresh_token: 'refreshed-refresh',
        expires_in: 3600,
        token_type: 'Bearer',
      },
    })

    const client = new MailMesh(createCredentials(), {
      accessToken: 'stale-access',
      refreshToken: 'valid-refresh',
    })

    const result = await client.readMail({ minutes: 0 })

    expect(refreshPostSpy).toHaveBeenCalledTimes(1)
    expect(mockGet).toHaveBeenCalledTimes(2)
    expect(result.isSuccess).toBe(true)
    expect(result.newAccessToken).toBe('refreshed-access')
    expect(client.accessToken).toBe('refreshed-access')
    expect(client.refreshTokenValue).toBe('refreshed-refresh')
  })

  it('returns already logged in when session has cookies and rejects missing credentials', async () => {
    const loggedInClient = new MailMesh(createCredentials(), { cookies: 'session=abc' })
    const loggedInResult = await loggedInClient.login()

    expect(loggedInResult.isSuccess).toBe(true)
    expect(loggedInResult.status).toBe(LOGIN_STATUS.SUCCESS)
    expect(loggedInResult.message).toBe('Already logged in')
    expect(loggedInResult.email).toBe('user@outlook.com')

    const emptyCredsClient = new MailMesh(
      createCredentials({ password: '', recoveryEmail: '' }),
    )
    const missingMethodResult = await emptyCredsClient.login()

    expect(missingMethodResult.isSuccess).toBe(false)
    expect(missingMethodResult.message).toBe('No login method available')

    const noRefreshResult = await emptyCredsClient.refreshToken()
    expect(noRefreshResult.isSuccess).toBe(false)
    expect(noRefreshResult.status).toBe(LOGIN_STATUS.ERROR)
    expect(noRefreshResult.message).toBe('No refresh token provided')
  })

  it('delegates login, getToken, refreshToken, and account methods cleanly', async () => {
    const loginSpy = vi.spyOn(loginFeatures, 'login').mockResolvedValue({
      email: 'user@outlook.com',
      status: LOGIN_STATUS.SUCCESS,
      message: 'Login OK',
      isSuccess: true,
      cookies: 'c=1',
    })
    const getTokenSpy = vi.spyOn(tokenFeatures, 'getToken').mockResolvedValue({
      status: LOGIN_STATUS.SUCCESS,
      message: 'Token OK',
      isSuccess: true,
      accessToken: 'a1',
      refreshToken: 'r1',
    })
    const refreshSpy = vi.spyOn(tokenFeatures, 'refreshToken').mockResolvedValue({
      status: LOGIN_STATUS.SUCCESS,
      message: 'Refresh OK',
      isSuccess: true,
      accessToken: 'a2',
      refreshToken: 'r2',
    })
    const addSpy = vi.spyOn(accountFeatures, 'addProof').mockResolvedValue({
      isSuccess: true,
      message: 'Added',
      addedEmail: 'new@fviainboxes.com',
    })
    const deleteSpy = vi.spyOn(accountFeatures, 'deleteProof').mockResolvedValue({
      isSuccess: true,
      message: 'Deleted',
      deletedEmail: 'old@fviainboxes.com',
    })
    const changePwdSpy = vi.spyOn(accountFeatures, 'changePassword').mockResolvedValue({
      isSuccess: true,
      message: 'Changed',
    })
    const diagnoseSpy = vi.spyOn(accountFeatures, 'diagnose').mockResolvedValue({
      email: 'user@outlook.com',
      login: { ok: true, reason: 'OK' },
      accountReady: { ok: true, reason: 'OK' },
    })
    const listProofsSpy = vi.spyOn(accountFeatures, 'listProofs').mockResolvedValue({
      isSuccess: true,
      message: 'OK',
      emailProofs: ['r***@fviainboxes.com'],
    })
    const setupSpy = vi.spyOn(accountFeatures, 'setupAccount').mockResolvedValue({
      isSuccess: true,
      email: 'user@outlook.com',
      login: { ok: true, reason: 'OK' },
      finalState: { passwordChanged: false, needsReauth: false },
    })

    const client = new MailMesh(createCredentials())

    expect((await client.login('recovery')).isSuccess).toBe(true)
    expect(loginSpy).toHaveBeenCalledWith(expect.anything(), 'recovery')

    expect((await client.getToken('password')).accessToken).toBe('a1')
    expect(getTokenSpy).toHaveBeenCalledWith(expect.anything(), 'password')

    expect((await client.refreshToken('custom-refresh')).accessToken).toBe('a2')
    expect(refreshSpy).toHaveBeenCalledWith(expect.anything(), 'custom-refresh')

    expect((await client.addProof('new@fviainboxes.com')).addedEmail).toBe('new@fviainboxes.com')
    expect(addSpy).toHaveBeenCalledWith(expect.anything(), 'new@fviainboxes.com')

    expect((await client.deleteProof('old@fviainboxes.com')).deletedEmail).toBe(
      'old@fviainboxes.com',
    )
    expect(deleteSpy).toHaveBeenCalledWith(expect.anything(), 'old@fviainboxes.com')

    expect((await client.changePassword('NewPass123!', 'rec@fviainboxes.com')).isSuccess).toBe(true)
    expect(changePwdSpy).toHaveBeenCalledWith(
      expect.anything(),
      'NewPass123!',
      'rec@fviainboxes.com',
    )

    expect((await client.diagnose('rec@fviainboxes.com')).accountReady.ok).toBe(true)
    expect(diagnoseSpy).toHaveBeenCalledWith(expect.anything(), 'rec@fviainboxes.com')

    expect((await client.listProofs('rec@fviainboxes.com')).emailProofs).toEqual([
      'r***@fviainboxes.com',
    ])
    expect(listProofsSpy).toHaveBeenCalledWith(expect.anything(), 'rec@fviainboxes.com')

    expect((await client.setupAccount({ newRecoveryEmail: 'x@y.com' })).isSuccess).toBe(true)
    expect(setupSpy).toHaveBeenCalledWith(expect.anything(), { newRecoveryEmail: 'x@y.com' })
  })
})
