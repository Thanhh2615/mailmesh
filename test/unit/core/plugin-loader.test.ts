import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAIL_PROVIDERS } from '../../../src/contracts'
import type { MailProviderType } from '../../../src/contracts/browser'

const mockRegisterBrowserMailProvider = vi.fn()
vi.mock('../../../src/browser/factory', () => ({
  registerBrowserMailProvider: (...args: unknown[]) => mockRegisterBrowserMailProvider(...args),
}))

const { MailPluginLoader } = await import('../../../src/browser/core/plugin-loader')

describe('MailPluginLoader', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('successfully loads a registered plugin', async () => {
    await MailPluginLoader.loadPlugin(MAIL_PROVIDERS.HMAIL)

    expect(mockRegisterBrowserMailProvider).toHaveBeenCalledOnce()
  })

  it('throws and logs error for unregistered plugin', async () => {
    const logger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
    await expect(
      MailPluginLoader.loadPlugin('unknown' as MailProviderType, logger),
    ).rejects.toThrow('[Plugin Loader] No register function for unknown')
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('throws and logs error when register function throws', async () => {
    const logger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
    mockRegisterBrowserMailProvider.mockImplementation(() => {
      throw new Error('Registration failed')
    })

    await expect(MailPluginLoader.loadPlugin(MAIL_PROVIDERS.HMAIL, logger)).rejects.toThrow(
      'Registration failed',
    )
    expect(logger.error).toHaveBeenCalledTimes(1)
  })
})
