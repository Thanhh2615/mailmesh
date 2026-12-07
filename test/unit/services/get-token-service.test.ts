import type { AxiosInstance } from 'axios'
import axios from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshOAuthToken } from '../../../src/client/features/token/refresh-token'
import { fetchOAuthToken } from '../../../src/client/features/token/token-exchange'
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
})
