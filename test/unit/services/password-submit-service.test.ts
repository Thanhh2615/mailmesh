import type { AxiosInstance } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as kmsiModule from '../../../src/client/features/login/steps/kmsi'
import { handleKmsiConfirmation } from '../../../src/client/features/login/steps/kmsi'
import { submitPassword } from '../../../src/client/features/login/steps/submit-password'
import type { LoginFlowData } from '../../../src/contracts'
import { LOGIN_STATUS } from '../../../src/contracts'

vi.mock('../../../src/client/features/login/steps/kmsi', async (importOriginal) => ({
  ...(await importOriginal<typeof kmsiModule>()),
  handleKmsiConfirmation: vi.fn(),
}))

const mockKmsiHandler = vi.mocked(handleKmsiConfirmation)
const logger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

function createMockClient(overrides?: Partial<AxiosInstance>): AxiosInstance {
  return {
    post: vi.fn(),
    get: vi.fn(),
    ...overrides,
  } as unknown as AxiosInstance
}

function createCtx(client: AxiosInstance) {
  return { client, logger } as never
}

function createLoginData(overrides?: Partial<LoginFlowData>): LoginFlowData {
  return {
    flowToken: 'ft123',
    uaid: 'uaid123',
    opId: 'opid123',
    cookies: '',
    contextId: 'ctx123',
    bk: '12345',
    ...overrides,
  }
}

describe('PasswordSubmitService', () => {
  let ctx: ReturnType<typeof createCtx>
  let mockClient: AxiosInstance

  beforeEach(() => {
    vi.clearAllMocks()
    mockClient = createMockClient()
    ctx = createCtx(mockClient)
  })

  describe('submitPassword', () => {
    it('returns SUCCESS with redirectUrl on 302 redirect', async () => {
      const redirectUrl = 'https://outlook.live.com/mail/0/'
      vi.mocked(mockClient.post).mockResolvedValue({
        status: 302,
        headers: { location: redirectUrl },
        data: '',
      })

      const result = await submitPassword(ctx, 'test@outlook.com', 'password123', createLoginData())

      expect(result.status).toBe(LOGIN_STATUS.SUCCESS)
      expect(result.isSuccess).toBe(true)
      expect(result.redirectUrl).toBe(redirectUrl)
      expect(result.message).toBe('Login successful')
    })

    it('returns WRONG_PASSWORD when HTML contains wrong password indicators', async () => {
      vi.mocked(mockClient.post).mockResolvedValue({
        status: 200,
        headers: {},
        data: '<html><div id="sErrTxt">Your account or password is incorrect</div></html>',
      })

      const result = await submitPassword(ctx, 'test@outlook.com', 'wrongpass', createLoginData())

      expect(result.status).toBe(LOGIN_STATUS.WRONG_PASSWORD)
      expect(result.isSuccess).toBe(false)
      expect(result.message).toBe('Wrong password')
    })

    it('returns LOCKED when HTML contains account locked indicators', async () => {
      vi.mocked(mockClient.post).mockResolvedValue({
        status: 200,
        headers: {},
        data: '<html><div>Your account has been locked due to suspicious activity</div></html>',
      })

      const result = await submitPassword(ctx, 'test@outlook.com', 'password123', createLoginData())

      expect(result.status).toBe(LOGIN_STATUS.LOCKED)
      expect(result.isSuccess).toBe(false)
      expect(result.message).toBe('Account is locked')
    })

    it('returns RECOVERY_REQUIRED when HTML contains recovery indicators', async () => {
      vi.mocked(mockClient.post).mockResolvedValue({
        status: 200,
        headers: {},
        data: '<html><div>verify your identity</div>"sFT":"newFlowToken123"</html>',
      })

      const result = await submitPassword(ctx, 'test@outlook.com', 'password123', createLoginData())

      expect(result.status).toBe(LOGIN_STATUS.RECOVERY_REQUIRED)
      expect(result.isSuccess).toBe(false)
      expect(result.message).toBe('Recovery verification required')
      expect(result.newFlowData?.flowToken).toBe('newFlowToken123')
    })

    it('delegates to handleKmsiConfirmation when KMSI page is detected', async () => {
      vi.mocked(mockClient.post).mockResolvedValue({
        status: 200,
        headers: {},
        data: '<html>Stay signed in?<div>kmsi</div></html>',
      })

      mockKmsiHandler.mockResolvedValue({
        status: LOGIN_STATUS.SUCCESS,
        message: 'Login successful',
        isSuccess: true,
        cookies: 'kmsi-cookies',
        redirectUrl: 'https://outlook.live.com/',
      })

      const loginData = createLoginData()
      const result = await submitPassword(ctx, 'test@outlook.com', 'password123', loginData)

      expect(handleKmsiConfirmation).toHaveBeenCalledWith(
        mockClient,
        expect.objectContaining({ error: expect.any(Function) }),
        expect.stringContaining('kmsi'),
        loginData,
        undefined,
      )
      expect(result.status).toBe(LOGIN_STATUS.SUCCESS)
      expect(result.isSuccess).toBe(true)
      expect(result.newFlowData).toBeUndefined()
    })

    it('returns ERROR status on network error', async () => {
      vi.mocked(mockClient.post).mockRejectedValue(new Error('Network timeout'))

      const result = await submitPassword(ctx, 'test@outlook.com', 'password123', createLoginData())

      expect(result.status).toBe(LOGIN_STATUS.ERROR)
      expect(result.isSuccess).toBe(false)
      expect(result.message).toBe('Network timeout')
    })

    it('updates cookies from response', async () => {
      vi.mocked(mockClient.post).mockResolvedValue({
        status: 302,
        headers: {
          location: 'https://outlook.live.com/',
          'set-cookie': ['session=abc123; Path=/', 'token=xyz; HttpOnly'],
        },
        data: '',
      })

      const loginData = createLoginData({ cookies: 'existing=old' })
      const result = await submitPassword(ctx, 'test@outlook.com', 'password123', loginData)

      expect(result.cookies).toContain('session=abc123')
      expect(result.cookies).toContain('token=xyz')
      expect(result.cookies).toContain('existing=old')
    })

    it('includes contextId and bk in URL params when provided', async () => {
      vi.mocked(mockClient.post).mockResolvedValue({
        status: 302,
        headers: { location: 'https://outlook.live.com/' },
        data: '',
      })

      await submitPassword(
        ctx,
        'test@outlook.com',
        'password123',
        createLoginData({ contextId: 'myctx', bk: '99999' }),
      )

      const postCall = vi.mocked(mockClient.post).mock.calls[0]
      const url = postCall?.[0] as string
      expect(url).toContain('contextid=myctx')
      expect(url).toContain('bk=99999')
      expect(url).toContain('/ppsecure/post.srf')
    })
  })
})
