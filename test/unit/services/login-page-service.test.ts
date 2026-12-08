import type { AxiosInstance } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openLoginPage } from '../../../src/client/features/login/steps/open-page'

const logger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

function createCtx(client: AxiosInstance) {
  return { client, logger } as never
}

function createMockClient(overrides: Partial<AxiosInstance> = {}): AxiosInstance {
  return {
    get: vi.fn(),
    post: vi.fn(),
    ...overrides,
  } as unknown as AxiosInstance
}

function buildValidHtml(): string {
  return [
    'var config={',
    '"sFT":"flowTokenValue123",',
    '"sUnauthSessionID":"abc123def456",',
    '"urlPost":"https://login.live.com/ppsecure/post.srf"',
    '};',
    '<!-- opid=ABCD1234 -->',
    '<!-- contextid=EF0A5678 -->',
    '&bk=12345',
  ].join('')
}

describe('GetLoginPageService', () => {
  let ctx: ReturnType<typeof createCtx>
  let mockClient: AxiosInstance

  beforeEach(() => {
    mockClient = createMockClient()
    ctx = createCtx(mockClient)
  })

  it('extracts all flow data from a valid HTML response', async () => {
    vi.mocked(mockClient.get).mockResolvedValue({ data: buildValidHtml(), headers: {} })

    const result = await openLoginPage(ctx)

    expect(result).not.toBeNull()
    expect(result?.flowToken).toBe('flowTokenValue123')
    expect(result?.uaid).toBe('abc123def456')
    expect(result?.opId).toBe('ABCD1234')
    expect(result?.contextId).toBe('EF0A5678')
    expect(result?.bk).toBe('12345')
    expect(result?.urlPost).toBe('https://login.live.com/ppsecure/post.srf')
  })

  it('returns null when flowToken is missing from HTML', async () => {
    const html = ['"sUnauthSessionID":"abc123def456"', '<!-- opid=ABCD1234 -->'].join('')
    vi.mocked(mockClient.get).mockResolvedValue({ data: html, headers: {} })

    expect(await openLoginPage(ctx)).toBeNull()
  })

  it('returns null when uaid is missing from HTML', async () => {
    const html = ['"sFT":"flowTokenValue123"', '<!-- opid=ABCD1234 -->'].join('')
    vi.mocked(mockClient.get).mockResolvedValue({ data: html, headers: {} })

    expect(await openLoginPage(ctx)).toBeNull()
  })

  it('returns null when opId is missing from HTML', async () => {
    const html = ['"sFT":"flowTokenValue123"', '"sUnauthSessionID":"abc123def456"'].join('')
    vi.mocked(mockClient.get).mockResolvedValue({ data: html, headers: {} })

    expect(await openLoginPage(ctx)).toBeNull()
  })

  it('returns null when client.get throws an error', async () => {
    vi.mocked(mockClient.get).mockRejectedValue(new Error('Network error'))
    expect(await openLoginPage(ctx)).toBeNull()
  })

  it('extracts cookies from response set-cookie headers', async () => {
    vi.mocked(mockClient.get).mockResolvedValue({
      data: buildValidHtml(),
      headers: {
        'set-cookie': ['session=abc123; Path=/; HttpOnly', 'token=xyz789; Path=/; Secure'],
      },
    })

    const result = await openLoginPage(ctx)

    expect(result?.cookies).toContain('session=abc123')
    expect(result?.cookies).toContain('token=xyz789')
  })

  it('calls client.get with correct URL and options', async () => {
    vi.mocked(mockClient.get).mockResolvedValue({ data: buildValidHtml(), headers: {} })

    await openLoginPage(ctx, { timeout: 5000 })

    expect(mockClient.get).toHaveBeenCalledWith(
      '/login.srf?mkt=en-US',
      expect.objectContaining({
        timeout: 5000,
        responseType: 'text',
        maxRedirects: 5,
      }),
    )
  })

  it('uses custom ctx.endpoints.login when provided', async () => {
    vi.mocked(mockClient.get).mockResolvedValue({ data: buildValidHtml(), headers: {} })
    const customCtx = {
      client: mockClient,
      logger,
      endpoints: { login: '/custom/login.srf?mkt=ko-KR' },
    } as never

    const result = await openLoginPage(customCtx, { timeout: 3000 })

    expect(result?.flowToken).toBe('flowTokenValue123')
    expect(mockClient.get).toHaveBeenCalledWith(
      '/custom/login.srf?mkt=ko-KR',
      expect.objectContaining({
        timeout: 3000,
        responseType: 'text',
        maxRedirects: 5,
      }),
    )
  })
})
