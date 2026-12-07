import type { AxiosInstance } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { submitEmail } from '../../../src/client/features/login/steps/submit-email'
import type { LoginFlowData } from '../../../src/contracts'
import { LOGIN_STATUS } from '../../../src/contracts'

const logger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

function createMockClient(): AxiosInstance {
  return {
    get: vi.fn(),
    post: vi.fn(),
  } as unknown as AxiosInstance
}

function createCtx(client: AxiosInstance) {
  return { client, logger } as never
}

function createLoginData(overrides: Partial<LoginFlowData> = {}): LoginFlowData {
  return {
    flowToken: 'initialFlowToken',
    uaid: 'test-uaid-123',
    opId: 'OPID1234',
    cookies: 'existing=cookie1',
    contextId: 'CTX1234',
    bk: '99999',
    urlPost: 'https://login.live.com/ppsecure/post.srf',
    ...overrides,
  }
}

describe('CheckEmailService', () => {
  let ctx: ReturnType<typeof createCtx>
  let mockClient: AxiosInstance
  const testEmail = 'test@outlook.com'

  beforeEach(() => {
    mockClient = createMockClient()
    ctx = createCtx(mockClient)
  })

  it('returns isLive true and SUCCESS when IfExistsResult is 0', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 0,
        Credentials: { HasPassword: 1 },
      },
      headers: {},
    })

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.isLive).toBe(true)
    expect(result.status).toBe(LOGIN_STATUS.SUCCESS)
    expect(result.message).toBe('Email exists (Microsoft account)')
  })

  it('returns isLive true and SUCCESS when IfExistsResult is 5 (federated)', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 5,
        Credentials: { HasPassword: 0 },
      },
      headers: {},
    })

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.isLive).toBe(true)
    expect(result.status).toBe(LOGIN_STATUS.SUCCESS)
    expect(result.message).toBe('Email exists (federated account)')
  })

  it('returns isLive false and EMAIL_NOT_FOUND when IfExistsResult is 1', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 1,
        Credentials: { HasPassword: 0 },
      },
      headers: {},
    })

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.isLive).toBe(false)
    expect(result.status).toBe(LOGIN_STATUS.EMAIL_NOT_FOUND)
    expect(result.message).toBe('Email does not exist')
  })

  it('returns THROTTLED status when ThrottleStatus is 1', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 0,
        ThrottleStatus: 1,
        Credentials: { HasPassword: 1 },
      },
      headers: {},
    })

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.status).toBe(LOGIN_STATUS.THROTTLED)
    expect(result.message).toBe('Too many requests, try later')
  })

  it('returns ERROR status when ErrorHR is present', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 0,
        ErrorHR: '0x80048820',
        Credentials: { HasPassword: 1 },
      },
      headers: {},
    })

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.status).toBe(LOGIN_STATUS.ERROR)
    expect(result.message).toBe('Error: 0x80048820')
  })

  it('updates flowToken from response data.FlowToken', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 0,
        FlowToken: 'updatedFlowToken999',
        Credentials: { HasPassword: 1 },
      },
      headers: {},
    })

    const loginData = createLoginData()
    await submitEmail(ctx, testEmail, loginData)

    expect(loginData.flowToken).toBe('updatedFlowToken999')
  })

  it('updates cookies from response set-cookie headers', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 0,
        Credentials: { HasPassword: 1 },
      },
      headers: {
        'set-cookie': [
          'newCookie=value1; Path=/; HttpOnly',
          'anotherCookie=value2; Path=/; Secure',
        ],
      },
    })

    const loginData = createLoginData({ cookies: 'existing=old' })
    await submitEmail(ctx, testEmail, loginData)

    expect(loginData.cookies).toContain('existing=old')
    expect(loginData.cookies).toContain('newCookie=value1')
    expect(loginData.cookies).toContain('anotherCookie=value2')
  })

  it('extracts credentials with HasPassword and OtcLoginEligibleProofs', async () => {
    vi.mocked(mockClient.post).mockResolvedValue({
      data: {
        Username: testEmail,
        IfExistsResult: 0,
        Credentials: {
          HasPassword: 1,
          PrefCredential: 1,
          OtcLoginEligibleProofs: [
            { type: 1, display: 'te***@example.com', isDefault: true, data: 'enc123' },
            { type: 2, display: '+1 ***-**89', isDefault: false },
          ],
        },
      },
      headers: {},
    })

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.credentials?.hasPassword).toBe(true)
    expect(result.credentials?.prefCredential).toBe(1)
    expect(result.credentials?.otcLoginEligibleProofs).toHaveLength(2)
    expect(result.credentials?.otcLoginEligibleProofs?.[0]).toEqual({
      type: 1,
      display: 'te***@example.com',
      isDefault: true,
      data: 'enc123',
    })
    expect(result.credentials?.otcLoginEligibleProofs?.[1]).toEqual({
      type: 2,
      display: '+1 ***-**89',
      isDefault: false,
      data: undefined,
    })
  })

  it('returns ERROR status with error message on network error', async () => {
    vi.mocked(mockClient.post).mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.status).toBe(LOGIN_STATUS.ERROR)
    expect(result.message).toBe('ECONNREFUSED')
    expect(result.isLive).toBe(false)
  })

  it('handles unknown error type gracefully', async () => {
    vi.mocked(mockClient.post).mockRejectedValue('string error')

    const result = await submitEmail(ctx, testEmail, createLoginData())

    expect(result.status).toBe(LOGIN_STATUS.ERROR)
    expect(result.message).toBe('Unknown error')
  })
})
