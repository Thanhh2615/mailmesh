import type { AxiosInstance } from 'axios'
import axios from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  exchangeCodeForTokens,
  extractCodeFromUrl,
  fetchAuthorizationCode,
  fetchOAuthToken,
  refreshOAuthToken,
} from '../../../src/client/features/token'
import type { ResolvedOAuthConfig } from '../../../src/contracts'
import { LOGIN_STATUS } from '../../../src/contracts'

const logger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
function createCtx(client: AxiosInstance) {
  return { client, logger } as never
}

vi.mock('axios', async () => {
  const actual = await vi.importActual('axios')
  return { ...actual, default: { post: vi.fn() } }
})

const mockedAxiosPost = vi.mocked(axios.post)

function createMockClient(overrides?: Partial<AxiosInstance>): AxiosInstance {
  return {
    post: vi.fn(),
    get: vi.fn(),
    ...overrides,
  } as unknown as AxiosInstance
}

describe('GetTokenService', () => {
  let ctx: ReturnType<typeof createCtx>
  let mockClient: AxiosInstance

  beforeEach(() => {
    vi.clearAllMocks()
    mockClient = createMockClient()
    ctx = createCtx(mockClient)
  })

  describe('getToken', () => {
    it('successfully gets token via redirect with authorization code', async () => {
      vi.mocked(mockClient.get).mockResolvedValue({
        status: 302,
        headers: { location: 'https://localhost?code=auth_code_123' },
        data: '',
      })

      mockedAxiosPost.mockResolvedValue({
        status: 200,
        data: {
          access_token: 'access_token_value',
          refresh_token: 'refresh_token_value',
          expires_in: 3600,
          token_type: 'Bearer',
        },
      })

      const result = await fetchOAuthToken(ctx, 'test@outlook.com', 'session=abc')

      expect(result.status).toBe(LOGIN_STATUS.SUCCESS)
      expect(result.isSuccess).toBe(true)
      expect(result.accessToken).toBe('access_token_value')
      expect(result.refreshToken).toBe('refresh_token_value')
      expect(result.expiresIn).toBe(3600)
      expect(result.tokenType).toBe('Bearer')
      expect(result.message).toBe('Token retrieved successfully')
    })

    it('returns error when no authorization code found', async () => {
      vi.mocked(mockClient.get).mockResolvedValue({
        status: 200,
        headers: {},
        data: '<html><body>Some page without code</body></html>',
      })

      const result = await fetchOAuthToken(ctx, 'test@outlook.com', 'session=abc')

      expect(result.status).toBe(LOGIN_STATUS.ERROR)
      expect(result.isSuccess).toBe(false)
      expect(result.message).toBe('Failed to get authorization code')
    })
  })

  describe('refreshToken', () => {
    it('successfully refreshes token', async () => {
      mockedAxiosPost.mockResolvedValue({
        status: 200,
        data: {
          access_token: 'new_access_token',
          refresh_token: 'new_refresh_token',
          expires_in: 7200,
          token_type: 'Bearer',
        },
      })

      const result = await refreshOAuthToken('old_refresh_token')

      expect(result.status).toBe(LOGIN_STATUS.SUCCESS)
      expect(result.isSuccess).toBe(true)
      expect(result.accessToken).toBe('new_access_token')
      expect(result.refreshToken).toBe('new_refresh_token')
      expect(result.expiresIn).toBe(7200)
      expect(result.message).toBe('Token refreshed successfully')

      expect(mockedAxiosPost).toHaveBeenCalledWith(
        expect.stringContaining('token'),
        expect.stringContaining('refresh_token=old_refresh_token'),
        expect.objectContaining({
          headers: expect.objectContaining({
            'Content-Type': 'application/x-www-form-urlencoded',
          }),
        }),
      )
    })

    it('returns error when refresh fails', async () => {
      mockedAxiosPost.mockRejectedValue(new Error('Token refresh failed'))

      const result = await refreshOAuthToken('invalid_refresh_token')

      expect(result.status).toBe(LOGIN_STATUS.ERROR)
      expect(result.isSuccess).toBe(false)
      expect(result.message).toBe('Token refresh failed')
    })
  })

  describe('custom oauth config wiring', () => {
    const customRedirectUri = 'https://callback.example.test/oauth'
    const customOAuth: ResolvedOAuthConfig = {
      clientId: 'custom-client-id',
      redirectUri: customRedirectUri,
      scope: 'custom-scope',
    }

    it('matches custom non-localhost redirectUri across 302, form action, inline HTML URL, and error config.url while rejecting unrelated origins', async () => {
      expect(
        extractCodeFromUrl('https://callback.example.test/oauth?code=direct_code', customRedirectUri),
      ).toBe('direct_code')
      expect(
        extractCodeFromUrl('https://other.example.test/oauth?code=wrong_origin', customRedirectUri),
      ).toBeNull()

      const customCtx = { client: mockClient, logger, oauth: customOAuth } as never

      vi.mocked(mockClient.get).mockResolvedValueOnce({
        status: 302,
        headers: { location: 'https://callback.example.test/oauth?code=code_302' },
        data: '',
      })
      expect(
        await fetchAuthorizationCode(customCtx, 'https://login.live.com/oauth20_authorize.srf', 'c=1'),
      ).toBe('code_302')

      vi.mocked(mockClient.get).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: '<form action="https://callback.example.test/oauth?code=code_form"></form>',
      })
      expect(
        await fetchAuthorizationCode(customCtx, 'https://login.live.com/oauth20_authorize.srf', 'c=1'),
      ).toBe('code_form')

      vi.mocked(mockClient.get).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: '<div>Redirect: https://callback.example.test/oauth?code=code_inline</div>',
      })
      expect(
        await fetchAuthorizationCode(customCtx, 'https://login.live.com/oauth20_authorize.srf', 'c=1'),
      ).toBe('code_inline')

      vi.mocked(mockClient.get).mockRejectedValueOnce({
        code: 'ECONNREFUSED',
        config: { url: 'https://callback.example.test/oauth?code=code_err' },
      })
      expect(
        await fetchAuthorizationCode(customCtx, 'https://login.live.com/oauth20_authorize.srf', 'c=1'),
      ).toBe('code_err')

      vi.mocked(mockClient.get).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: '<div>https://other.example.test/oauth?code=should_ignore</div>',
      })
      expect(
        await fetchAuthorizationCode(customCtx, 'https://login.live.com/oauth20_authorize.srf', 'c=1'),
      ).toBeNull()
    })

    it('accepts ResolvedOAuthConfig and custom tokenUrl in exchangeCodeForTokens', async () => {
      mockedAxiosPost.mockResolvedValueOnce({
        status: 200,
        data: {
          access_token: 'custom-access',
          refresh_token: 'custom-refresh',
          expires_in: 3600,
          token_type: 'Bearer',
        },
      })

      const result = await exchangeCodeForTokens(
        'auth_code_xyz',
        { timeout: 12000 },
        customOAuth,
        'https://auth.example.test/oauth2/token',
      )

      expect(result.isSuccess).toBe(true)
      expect(result.accessToken).toBe('custom-access')
      const [url, body, config] = mockedAxiosPost.mock.calls[0] ?? []
      expect(url).toBe('https://auth.example.test/oauth2/token')
      const params = new URLSearchParams(String(body))
      expect(params.get('client_id')).toBe('custom-client-id')
      expect(params.get('redirect_uri')).toBe(customRedirectUri)
      expect(params.get('code')).toBe('auth_code_xyz')
      expect(config).toMatchObject({ timeout: 12000 })
    })
  })
})
